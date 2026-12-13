import json
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.security import decrypt_secret, verify_github_signature
from app.models.project import Project, ProjectRepo
from app.services.sync_service import (
    dispatch_qstash_job,
    process_issues_webhook_payload,
    process_pull_request_webhook_payload,
    process_push_webhook_payload,
)

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


async def _find_linked_repos(
    db: AsyncSession,
    *,
    github_repo_id: Any,
    full_name: Any,
) -> list[ProjectRepo]:
    if not github_repo_id and not full_name:
        return []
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
    return list((await db.execute(stmt)).scalars().all())


def _verify_any_webhook_secret(
    payload_bytes: bytes,
    signature_header: str | None,
    linked_repos: list[ProjectRepo],
) -> bool:
    if settings.github_webhook_secret and verify_github_signature(
        payload=payload_bytes,
        signature_header=signature_header,
        secret=settings.github_webhook_secret,
    ):
        return True

    for repo in linked_repos:
        if repo.encrypted_webhook_secret:
            try:
                repo_secret = decrypt_secret(repo.encrypted_webhook_secret)
                if verify_github_signature(
                    payload=payload_bytes,
                    signature_header=signature_header,
                    secret=repo_secret,
                ):
                    return True
            except ValueError:
                continue

    return False


@router.post("/github", response_model=None)
async def github_webhook(
    request: Request,
    x_hub_signature_256: str | None = Header(default=None),
    x_github_event: str = Header(default="push"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any] | JSONResponse:
    """Ingest signed GitHub webhook events (global or per-repo secret) and match commits."""
    payload_bytes = await request.body()
    try:
        payload: dict[str, Any] = json.loads(payload_bytes.decode("utf-8"))
        if not isinstance(payload, dict):
            payload = {}
    except (UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook payload or signature",
        ) from exc

    repo_info = payload.get("repository") or {}
    github_repo_id = repo_info.get("id")
    full_name = repo_info.get("full_name")

    linked_repos = await _find_linked_repos(
        db, github_repo_id=github_repo_id, full_name=full_name
    )

    if not _verify_any_webhook_secret(payload_bytes, x_hub_signature_256, linked_repos):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook signature",
        )

    if x_github_event == "ping":
        return {"ok": True, "event": "ping"}

    if x_github_event not in {"push", "pull_request", "issues"}:
        return {"ok": True, "event": x_github_event, "ignored": True}

    if not linked_repos:
        return {"ok": True, "commits_ingested": 0}

    queued = await dispatch_qstash_job(
        "/api/v1/internal/webhooks/github/process",
        {"event": x_github_event, "payload": payload},
    )
    if queued:
        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content={"ok": True, "queued": True},
        )

    if x_github_event == "pull_request":
        return await process_pull_request_webhook_payload(
            db, payload=payload, linked_repos=linked_repos
        )
    if x_github_event == "issues":
        return await process_issues_webhook_payload(
            db, payload=payload, linked_repos=linked_repos
        )
    return await process_push_webhook_payload(db, payload=payload, linked_repos=linked_repos)
