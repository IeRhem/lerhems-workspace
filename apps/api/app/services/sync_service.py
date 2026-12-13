import base64
import hashlib
import hmac
import json
import logging
import time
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
from app.models.project import (
    CommitEvent,
    Project,
    ProjectRepo,
    ProjectTask,
    PullRequestEvent,
    SyncJob,
)
from app.models.user import GitHubInstallation, User
from app.services.commit_import import (
    import_commits_as_tasks,
    insert_task_with_unique_key,
    is_merge_commit,
)
from app.services.commit_matcher import (
    GeminiCommitMatcher,
    match_task_keys_deterministic,
    process_commit_for_project,
)
from app.services.github_auth import refresh_and_save_token, resolve_github_access_token
from app.services.github_client import (
    get_commit_detail,
    list_repo_commits,
    list_repo_pull_requests,
)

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


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def _verify_qstash_jwt(token: str, request: Request, body: bytes) -> bool:
    """Verify an Upstash QStash JWT signature and claims (iss, exp, nbf, sub, body)."""
    keys = [
        key
        for key in (
            settings.qstash_current_signing_key.strip(),
            settings.qstash_next_signing_key.strip(),
        )
        if key
    ]
    if not keys:
        return False

    parts = token.strip().split(".")
    if len(parts) != 3:
        return False
    header_b64, payload_b64, sig_b64 = parts

    try:
        header = json.loads(_b64url_decode(header_b64))
        payload = json.loads(_b64url_decode(payload_b64))
        sig_bytes = _b64url_decode(sig_b64)
    except (ValueError, TypeError, json.JSONDecodeError, RecursionError):
        return False

    if not isinstance(header, dict) or not isinstance(payload, dict):
        return False
    if header.get("alg") != "HS256":
        return False

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    if not any(
        hmac.compare_digest(
            hmac.new(key.encode("utf-8"), signing_input, hashlib.sha256).digest(),
            sig_bytes,
        )
        for key in keys
    ):
        return False

    if payload.get("iss") != "Upstash":
        return False

    now = time.time()
    exp = payload.get("exp")
    if isinstance(exp, bool) or not isinstance(exp, (int, float)) or now >= exp:
        return False

    if "nbf" in payload and payload["nbf"] is not None:
        nbf = payload["nbf"]
        if isinstance(nbf, bool) or not isinstance(nbf, (int, float)) or now < nbf:
            return False

    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub:
        return False
    allowed_subs = {str(request.url)}
    callback_base = settings.qstash_callback_base_url.strip().rstrip("/")
    if callback_base:
        query_suffix = f"?{request.url.query}" if request.url.query else ""
        allowed_subs.add(f"{callback_base}{request.url.path}{query_suffix}")
    if sub not in allowed_subs:
        return False

    body_claim = payload.get("body")
    if not isinstance(body_claim, str) or not body_claim:
        return False
    digest = hashlib.sha256(body).digest()
    expected_b64url = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    expected_b64 = base64.b64encode(digest).decode("ascii").rstrip("=")
    normalized_claim = body_claim.rstrip("=")
    if not (
        hmac.compare_digest(normalized_claim, expected_b64url)
        or hmac.compare_digest(normalized_claim, expected_b64)
    ):
        return False

    return True


def verify_qstash_or_internal_signature(request: Request, body: bytes) -> bool:
    """Verify internal worker callback authenticity via worker secret or Upstash signature."""
    expected_worker_secret = hmac.new(
        settings.secret_key.encode("utf-8"),
        b"workspace-worker",
        hashlib.sha256,
    ).hexdigest()
    provided_secret = request.headers.get("X-Workspace-Worker-Secret", "")
    if provided_secret and hmac.compare_digest(provided_secret, expected_worker_secret):
        return True

    upstash_sig = request.headers.get("Upstash-Signature", "")
    if upstash_sig:
        return _verify_qstash_jwt(upstash_sig, request, body)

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

            # Best-effort sync of recent Pull Requests alongside commit history
            try:
                raw_prs = await list_repo_pull_requests(token, repo.full_name, per_page=30)
                for pr in raw_prs:
                    if isinstance(pr, dict) and pr.get("number") is not None:
                        await upsert_pull_request_event(db, repo.id, pr)
            except httpx.HTTPError:
                logger.info("Skipping PR sync for %s (non-fatal HTTP error)", repo.full_name)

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


def _parse_iso_dt(raw: Any) -> datetime | None:
    if not raw or not isinstance(raw, str):
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None


