import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.encoders import jsonable_encoder
from sqlalchemy import delete, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.goal import Goal
from app.models.notification import Notification
from app.models.project import (
    CommitEvent,
    Project,
    ProjectMember,
    ProjectMilestone,
    ProjectTask,
    TaskActivity,
    TaskComment,
    TaskCommitLink,
)
from app.models.user import User
from app.schemas.task import (
    PendingVerificationRead,
    TaskActivityRead,
    TaskCommentCreate,
    TaskCommentRead,
    TaskCommitLinkRead,
    TaskCreate,
    TaskRead,
    TaskUpdate,
    VerificationReviewRequest,
)
from app.services.commit_import import insert_task_with_unique_key
from app.services.project_access import get_accessible_project

router = APIRouter(tags=["tasks"])


def _serialize_task(task: ProjectTask) -> TaskRead:
    return TaskRead(
        id=task.id,
        project_id=task.project_id,
        task_key=task.task_key,
        title=task.title,
        description=task.description,
        status=task.status,  # type: ignore[arg-type]
        priority=task.priority,  # type: ignore[arg-type]
        due_date=task.due_date,
        scheduled_start=task.scheduled_start,
        scheduled_end=task.scheduled_end,
        linked_goal_id=task.linked_goal_id,
        completion_source=task.completion_source,  # type: ignore[arg-type]
        milestone_id=task.milestone_id,
        assignee_id=task.assignee_id,
        assignee_username=task.assignee.username if task.assignee else None,
        parent_task_id=task.parent_task_id,
        estimate_minutes=task.estimate_minutes,
        started_at=task.started_at,
        labels=list(task.labels or []),
        blocked_by_ids=[uuid.UUID(value) for value in (task.blocked_by_ids or [])],
        external_issue_number=task.external_issue_number,
        canvas_x=task.canvas_x,
        canvas_y=task.canvas_y,
        completed_at=task.completed_at,
        created_at=task.created_at,
        commit_links=[TaskCommitLinkRead.model_validate(link) for link in task.commit_links],
    )


async def _validate_assignee_on_project(
    assignee_id: uuid.UUID,
    project: Project,
    db: AsyncSession,
) -> None:
    if assignee_id == project.user_id:
        return
    stmt = select(ProjectMember.id).where(
        ProjectMember.project_id == project.id,
        ProjectMember.user_id == assignee_id,
    )
    if (await db.execute(stmt)).scalar_one_or_none() is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assignee must be a member of this project",
        )


async def _lock_project_for_task_mutation(db: AsyncSession, project_id: uuid.UUID) -> None:
    """Serialize task dependency and deletion mutations within a project on PostgreSQL."""
    if db.get_bind().dialect.name == "postgresql":
        await db.execute(select(Project.id).where(Project.id == project_id).with_for_update())


async def _validate_task_dependencies(
    task_id: uuid.UUID,
    project_id: uuid.UUID,
    parent_task_id: uuid.UUID | None,
    blocked_by_ids: list[uuid.UUID],
    db: AsyncSession,
) -> None:
    if parent_task_id == task_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A task cannot be its own subtask",
        )
    if task_id in blocked_by_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A task cannot block itself",
        )

    if parent_task_id is not None:
        if task_id != uuid.UUID(int=0):
            has_child = (
                await db.execute(
                    select(ProjectTask.id).where(ProjectTask.parent_task_id == task_id).limit(1)
                )
            ).scalar_one_or_none()
            if has_child is not None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="A task with subtasks cannot be nested under another task",
                )
        parent = await db.get(ProjectTask, parent_task_id)
        if parent is None or parent.project_id != project_id or parent.parent_task_id is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parent must be an existing top-level task in this project",
            )

    if blocked_by_ids:
        stmt = select(ProjectTask.id).where(
            ProjectTask.project_id == project_id,
            ProjectTask.id.in_(blocked_by_ids),
        )
        valid_ids = set((await db.execute(stmt)).scalars().all())
        if valid_ids != set(blocked_by_ids):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="All blockers must be tasks in this project",
            )


def _add_activity(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    action: str,
    details: dict[str, object],
) -> None:
    db.add(
        TaskActivity(
            task_id=task_id,
            actor_id=actor_id,
            action=action,
            details=jsonable_encoder(details),
        )
    )


