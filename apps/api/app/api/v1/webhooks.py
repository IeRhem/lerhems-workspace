from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.security import decrypt_secret, verify_github_signature
from app.models.project import CommitEvent, Project, ProjectRepo
from app.models.user import GitHubInstallation
from app.services.commit_import import import_commits_as_tasks, is_merge_commit
from app.services.commit_matcher import GeminiCommitMatcher, process_commit_for_project
from app.services.github_client import get_commit_detail, unpack_github_tokens

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


@router.post("/github")
async def github_webhook(
    request: Request,
    x_hub_signature_256: str | None = Header(default=None),
    x_github_event: str = Header(default="push"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Ingest signed GitHub webhook events and trigger commit-to-task matching."""
    payload_bytes = await request.body()
    if not verify_github_signature(
        payload=payload_bytes,
        signature_header=x_hub_signature_256,
        secret=settings.github_webhook_secret,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook signature",
        )

    if x_github_event == "ping":
        return {"ok": True, "event": "ping"}

    if x_github_event != "push":
        return {"ok": True, "event": x_github_event, "ignored": True}

    payload: dict[str, Any] = await request.json()
    repo_info = payload.get("repository") or {}
    github_repo_id = repo_info.get("id")
    full_name = repo_info.get("full_name")

    if not github_repo_id and not full_name:
        return {"ok": True, "commits_ingested": 0}

    repo_stmt = (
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
    linked_repos = list((await db.execute(repo_stmt)).scalars().all())
    if not linked_repos:
        return {"ok": True, "commits_ingested": 0}

    ref = str(payload.get("ref") or "")
    branch = ref.removeprefix("refs/heads/") if ref.startswith("refs/heads/") else ref or None
    ai_provider = GeminiCommitMatcher()

    commits_ingested = 0
    tasks_auto_completed = 0
    suggestions_created = 0
    tasks_imported = 0
    milestones_created = 0

    for repo in linked_repos:
        # Look up optional installation token so we can inspect commit parents / stats when needed.
        inst_stmt = (
            select(GitHubInstallation)
            .where(GitHubInstallation.user_id == repo.project.user_id)
            .order_by(GitHubInstallation.created_at.desc())
            .limit(1)
        )
        installation = (await db.execute(inst_stmt)).scalar_one_or_none()
        access_token: str | None = None
        if installation is not None:
            access_token, _ = unpack_github_tokens(
                decrypt_secret(installation.encrypted_access_token)
            )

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
