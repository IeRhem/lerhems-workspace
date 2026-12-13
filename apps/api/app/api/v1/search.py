from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.goal import Goal
from app.models.project import CommitEvent, Project, ProjectRepo, ProjectTask
from app.models.user import User
from app.schemas.search import (
    SearchCommitHit,
    SearchGoalHit,
    SearchProjectHit,
    SearchTaskHit,
    WorkspaceSearchResponse,
)

router = APIRouter(prefix="/search", tags=["search"])


@router.get("", response_model=WorkspaceSearchResponse)
async def search_workspace(
    q: str = Query(min_length=1, max_length=120),
    limit: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WorkspaceSearchResponse:
    """Search user-owned projects, tasks, goals, and synced commits."""
    term = f"%{q.strip()}%"
    per_bucket = max(1, min(limit, 10))

    proj_stmt = (
        select(Project)
        .where(
            Project.user_id == current_user.id,
            Project.name.ilike(term) | Project.key_prefix.ilike(term),
        )
        .order_by(Project.created_at.desc())
        .limit(per_bucket)
    )
    projects = (await db.execute(proj_stmt)).scalars().all()

    task_stmt = (
        select(ProjectTask)
        .join(Project, Project.id == ProjectTask.project_id)
        .where(
            Project.user_id == current_user.id,
            ProjectTask.title.ilike(term)
            | ProjectTask.task_key.ilike(term)
            | ProjectTask.description.ilike(term),
        )
        .order_by(ProjectTask.created_at.desc())
        .limit(per_bucket)
    )
    tasks = (await db.execute(task_stmt)).scalars().all()

    goal_stmt = (
        select(Goal)
        .where(
            Goal.user_id == current_user.id,
            Goal.title.ilike(term) | Goal.description.ilike(term),
        )
        .order_by(Goal.created_at.desc())
        .limit(per_bucket)
    )
    goals = (await db.execute(goal_stmt)).scalars().all()

    commit_stmt = (
        select(CommitEvent, ProjectRepo.project_id)
        .join(ProjectRepo, ProjectRepo.id == CommitEvent.project_repo_id)
        .join(Project, Project.id == ProjectRepo.project_id)
        .where(
            Project.user_id == current_user.id,
            CommitEvent.message.ilike(term)
            | CommitEvent.sha.ilike(term)
            | CommitEvent.author_name.ilike(term),
        )
        .order_by(CommitEvent.committed_at.desc())
        .limit(per_bucket)
    )
    commit_rows = (await db.execute(commit_stmt)).all()

    return WorkspaceSearchResponse(
        projects=[
            SearchProjectHit(
                id=p.id,
                name=p.name,
                key_prefix=p.key_prefix,
                status=p.status,  # type: ignore[arg-type]
            )
            for p in projects
        ],
        tasks=[
            SearchTaskHit(
                id=t.id,
                project_id=t.project_id,
                task_key=t.task_key,
                title=t.title,
                status=t.status,  # type: ignore[arg-type]
                priority=t.priority,  # type: ignore[arg-type]
            )
            for t in tasks
        ],
        goals=[
            SearchGoalHit(
                id=g.id,
                title=g.title,
                horizon=g.horizon,  # type: ignore[arg-type]
                status=g.status,  # type: ignore[arg-type]
            )
            for g in goals
        ],
        commits=[
            SearchCommitHit(
                id=c.id,
                project_id=proj_id,
                sha=c.sha,
                message=c.message,
                author_name=c.author_name,
                committed_at=c.committed_at,
            )
            for c, proj_id in commit_rows
        ],
    )