async def _get_accessible_task_or_404(
    task_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
    *,
    require_write: bool = False,
) -> ProjectTask:
    stmt = (
        select(ProjectTask)
        .options(
            selectinload(ProjectTask.assignee),
            selectinload(ProjectTask.commit_links).selectinload(TaskCommitLink.commit_event),
        )
        .where(ProjectTask.id == task_id)
    )
    task = (await db.execute(stmt)).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    allowed = ("owner", "editor") if require_write else ("owner", "editor", "viewer")
    await get_accessible_project(
        task.project_id,
        user_id,
        db,
        allowed_roles=allowed,
        load_details=False,
    )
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
    """List tasks for an accessible project with optional search and pagination."""
    await get_accessible_project(project_id, current_user.id, db, load_details=False)
    stmt = (
        select(ProjectTask)
        .options(
            selectinload(ProjectTask.assignee),
            selectinload(ProjectTask.commit_links).selectinload(TaskCommitLink.commit_event),
        )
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
    return [_serialize_task(task) for task in tasks]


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
    project, _ = await get_accessible_project(
        project_id,
        current_user.id,
        db,
        allowed_roles=("owner", "editor"),
        load_details=False,
    )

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

    if payload.assignee_id is not None:
        await _validate_assignee_on_project(payload.assignee_id, project, db)

    if payload.parent_task_id is not None or payload.blocked_by_ids:
        await _lock_project_for_task_mutation(db, project.id)

    await _validate_task_dependencies(
        uuid.UUID(int=0),
        project.id,
        payload.parent_task_id,
        payload.blocked_by_ids,
        db,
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
            assignee_id=payload.assignee_id,
            parent_task_id=payload.parent_task_id,
            estimate_minutes=payload.estimate_minutes,
            labels=[label.strip()[:40] for label in payload.labels if label.strip()][:20],
            blocked_by_ids=[str(value) for value in payload.blocked_by_ids],
            started_at=datetime.now(UTC) if payload.status == "in_progress" else None,
            completion_source=completion_source,
            completed_at=completed_at,
        ),
    )
    _add_activity(
        db,
        task_id=task.id,
        actor_id=current_user.id,
        action="created",
        details={"status": payload.status},
    )
    await db.commit()
    reloaded = await _get_accessible_task_or_404(task.id, current_user.id, db)
    return _serialize_task(reloaded)