async def upsert_pull_request_event(
    db: AsyncSession,
    project_repo_id: uuid.UUID,
    pr: dict[str, Any],
) -> PullRequestEvent:
    """Create or update a PullRequestEvent record from GitHub PR JSON."""
    pr_number = int(pr["number"])
    stmt = select(PullRequestEvent).where(
        PullRequestEvent.project_repo_id == project_repo_id,
        PullRequestEvent.pr_number == pr_number,
    )
    existing = (await db.execute(stmt)).scalar_one_or_none()
    merged_at = _parse_iso_dt(pr.get("merged_at"))
    state = "merged" if merged_at is not None else str(pr.get("state") or "open")
    updated_at = _parse_iso_dt(pr.get("updated_at")) or datetime.now(UTC)
    author_login = str((pr.get("user") or {}).get("login") or "unknown")
    head_branch = (pr.get("head") or {}).get("ref")
    base_branch = (pr.get("base") or {}).get("ref")

    if existing is None:
        record = PullRequestEvent(
            project_repo_id=project_repo_id,
            pr_number=pr_number,
            title=str(pr.get("title") or f"PR #{pr_number}")[:300],
            state=state,
            author_login=author_login[:120],
            html_url=str(pr.get("html_url") or ""),
            head_branch=str(head_branch)[:120] if head_branch else None,
            base_branch=str(base_branch)[:120] if base_branch else None,
            merged_at=merged_at,
            updated_at=updated_at,
        )
        db.add(record)
        await db.flush()
        return record

    existing.title = str(pr.get("title") or existing.title)[:300]
    existing.state = state
    existing.html_url = str(pr.get("html_url") or existing.html_url)
    existing.head_branch = str(head_branch)[:120] if head_branch else existing.head_branch
    existing.base_branch = str(base_branch)[:120] if base_branch else existing.base_branch
    existing.merged_at = merged_at or existing.merged_at
    existing.updated_at = updated_at
    await db.flush()
    return existing


async def process_pull_request_webhook_payload(
    db: AsyncSession,
    *,
    payload: dict[str, Any],
    linked_repos: list[ProjectRepo],
) -> dict[str, Any]:
    """Upsert PR state and auto-complete matching open tasks when merged."""
    pr = payload.get("pull_request")
    if not isinstance(pr, dict) or pr.get("number") is None:
        return {"ok": True, "prs_synced": 0, "tasks_auto_completed": 0}

    prs_synced = 0
    tasks_auto_completed = 0
    is_merged = bool(payload.get("action") == "closed" and pr.get("merged"))
    title = str(pr.get("title") or "")
    body = str(pr.get("body") or "")
    head_branch = (pr.get("head") or {}).get("ref")
    now = datetime.now(UTC)

    for repo in linked_repos:
        await upsert_pull_request_event(db, repo.id, pr)
        prs_synced += 1

        if is_merged:
            open_stmt = select(ProjectTask).where(
                ProjectTask.project_id == repo.project_id,
                ProjectTask.status != "done",
            )
            open_tasks = list((await db.execute(open_stmt)).scalars().all())
            matches = match_task_keys_deterministic(
                commit_message=f"{title}\n{body}",
                branch=str(head_branch) if head_branch else None,
                open_tasks=open_tasks,
            )
            for match in matches:
                match.task.status = "done"
                match.task.completion_source = "commit_rule"
                match.task.completed_at = now
                tasks_auto_completed += 1

    await db.commit()
    return {
        "ok": True,
        "prs_synced": prs_synced,
        "tasks_auto_completed": tasks_auto_completed,
    }


async def process_issues_webhook_payload(
    db: AsyncSession,
    *,
    payload: dict[str, Any],
    linked_repos: list[ProjectRepo],
) -> dict[str, Any]:
    """Sync GitHub issue open/close events with project tasks."""
    issue = payload.get("issue")
    action = str(payload.get("action") or "")
    if not isinstance(issue, dict) or issue.get("number") is None or "pull_request" in issue:
        return {"ok": True, "issues_imported": 0, "issues_closed": 0}

    issue_number = int(issue["number"])
    issue_title = str(issue.get("title") or f"Issue #{issue_number}")[:240]
    issue_body = str(issue.get("body") or "").strip()
    issue_url = str(issue.get("html_url") or "")
    now = datetime.now(UTC)

    issues_imported = 0
    issues_closed = 0

    for repo in linked_repos:
        existing_stmt = select(ProjectTask).where(
            ProjectTask.project_id == repo.project_id,
            ProjectTask.external_issue_number == issue_number,
        )
        existing_task = (await db.execute(existing_stmt)).scalar_one_or_none()

        if action == "closed":
            if existing_task is not None and existing_task.status != "done":
                existing_task.status = "done"
                existing_task.completion_source = "commit_rule"
                existing_task.completed_at = now
                issues_closed += 1
        elif action in {"opened", "reopened"}:
            if existing_task is None:
                desc = f"{issue_body}\n\nGitHub Issue #{issue_number}: {issue_url}".strip()
                def _build_webhook_issue_task(
                    key: str,
                    _num: int = issue_number,
                    _title: str = issue_title,
                    _desc: str = desc,
                    _repo: ProjectRepo = repo,
                ) -> ProjectTask:
                    return ProjectTask(
                        project_id=_repo.project_id,
                        task_key=key,
                        title=_title,
                        description=_desc,
                        status="todo",
                        priority="medium",
                        external_issue_number=_num,
                        source_repo_full_name=_repo.full_name,
                    )

                await insert_task_with_unique_key(
                    db, repo.project_id, _build_webhook_issue_task
                )
                issues_imported += 1
            elif action == "reopened" and existing_task.status == "done":
                existing_task.status = "todo"
                existing_task.completed_at = None
                existing_task.completion_source = None

    await db.commit()
    return {
        "ok": True,
        "issues_imported": issues_imported,
        "issues_closed": issues_closed,
    }
