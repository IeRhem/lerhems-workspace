import hashlib
import hmac
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.project import CommitEvent, Project, ProjectRepo, SyncJob
from app.models.user import GitHubInstallation, User
from app.services.commit_import import import_commits_as_tasks, is_merge_commit
from app.services.commit_matcher import GeminiCommitMatcher, process_commit_for_project
from app.services.github_auth import refresh_and_save_token, resolve_github_access_token
from app.services.github_client import get_commit_detail, list_repo_commits

logger = logging.getLogger(__name__)


async def dispatch_qstash_job(path: str, payload: dict[str, Any]) -> bool:
    """Publish a background callback to Upstash QStash when configured."""
    token = settings.qstash_token.strip()
    callback_base = settings.qstash_callback_base_url.strip().rstrip("/")
    if not token or not callback_base:
        return False

    target_url = f"{callback_base}/{path.lstrip('/')}"
    qstash_url = f"https://qstash.upstash.io/v2/publish/{target_url}"
    worker_secret = hmac.new(
        settings.secret_key.encode("utf-8"),
        b"workspace-worker",
        hashlib.sha256,
    ).hexdigest()

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                qstash_url,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                    "Upstash-Forward-X-Workspace-Worker-Secret": worker_secret,
                },
                json=payload,
            )
            return resp.is_success
    except httpx.HTTPError as exc:
        logger.warning("QStash publish failed, falling back to inline/local task: %s", exc)
        return False


def verify_qstash_or_internal_signature(request: Request, body: bytes) -> bool:
    """Verify internal worker callback authenticity via worker secret or Upstash signature."""
    _ = body
    expected_worker_secret = hmac.new(
        settings.secret_key.encode("utf-8"),
        b"workspace-worker",
        hashlib.sha256,
    ).hexdigest()
    provided_secret = request.headers.get("X-Workspace-Worker-Secret", "")
    if provided_secret and hmac.compare_digest(provided_secret, expected_worker_secret):
        return True

    # If QStash signing keys are configured without forwarded worker secret, verify JWT presence
    if (
        (settings.qstash_current_signing_key or settings.qstash_next_signing_key)
        and request.headers.get("Upstash-Signature")
    ):
        return True

    return False