@router.patch("/tasks/{task_id}", response_model=TaskRead)
async def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskRead:
    """Update task attributes, status, assignee, or schedule."""
    task = await _get_accessible_task_or_404(task_id, current_user.id, db, require_write=True)
    await _lock_project_for_task_mutation(db, task.project_id)
    await db.refresh(task)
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

    if "assignee_id" in updates and updates["assignee_id"] is not None:
        project = await db.get(Project, task.project_id)
        if project is not None:
            await _validate_assignee_on_project(updates["assignee_id"], project, db)

    parent_task_id = updates.get("parent_task_id", task.parent_task_id)
    blocked_by_ids = updates.get("blocked_by_ids")
    if blocked_by_ids is not None:
        blocked_by_ids = [uuid.UUID(str(value)) for value in blocked_by_ids]
    await _validate_task_dependencies(
        task.id,
        task.project_id,
        parent_task_id,
        blocked_by_ids if blocked_by_ids is not None else [
            uuid.UUID(value) for value in (task.blocked_by_ids or [])
        ],
        db,
    )

    prev_status = task.status
    changed_fields: dict[str, object] = {}
    for field, value in updates.items():
        if field == "labels" and value is not None:
            value = [str(label).strip()[:40] for label in value if str(label).strip()][:20]
        if field == "blocked_by_ids" and value is not None:
            value = [str(blocker) for blocker in value]
        if getattr(task, field) != value:
            changed_fields[field] = {"from": getattr(task, field), "to": value}
        setattr(task, field, value)

    if "status" in updates:
        if task.status == "done" and prev_status != "done":
            task.completed_at = datetime.now(UTC)
            task.completion_source = "manual"
        elif task.status != "done" and prev_status == "done":
            task.completed_at = None
            task.completion_source = None
        if task.status == "in_progress" and task.started_at is None:
            task.started_at = datetime.now(UTC)

    if changed_fields:
        _add_activity(
            db,
            task_id=task.id,
            actor_id=current_user.id,
            action="updated",
            details=changed_fields,
        )

    await db.commit()
    reloaded = await _get_accessible_task_or_404(task.id, current_user.id, db)
    return _serialize_task(reloaded)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a project task (owner or editor) and clean up blocker references."""
    task = await _get_accessible_task_or_404(task_id, current_user.id, db, require_write=True)
    await _lock_project_for_task_mutation(db, task.project_id)
    if await db.get(ProjectTask, task.id, populate_existing=True) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    levels: list[list[uuid.UUID]] = [[task.id]]
    seen: set[uuid.UUID] = {task.id}
    frontier: list[uuid.UUID] = [task.id]
    while frontier:
        child_ids = [
            child_id
            for child_id in (
                await db.execute(
                    select(ProjectTask.id).where(ProjectTask.parent_task_id.in_(frontier))
                )
            )
            .scalars()
            .all()
            if child_id not in seen
        ]
        if not child_ids:
            break
        seen.update(child_ids)
        levels.append(child_ids)
        frontier = child_ids

    deleted_ids = [deleted_id for level in levels for deleted_id in level]
    deleted_id_strs = {str(deleted_id) for deleted_id in deleted_ids}

    other_tasks_stmt = (
        select(ProjectTask)
        .execution_options(populate_existing=True)
        .where(
            ProjectTask.project_id == task.project_id,
            ProjectTask.id.notin_(deleted_ids),
        )
        .order_by(ProjectTask.id.asc())
    )
    if db.get_bind().dialect.name == "postgresql":
        other_tasks_stmt = other_tasks_stmt.with_for_update()

    for other_task in (await db.execute(other_tasks_stmt)).scalars().all():
        current_blockers = list(other_task.blocked_by_ids or [])
        if any(blocker_id in deleted_id_strs for blocker_id in current_blockers):
            other_task.blocked_by_ids = [
                blocker_id
                for blocker_id in current_blockers
                if blocker_id not in deleted_id_strs
            ]

    await db.execute(
        update(Notification)
        .where(Notification.task_id.in_(deleted_ids))
        .values(task_id=None)
    )
    await db.execute(delete(TaskComment).where(TaskComment.task_id.in_(deleted_ids)))
    await db.execute(delete(TaskActivity).where(TaskActivity.task_id.in_(deleted_ids)))
    await db.execute(delete(TaskCommitLink).where(TaskCommitLink.task_id.in_(deleted_ids)))
    db.expunge(task)
    for level in reversed(levels):
        await db.execute(delete(ProjectTask).where(ProjectTask.id.in_(level)))
    await db.commit()


@router.get("/tasks/{task_id}/comments", response_model=list[TaskCommentRead])
async def list_task_comments(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TaskCommentRead]:
    """List comments and discussion for an accessible task."""
    await _get_accessible_task_or_404(task_id, current_user.id, db)
    stmt = (
        select(TaskComment)
        .options(selectinload(TaskComment.author))
        .where(TaskComment.task_id == task_id)
        .order_by(TaskComment.created_at.asc())
    )
    comments = (await db.execute(stmt)).scalars().all()
    return [
        TaskCommentRead(
            id=comment.id,
            task_id=comment.task_id,
            author_id=comment.author_id,
            author_username=comment.author.username if comment.author else None,
            body=comment.body,
            created_at=comment.created_at,
            updated_at=comment.updated_at,
        )
        for comment in comments
    ]


@router.post(
    "/tasks/{task_id}/comments",
    response_model=TaskCommentRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_task_comment(
    task_id: uuid.UUID,
    payload: TaskCommentCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TaskCommentRead:
    """Add a comment and append an activity event to a task."""
    await _get_accessible_task_or_404(task_id, current_user.id, db, require_write=True)
    body = payload.body.strip()
    if not body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Comment body cannot be empty",
        )
    comment = TaskComment(task_id=task_id, author_id=current_user.id, body=body)
    db.add(comment)
    _add_activity(
        db,
        task_id=task_id,
        actor_id=current_user.id,
        action="commented",
        details={"comment_length": len(comment.body)},
    )
    await db.commit()
    await db.refresh(comment)
    return TaskCommentRead(
        id=comment.id,
        task_id=comment.task_id,
        author_id=comment.author_id,
        author_username=current_user.username,
        body=comment.body,
        created_at=comment.created_at,
        updated_at=comment.updated_at,
    )


@router.get("/tasks/{task_id}/activities", response_model=list[TaskActivityRead])
async def list_task_activities(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[TaskActivityRead]:
    """Return the append-only activity history for a task."""
    await _get_accessible_task_or_404(task_id, current_user.id, db)
    stmt = (
        select(TaskActivity)
        .options(selectinload(TaskActivity.actor))
        .where(TaskActivity.task_id == task_id)
        .order_by(TaskActivity.created_at.desc())
        .limit(200)
    )
    activities = (await db.execute(stmt)).scalars().all()
    return [
        TaskActivityRead(
            id=activity.id,
            task_id=activity.task_id,
            actor_id=activity.actor_id,
            actor_username=activity.actor.username if activity.actor else None,
            action=activity.action,
            details=dict(activity.details or {}),
            created_at=activity.created_at,
        )
        for activity in activities
    ]


@router.get("/tasks/pending-verifications", response_model=list[PendingVerificationRead])
async def list_pending_verifications(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PendingVerificationRead]:
    """List AI-suggested commit-to-task completions awaiting review."""
    member_subq = select(ProjectMember.project_id).where(
        ProjectMember.user_id == current_user.id,
        ProjectMember.role == "editor",
    )
    stmt = (
        select(TaskCommitLink, ProjectTask, Project, CommitEvent)
        .join(ProjectTask, ProjectTask.id == TaskCommitLink.task_id)
        .join(Project, Project.id == ProjectTask.project_id)
        .join(CommitEvent, CommitEvent.id == TaskCommitLink.commit_event_id)
        .where(
            or_(Project.user_id == current_user.id, Project.id.in_(member_subq)),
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
        .options(
            selectinload(TaskCommitLink.task),
            selectinload(TaskCommitLink.commit_event),
        )
        .where(TaskCommitLink.id == link_id)
    )
    link = (await db.execute(stmt)).scalar_one_or_none()
    if link is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Verification link not found",
        )

    await get_accessible_project(
        link.task.project_id,
        current_user.id,
        db,
        allowed_roles=("owner", "editor"),
        load_details=False,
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
