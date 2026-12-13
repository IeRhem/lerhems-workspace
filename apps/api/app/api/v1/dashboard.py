from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.projects import _serialize_project
from app.api.v1.tasks import list_pending_verifications
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.goal import Goal
from app.models.project import Project, ProjectMember, ProjectTask, TaskCommitLink
from app.models.user import User
from app.schemas.common import PriorityLevel
from app.schemas.dashboard import DashboardKPIs, DashboardResponse, UnifiedTodayTask
from app.services.project_access import ProjectRole

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardResponse)
async def get_dashboard(
    local_date: date | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DashboardResponse:
    """Return Workspace command center KPIs, projects, today's tasks, and commit verifications."""
    now = datetime.now(UTC)
    today = local_date or now.date()
    week_start = now - timedelta(days=7)

    member_subq = select(ProjectMember.project_id).where(ProjectMember.user_id == current_user.id)
    projects_stmt = (
        select(Project)
        .options(
            selectinload(Project.repos),
            selectinload(Project.tasks),
            selectinload(Project.members),
        )
        .where(or_(Project.user_id == current_user.id, Project.id.in_(member_subq)))
        .order_by(Project.created_at.desc())
    )
    projects = list((await db.execute(projects_stmt)).scalars().all())

    serialized_projects = []
    for project in projects:
        role: ProjectRole = "owner"
        if project.user_id != current_user.id:
            membership = next(
                (m for m in project.members if m.user_id == current_user.id),
                None,
            )
            role = (membership.role if membership else "viewer")  # type: ignore[assignment]
        serialized_projects.append(_serialize_project(project, role=role))

    accessible_project_ids = [p.id for p in projects]
    active_projects = sum(1 for p in projects if p.status == "active")

    if accessible_project_ids:
        done_project_tasks_stmt = select(func.count(ProjectTask.id)).where(
            ProjectTask.project_id.in_(accessible_project_ids),
            ProjectTask.status == "done",
            ProjectTask.completed_at >= week_start,
        )
        done_project_tasks = int((await db.execute(done_project_tasks_stmt)).scalar_one() or 0)

        commits_matched_stmt = (
            select(func.count(TaskCommitLink.id))
            .join(ProjectTask, ProjectTask.id == TaskCommitLink.task_id)
            .where(
                ProjectTask.project_id.in_(accessible_project_ids),
                TaskCommitLink.status.in_(["auto_approved", "approved"]),
            )
        )
        commits_matched = int((await db.execute(commits_matched_stmt)).scalar_one() or 0)

        stalled_tasks = int(
            (
                await db.execute(
                    select(func.count(ProjectTask.id)).where(
                        ProjectTask.project_id.in_(accessible_project_ids),
                        ProjectTask.status != "done",
                        ProjectTask.created_at < now - timedelta(days=14),
                    )
                )
            ).scalar_one()
            or 0
        )

        cycle_tasks = list(
            (
                await db.execute(
                    select(ProjectTask.started_at, ProjectTask.completed_at).where(
                        ProjectTask.project_id.in_(accessible_project_ids),
                        ProjectTask.started_at.is_not(None),
                        ProjectTask.completed_at.is_not(None),
                        ProjectTask.completed_at >= week_start,
                    )
                )
            ).all()
        )
        cycle_hours = sorted(
            [
                (completed_at - started_at).total_seconds() / 3600
                for started_at, completed_at in cycle_tasks
                if started_at is not None and completed_at is not None
            ]
        )
        if cycle_hours:
            middle = len(cycle_hours) // 2
            median_cycle_time = (
                cycle_hours[middle]
                if len(cycle_hours) % 2
                else round((cycle_hours[middle - 1] + cycle_hours[middle]) / 2, 2)
            )
        else:
            median_cycle_time = None
    else:
        done_project_tasks = 0
        commits_matched = 0
        stalled_tasks = 0
        median_cycle_time = None

    done_daily_goals_stmt = select(func.count(Goal.id)).where(
        Goal.user_id == current_user.id,
        Goal.horizon == "daily",
        Goal.status == "done",
        Goal.period_end >= week_start.date(),
    )
    done_daily_goals = int((await db.execute(done_daily_goals_stmt)).scalar_one() or 0)

    pending_verifications = await list_pending_verifications(current_user=current_user, db=db)

    today_tasks: list[UnifiedTodayTask] = []
    project_name_by_id = {p.id: p.name for p in projects}
    if accessible_project_ids:
        open_tasks_stmt = (
            select(ProjectTask)
            .where(
                ProjectTask.project_id.in_(accessible_project_ids),
                ProjectTask.status != "done",
            )
            .order_by(ProjectTask.due_date.asc().nulls_last(), ProjectTask.created_at.desc())
            .limit(12)
        )
        for task in (await db.execute(open_tasks_stmt)).scalars().all():
            priority: PriorityLevel = task.priority  # type: ignore[assignment]
            today_tasks.append(
                UnifiedTodayTask(
                    id=task.id,
                    source="project",
                    title=task.title,
                    subtitle=(
                        f"{task.task_key} · {project_name_by_id.get(task.project_id, 'Project')}"
                    ),
                    status=task.status,
                    priority=priority,
                    due_date=task.due_date,
                    scheduled_start=task.scheduled_start,
                    scheduled_end=task.scheduled_end,
                    task_key=task.task_key,
                    project_id=task.project_id,
                )
            )

    daily_goals_stmt = (
        select(Goal)
        .where(
            Goal.user_id == current_user.id,
            Goal.horizon == "daily",
            Goal.period_start <= today,
            Goal.period_end >= today,
            Goal.status != "rolled_over",
        )
        .order_by(Goal.sort_order.asc(), Goal.created_at.asc())
    )
    for goal in (await db.execute(daily_goals_stmt)).scalars().all():
        goal_priority: PriorityLevel = goal.priority  # type: ignore[assignment]
        today_tasks.append(
            UnifiedTodayTask(
                id=goal.id,
                source="goal",
                title=goal.title,
                subtitle="Daily Goal",
                status=goal.status,
                priority=goal_priority,
                due_date=goal.period_end,
                goal_id=goal.id,
            )
        )

    return DashboardResponse(
        kpis=DashboardKPIs(
            active_projects=active_projects,
            tasks_completed_this_week=done_project_tasks + done_daily_goals,
            commits_matched=commits_matched,
            pending_verifications=len(pending_verifications),
            stalled_tasks=stalled_tasks,
            median_cycle_time_hours=median_cycle_time,
            throughput_7d=done_project_tasks,
        ),
        projects=serialized_projects,
        today_tasks=today_tasks,
        pending_verifications=pending_verifications,
    )