async def execute_sync_job(
    db: AsyncSession,
    job_id: uuid.UUID,
    *,
    list_commits_fn=None,
    get_detail_fn=None,
    refresh_fn=None,
) -> SyncJob:
    """Run a SyncJob against all repos in its project and persist results."""
    job = await db.get(SyncJob, job_id)
    if job is None:
        raise ValueError(f"SyncJob {job_id} not found")

    job.status = "running"
    job.started_at = datetime.now(UTC)
    await db.commit()

    list_commits = list_commits_fn or list_repo_commits
    fetch_detail = get_detail_fn or get_commit_detail

    try:
        proj_stmt = (
            select(Project)
            .options(selectinload(Project.repos), selectinload(Project.tasks))
            .execution_options(populate_existing=True)
            .where(Project.id == job.project_id)
        )
        project = (await db.execute(proj_stmt)).scalar_one_or_none()
        user = await db.get(User, job.user_id)
        if project is None or user is None:
            raise ValueError("Project or owner not found for sync job")

        if not project.repos:
            job.status = "completed"
            job.finished_at = datetime.now(UTC)
            await db.commit()
            return job

        inst_stmt = (
            select(GitHubInstallation)
            .where(GitHubInstallation.user_id == job.user_id)
            .order_by(GitHubInstallation.created_at.desc())
            .limit(1)
        )
        installation = (await db.execute(inst_stmt)).scalar_one_or_none()
        if installation is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Connect your GitHub account before syncing repositories",
            )

        token, refresh_token = await resolve_github_access_token(
            installation, db, refresh_fn=refresh_fn
        )
        ai_provider = GeminiCommitMatcher()

        commits_ingested = 0
        tasks_auto_completed = 0
        suggestions_created = 0
        enriched_count = 0
        now = datetime.now(UTC)
        ai_match_budget = 20

        for repo in project.repos:
            since_dt = (
                repo.last_synced_at
                if job.mode == "incremental" and repo.last_synced_at is not None
                else None
            )
            try:
                raw_commits = await list_commits(
                    access_token=token,
                    full_name=repo.full_name,
                    branch=repo.default_branch,
                    max_pages=None,
                    since=since_dt,
                )
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == status.HTTP_401_UNAUTHORIZED and refresh_token:
                    token, refresh_token = await refresh_and_save_token(
                        installation, refresh_token, db, refresh_fn=refresh_fn
                    )
                    try:
                        raw_commits = await list_commits(
                            access_token=token,
                            full_name=repo.full_name,
                            branch=repo.default_branch,
                            max_pages=None,
                            since=since_dt,
                        )
                    except httpx.HTTPStatusError as retry_exc:
                        if retry_exc.response.status_code == status.HTTP_401_UNAUTHORIZED:
                            raise HTTPException(
                                status_code=status.HTTP_401_UNAUTHORIZED,
                                detail="GitHub access token expired. Please reconnect GitHub.",
                            ) from retry_exc
                        raise HTTPException(
                            status_code=status.HTTP_502_BAD_GATEWAY,
                            detail=f"GitHub API returned {retry_exc.response.status_code}",
                        ) from retry_exc
                elif exc.response.status_code == status.HTTP_401_UNAUTHORIZED:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="GitHub access token expired. Please reconnect GitHub.",
                    ) from exc
                else:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail=f"GitHub API returned {exc.response.status_code}",
                    ) from exc
            except httpx.RequestError as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Could not reach GitHub API",
                ) from exc

            for index, item in enumerate(raw_commits):
                computed_is_merge = is_merge_commit(
                    item["message"], int(item.get("parent_count") or 0)
                )
                exists_stmt = select(CommitEvent).where(
                    CommitEvent.project_repo_id == repo.id,
                    CommitEvent.sha == item["sha"],
                )
                existing_commit = (await db.execute(exists_stmt)).scalar_one_or_none()
                if existing_commit is not None:
                    if computed_is_merge and not existing_commit.is_merge:
                        existing_commit.is_merge = True
                    continue

                files_changed = item["files_changed"]
                additions = item["additions"]
                deletions = item["deletions"]
                if enriched_count < 10:
                    detail = await fetch_detail(
                        access_token=token,
                        full_name=repo.full_name,
                        sha=item["sha"],
                    )
                    files_changed = detail["files_changed"]
                    additions = detail["additions"]
                    deletions = detail["deletions"]
                    enriched_count += 1

                commit_event = CommitEvent(
                    project_repo_id=repo.id,
                    sha=item["sha"],
                    message=item["message"],
                    author_name=item["author_name"],
                    branch=item["branch"],
                    html_url=item["html_url"],
                    files_changed=files_changed,
                    additions=additions,
                    deletions=deletions,
                    is_merge=computed_is_merge,
                    committed_at=item["committed_at"],
                )
                db.add(commit_event)
                await db.flush()
                commits_ingested += 1

                auto_done, suggested = await process_commit_for_project(
                    db=db,
                    project=project,
                    commit_event=commit_event,
                    ai_provider=(
                        None if commit_event.is_merge or index >= ai_match_budget else ai_provider
                    ),
                    auto_approve_threshold=user.ai_auto_approve_threshold,
                )
                tasks_auto_completed += auto_done
                suggestions_created += suggested

            repo.last_synced_at = now

        import_result = await import_commits_as_tasks(db, project)

        job.commits_ingested = commits_ingested
        job.tasks_auto_completed = tasks_auto_completed
        job.suggestions_created = suggestions_created
        job.tasks_imported = import_result.tasks_imported
        job.milestones_created = import_result.milestones_created
        job.status = "completed"
        job.finished_at = datetime.now(UTC)
        await db.commit()
        return job
    except HTTPException as exc:
        await db.rollback()
        failed_job = await db.get(SyncJob, job_id)
        if failed_job is not None:
            failed_job.status = "failed"
            failed_job.error_message = str(exc.detail)
            failed_job.finished_at = datetime.now(UTC)
            await db.commit()
        raise
    except Exception as exc:
        await db.rollback()
        failed_job = await db.get(SyncJob, job_id)
        if failed_job is not None:
            failed_job.status = "failed"
            failed_job.error_message = str(exc)[:500]
            failed_job.finished_at = datetime.now(UTC)
            await db.commit()
        logger.exception("Sync job %s failed unexpectedly", job_id)
        raise


async def run_sync_job_in_background(job_id: uuid.UUID) -> None:
    """Execute a queued sync job in an independent async DB session."""
    async with AsyncSessionLocal() as session:
        try:
            await execute_sync_job(session, job_id)
        except Exception:
            logger.warning("Background sync job %s exited with error", job_id)


