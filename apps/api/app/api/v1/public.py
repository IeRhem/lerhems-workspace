import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.rate_limit import rate_limit_dependency
from app.models.goal import Goal
from app.models.project import Project, ProjectMilestone
from app.schemas.goal import GoalTreeNode
from app.schemas.public import (
    PublicGoalNode,
    PublicGoalRoadmap,
    PublicMilestoneRead,
    PublicProjectRoadmap,
    PublicTaskRead,
)
from app.services.goal_rollup import compute_goal_tree

router = APIRouter(
    prefix="/public",
    tags=["public"],
    dependencies=[Depends(rate_limit_dependency("public", limit=60, window_seconds=60))],
)


def _find_node(nodes: list[GoalTreeNode], target_id: uuid.UUID) -> GoalTreeNode | None:
    for node in nodes:
        if node.id == target_id:
            return node
        found = _find_node(node.children, target_id)
        if found is not None:
            return found
    return None


def _to_public_goal_node(node: GoalTreeNode) -> PublicGoalNode:
    return PublicGoalNode(
        id=node.id,
        horizon=node.horizon,
        period_start=node.period_start,
        period_end=node.period_end,
        title=node.title,
        metric_type=node.metric_type,
        target_value=node.target_value,
        current_value=node.current_value,
        status=node.status,
        progress_percent=node.progress_percent,
        children=[_to_public_goal_node(child) for child in node.children],
    )


@router.get("/projects/{slug}", response_model=PublicProjectRoadmap)
async def get_public_project_roadmap(
    slug: str,
    db: AsyncSession = Depends(get_db),
) -> PublicProjectRoadmap:
    """Return a sanitized, read-only public project roadmap by slug."""
    stmt = (
        select(Project)
        .options(
            selectinload(Project.tasks),
            selectinload(Project.user),
            selectinload(Project.milestones).selectinload(ProjectMilestone.tasks),
        )
        .where(Project.public_slug == slug, Project.is_public.is_(True))
    )
    project = (await db.execute(stmt)).scalar_one_or_none()
    if project is None or project.public_slug is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Public project roadmap not found",
        )

    ordered_tasks = sorted(project.tasks, key=lambda t: t.created_at)
    ordered_milestones = sorted(
        project.milestones,
        key=lambda m: m.reached_at or m.created_at,
        reverse=True,
    )
    total = len(ordered_tasks)
    completed = sum(1 for t in ordered_tasks if t.status == "done")
    progress = round((completed / total) * 100.0, 2) if total > 0 else 0.0

    return PublicProjectRoadmap(
        name=project.name,
        key_prefix=project.key_prefix,
        description=project.description,
        accent_color=project.accent_color,
        status=project.status,  # type: ignore[arg-type]
        public_slug=project.public_slug,
        owner_username=project.user.username,
        total_tasks=total,
        completed_tasks=completed,
        progress_percent=progress,
        tasks=[PublicTaskRead.model_validate(task) for task in ordered_tasks],
        milestones=[
            PublicMilestoneRead(
                title=m.title,
                description=m.description,
                source=m.source,
                reached_at=m.reached_at,
                task_count=len(m.tasks),
                completed_task_count=sum(1 for t in m.tasks if t.status == "done"),
            )
            for m in ordered_milestones
        ],
    )


@router.get("/goals/{slug}", response_model=PublicGoalRoadmap)
async def get_public_goal_roadmap(
    slug: str,
    db: AsyncSession = Depends(get_db),
) -> PublicGoalRoadmap:
    """Return a sanitized, read-only public goal hierarchy by slug."""
    stmt = (
        select(Goal)
        .options(selectinload(Goal.user))
        .where(Goal.public_slug == slug, Goal.is_public.is_(True))
    )
    root_goal = (await db.execute(stmt)).scalar_one_or_none()
    if root_goal is None or root_goal.public_slug is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Public goal roadmap not found",
        )

    all_user_goals_stmt = select(Goal).where(
        Goal.user_id == root_goal.user_id,
        Goal.is_public.is_(True),
    )
    all_goals = list((await db.execute(all_user_goals_stmt)).scalars().all())
    tree = compute_goal_tree(all_goals)
    target_node = _find_node(tree, root_goal.id)
    if target_node is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Public goal roadmap not found",
        )

    return PublicGoalRoadmap(
        public_slug=root_goal.public_slug,
        owner_username=root_goal.user.username,
        goal=_to_public_goal_node(target_node),
    )
