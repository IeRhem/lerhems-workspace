import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.goal import Goal
from app.models.project import CommitEvent, Project, ProjectMilestone, ProjectTask, TaskCommitLink
from app.models.user import User
from app.schemas.task import (
    PendingVerificationRead,
    TaskCommitLinkRead,
    TaskCreate,
    TaskRead,
    TaskUpdate,
    VerificationReviewRequest,
)
from app.services.commit_import import insert_task_with_unique_key

router = APIRouter(tags=["tasks"])


async def _get_owned_project_or_404(
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> Project:
    stmt = select(Project).where(Project.id == project_id, Project.user_id == user_id)
    project = (await db.execute(stmt)).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


async def _get_owned_task_or_404(
    task_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> ProjectTask:
    stmt = (
        select(ProjectTask)
        .join(Project, Project.id == ProjectTask.project_id)
        .options(selectinload(ProjectTask.commit_links).selectinload(TaskCommitLink.commit_event))
        .where(ProjectTask.id == task_id, Project.user_id == user_id)
    )
    task = (await db.execute(stmt)).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return task


@router.get("/projects/{project_id}/tasks", response_model=list[TaskRead])
async def list_project_tasks(
    project_id: uuid.UUID,
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    q: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TaskRead]:
    """List tasks for an owned project with optional search and pagination."""
    await _get_owned_project_or_404(project_id, current_user.id, db)
    stmt = (
        select(ProjectTask)
        .options(selectinload(ProjectTask.commit_links).selectinload(TaskCommitLink.commit_event))
        .where(ProjectTask.project_id == project_id)
    )
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            ProjectTask.title.ilike(term)
            | ProjectTask.task_key.ilike(term)
            | ProjectTask.description.ilike(term)
        )
    stmt = stmt.order_by(ProjectTask.created_at.desc()).offset(offset).limit(limit)
    tasks = (await db.execute(stmt)).scalars().all()
    return [TaskRead.model_validate(task) for task in tasks]


@router.post(
    "/projects/{project_id}/tasks",
    response_model=TaskRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_project_task(
    project_id: uuid.UUID,
    payload: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskRead:
    """Create a task inside a project with an auto-generated task key."""
    project = await _get_owned_project_or_404(project_id, current_user.id, db)

    if payload.linked_goal_id is not None:
        goal_stmt = select(Goal.id).where(
            Goal.id == payload.linked_goal_id,
            Goal.user_id == current_user.id,
        )
        if (await db.execute(goal_stmt)).scalar_one_or_none() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Linked goal not found",
            )

    if payload.milestone_id is not None:
        ms_stmt = select(ProjectMilestone.id).where(
            ProjectMilestone.id == payload.milestone_id,
            ProjectMilestone.project_id == project.id,
        )
        if (await db.execute(ms_stmt)).scalar_one_or_none() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Milestone not found",
            )

    completed_at = datetime.now(UTC) if payload.status == "done" else None
    completion_source = "manual" if payload.status == "done" else None

    task = await insert_task_with_unique_key(
        db,
        project.id,
        lambda key: ProjectTask(
            project_id=project.id,
            task_key=key,
            title=payload.title,
            description=payload.description,
            status=payload.status,
            priority=payload.priority,
            due_date=payload.due_date,
            scheduled_start=payload.scheduled_start,
            scheduled_end=payload.scheduled_end,
            linked_goal_id=payload.linked_goal_id,
            milestone_id=payload.milestone_id,
            completion_source=completion_source,
            completed_at=completed_at,
        ),
    )
    await db.commit()
    reloaded = await _get_owned_task_or_404(task.id, current_user.id, db)
    return TaskRead.model_validate(reloaded)


@router.patch("/tasks/{task_id}", response_model=TaskRead)
async def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskRead:
    """Update task attributes, status, or schedule."""
    task = await _get_owned_task_or_404(task_id, current_user.id, db)
    updates = payload.model_dump(exclude_unset=True)

    if "linked_goal_id" in updates and updates["linked_goal_id"] is not None:
        goal_stmt = select(Goal.id).where(
            Goal.id == updates["linked_goal_id"],
            Goal.user_id == current_user.id,
        )
        if (await db.execute(goal_stmt)).scalar_one_or_none() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Linked goal not found",
            )

    if "milestone_id" in updates and updates["milestone_id"] is not None:
        ms_stmt = select(ProjectMilestone.id).where(
            ProjectMilestone.id == updates["milestone_id"],
            ProjectMilestone.project_id == task.project_id,
        )
        if (await db.execute(ms_stmt)).scalar_one_or_none() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Milestone not found",
            )

    prev_status = task.status
    for field, value in updates.items():
        setattr(task, field, value)

    if "status" in updates:
        if task.status == "done" and prev_status != "done":
            task.completed_at = datetime.now(UTC)
            task.completion_source = "manual"
        elif task.status != "done" and prev_status == "done":
            task.completed_at = None
            task.completion_source = None

    await db.commit()
    reloaded = await _get_owned_task_or_404(task.id, current_user.id, db)
    return TaskRead.model_validate(reloaded)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete an owned project task."""
    task = await _get_owned_task_or_404(task_id, current_user.id, db)
    await db.delete(task)
    await db.commit()


@router.get("/tasks/pending-verifications", response_model=list[PendingVerificationRead])
async def list_pending_verifications(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PendingVerificationRead]:
    """List AI-suggested commit-to-task completions awaiting user review."""
    stmt = (
        select(TaskCommitLink, ProjectTask, Project, CommitEvent)
        .join(ProjectTask, ProjectTask.id == TaskCommitLink.task_id)
        .join(Project, Project.id == ProjectTask.project_id)
        .join(CommitEvent, CommitEvent.id == TaskCommitLink.commit_event_id)
        .where(
            Project.user_id == current_user.id,
            TaskCommitLink.status == "pending_review",
        )
        .order_by(TaskCommitLink.created_at.desc())
    )
    rows = (await db.execute(stmt)).all()
    return [
        PendingVerificationRead(
            link_id=link.id,
            task_id=task.id,
            task_key=task.task_key,
            task_title=task.title,
            project_id=project.id,
            project_name=project.name,
            commit_sha=commit.sha,
            commit_message=commit.message,
            commit_url=commit.html_url,
            confidence=link.confidence,
            ai_reasoning=link.ai_reasoning,
            created_at=link.created_at,
        )
        for link, task, project, commit in rows
    ]


@router.post("/tasks/verifications/{link_id}/review", response_model=TaskCommitLinkRead)
async def review_commit_verification(
    link_id: uuid.UUID,
    payload: VerificationReviewRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskCommitLinkRead:
    """Approve or dismiss an AI-suggested commit-to-task completion."""
    stmt = (
        select(TaskCommitLink)
        .join(ProjectTask, ProjectTask.id == TaskCommitLink.task_id)
        .join(Project, Project.id == ProjectTask.project_id)
        .options(
            selectinload(TaskCommitLink.task),
            selectinload(TaskCommitLink.commit_event),
        )
        .where(TaskCommitLink.id == link_id, Project.user_id == current_user.id)
    )
    link = (await db.execute(stmt)).scalar_one_or_none()
    if link is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Verification link not found",
        )

    now = datetime.now(UTC)
    link.reviewed_at = now
    if payload.decision == "approve":
        link.status = "approved"
        link.task.status = "done"
        link.task.completion_source = "commit_ai"
        link.task.completed_at = now
    else:
        link.status = "dismissed"
        if link.task.status == "needs_review":
            other_pending_stmt = select(TaskCommitLink.id).where(
                TaskCommitLink.task_id == link.task_id,
                TaskCommitLink.id != link.id,
                TaskCommitLink.status == "pending_review",
            )
            if (await db.execute(other_pending_stmt)).scalar_one_or_none() is None:
                link.task.status = "in_progress"

    await db.commit()
    await db.refresh(link)
    return TaskCommitLinkRead.model_validate(link)