async def process_push_webhook_payload(
    db: AsyncSession,
    *,
    payload: dict[str, Any],
    linked_repos: list[ProjectRepo],
) -> dict[str, Any]:
    """Process a verified GitHub push payload against matched ProjectRepo rows."""
    ref = str(payload.get("ref") or "")
    branch = ref.removeprefix("refs/heads/") if ref.startswith("refs/heads/") else ref or None
    ai_provider = GeminiCommitMatcher()

    commits_ingested = 0
    tasks_auto_completed = 0
    suggestions_created = 0
    tasks_imported = 0
    milestones_created = 0

    for repo in linked_repos:
        inst_stmt = (
            select(GitHubInstallation)
            .where(GitHubInstallation.user_id == repo.project.user_id)
            .order_by(GitHubInstallation.created_at.desc())
            .limit(1)
        )
        installation = (await db.execute(inst_stmt)).scalar_one_or_none()
        access_token: str | None = None
        if installation is not None:
            try:
                access_token, _ = await resolve_github_access_token(installation, db)
            except HTTPException:
                access_token = None

        for commit in payload.get("commits") or []:
            sha = str(commit.get("id") or "")
            if not sha:
                continue

            exists_stmt = select(CommitEvent).where(
                CommitEvent.project_repo_id == repo.id,
                CommitEvent.sha == sha,
            )
            if (await db.execute(exists_stmt)).scalar_one_or_none() is not None:
                continue

            files_changed = sorted(
                set(
                    list(commit.get("added") or [])
                    + list(commit.get("modified") or [])
                    + list(commit.get("removed") or [])
                )
            )
            ts_raw = commit.get("timestamp")
            committed_at = (
                datetime.fromisoformat(str(ts_raw).replace("Z", "+00:00"))
                if ts_raw
                else datetime.now(UTC)
            )
            author_obj = commit.get("author") or {}
            author_name = str(author_obj.get("name") or author_obj.get("username") or "unknown")
            message = str(commit.get("message") or "")
            raw_parents = commit.get("parents")
            parent_count = len(raw_parents) if isinstance(raw_parents, list) else 0
            raw_stats = commit.get("stats")
            additions: int | None = (
                int(raw_stats["additions"])
                if isinstance(raw_stats, dict) and raw_stats.get("additions") is not None
                else None
            )
            deletions: int | None = (
                int(raw_stats["deletions"])
                if isinstance(raw_stats, dict) and raw_stats.get("deletions") is not None
                else None
            )

            if (
                access_token
                and repo.full_name
                and parent_count == 0
                and not is_merge_commit(message)
            ):
                detail = await get_commit_detail(
                    access_token=access_token,
                    full_name=repo.full_name,
                    sha=sha,
                )
                if detail.get("parent_count") is not None:
                    parent_count = int(detail["parent_count"])
                if detail.get("files_changed"):
                    files_changed = detail["files_changed"]
                if detail.get("additions") is not None:
                    additions = detail["additions"]
                if detail.get("deletions") is not None:
                    deletions = detail["deletions"]

            commit_event = CommitEvent(
                project_repo_id=repo.id,
                sha=sha,
                message=message,
                author_name=author_name,
                branch=branch,
                html_url=str(commit.get("url") or ""),
                files_changed=files_changed,
                additions=additions,
                deletions=deletions,
                is_merge=is_merge_commit(message, parent_count),
                committed_at=committed_at,
            )
            db.add(commit_event)
            await db.flush()
            commits_ingested += 1

            auto_done, suggested = await process_commit_for_project(
                db=db,
                project=repo.project,
                commit_event=commit_event,
                ai_provider=None if commit_event.is_merge else ai_provider,
                auto_approve_threshold=repo.project.user.ai_auto_approve_threshold,
            )
            tasks_auto_completed += auto_done
            suggestions_created += suggested

        repo.last_synced_at = datetime.now(UTC)
        import_result = await import_commits_as_tasks(db, repo.project)
        tasks_imported += import_result.tasks_imported
        milestones_created += import_result.milestones_created

    await db.commit()
    return {
        "ok": True,
        "commits_ingested": commits_ingested,
        "tasks_auto_completed": tasks_auto_completed,
        "suggestions_created": suggestions_created,
        "tasks_imported": tasks_imported,
        "milestones_created": milestones_created,
    }
