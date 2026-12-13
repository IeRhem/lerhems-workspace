import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.models.notification import Notification
from app.models.project import Project, ProjectRepo, ProjectTask
from app.models.user import User
from app.services.sync_service import (
    execute_sync_job,
    process_issues_webhook_payload,
    process_pull_request_webhook_payload,
    process_push_webhook_payload,
    verify_qstash_or_internal_signature,
)

router = APIRouter(prefix="/internal", tags=["internal"])


@router.post("/notifications/generate-overdue")
async def generate_overdue_notifications(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Create one in-app overdue reminder per task for users with reminders enabled."""
    body = await request.body()
    if not verify_qstash_or_internal_signature(request, body):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid worker signature",
        )

    today = datetime.now(UTC).date()
    stmt = (
        select(ProjectTask, Project, User)
        .join(Project, Project.id == ProjectTask.project_id)
        .join(User, User.id == Project.user_id)
        .where(
            ProjectTask.status != "done",
            ProjectTask.due_date.is_not(None),
            ProjectTask.due_date < today,
            User.overdue_reminders_enabled.is_(True),
        )
        .limit(500)
    )
    rows = list((await db.execute(stmt)).all())
    created = 0
    for task, project, user in rows:
        duplicate_stmt = select(Notification.id).where(
            Notification.user_id == user.id,
            Notification.type == "task_overdue",
            Notification.message.contains(task.task_key),
            Notification.created_at >= datetime.now(UTC).replace(hour=0, minute=0, second=0),
        )
        if (await db.execute(duplicate_stmt)).scalar_one_or_none() is not None:
            continue
        db.add(
            Notification(
                user_id=user.id,
                type="task_overdue",
                title=f"{task.task_key} is overdue",
                message=f"{task.title} was due {task.due_date.isoformat()} in {project.name}.",
                link=f"/projects/{project.id}",
            )
        )
        created += 1
    await db.commit()
    return {"ok": True, "notifications_created": created}


@router.post("/sync-jobs/{job_id}/run")
async def run_sync_job_worker(
    job_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Execute a queued sync job from QStash or internal worker trigger."""
    body = await request.body()
    if not verify_qstash_or_internal_signature(request, body):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid worker signature",
        )

    job = await execute_sync_job(db, job_id)
    return {"ok": True, "job_id": str(job.id), "status": job.status}


@router.post("/webhooks/github/process")
async def process_queued_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Process a queued GitHub webhook payload delivered by QStash."""
    body = await request.body()
    if not verify_qstash_or_internal_signature(request, body):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid worker signature",
        )

    envelope = await request.json()
    event_name = str(envelope.get("event") or "push")
    payload: dict[str, Any] = envelope.get("payload") or {}
    repo_info = payload.get("repository") or {}
    github_repo_id = repo_info.get("id")
    full_name = repo_info.get("full_name")
    if not github_repo_id and not full_name:
        return {"ok": True, "commits_ingested": 0}

    stmt = (
        select(ProjectRepo)
        .options(
            selectinload(ProjectRepo.project).selectinload(Project.user),
            selectinload(ProjectRepo.project).selectinload(Project.repos),
        )
        .where(
            (ProjectRepo.github_repo_id == github_repo_id)
            if github_repo_id
            else (ProjectRepo.full_name == full_name)
        )
    )
    linked_repos = list((await db.execute(stmt)).scalars().all())
    if not linked_repos:
        return {"ok": True, "commits_ingested": 0}

    if event_name == "pull_request":
        return await process_pull_request_webhook_payload(
            db, payload=payload, linked_repos=linked_repos
        )
    if event_name == "issues":
        return await process_issues_webhook_payload(
            db, payload=payload, linked_repos=linked_repos
        )
    return await process_push_webhook_payload(db, payload=payload, linked_repos=linked_repos)
