import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.models.project import Project, ProjectRepo
from app.services.sync_service import (
    execute_sync_job,
    process_issues_webhook_payload,
    process_pull_request_webhook_payload,
    process_push_webhook_payload,
    verify_qstash_or_internal_signature,
)

router = APIRouter(prefix="/internal", tags=["internal"])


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
