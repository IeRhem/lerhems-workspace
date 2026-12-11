import secrets
import uuid
from datetime import UTC, datetime, timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import decrypt_secret, encrypt_secret, get_current_user
from app.models.project import (
    CommitEvent,
    Project,
    ProjectMilestone,
    ProjectRepo,
    ProjectTask,
    TaskCommitLink,
)
from app.models.user import GitHubInstallation, User
from app.schemas.commit import CommitEventRead, GitHubRepoOption
from app.schemas.project import (
    ProjectCreate,
    ProjectMilestoneRead,
    ProjectRead,
    ProjectRepoAttach,
    ProjectRepoRead,
    ProjectSyncResponse,
    ProjectUpdate,
)
from app.services.commit_import import import_commits_as_tasks, is_merge_commit
from app.services.commit_matcher import GeminiCommitMatcher, process_commit_for_project
from app.services.github_client import (
    get_commit_detail,
    list_repo_commits,
    list_user_repos,
    pack_github_tokens,
    refresh_github_access_token,
    unpack_github_tokens,
)

router = APIRouter(prefix="/projects", tags=["projects"])


def _serialize_project(project: Project) -> ProjectRead:
    total = len(project.tasks)
    completed = sum(1 for task in project.tasks if task.status == "done")
    progress = round((completed / total) * 100.0, 2) if total > 0 else 0.0
    return ProjectRead(
        id=project.id,
        user_id=project.user_id,
        name=project.name,
        key_prefix=project.key_prefix,
        description=project.description,
        accent_color=project.accent_color,
        status=project.status,  # type: ignore[arg-type]
        is_public=project.is_public,
        public_slug=project.public_slug,
        created_at=project.created_at,
        total_tasks=total,
        completed_tasks=completed,
        progress_percent=progress,
        repos=[ProjectRepoRead.model_validate(repo) for repo in project.repos],
    )


async def _get_owned_project(
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> Project:
    stmt = (
        select(Project)
        .options(selectinload(Project.repos), selectinload(Project.tasks))
        .execution_options(populate_existing=True)
        .where(Project.id == project_id, Project.user_id == user_id)
    )
    project = (await db.execute(stmt)).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


async def _refresh_and_save_token(
    installation: GitHubInstallation,
    refresh_token: str,
    db: AsyncSession,
) -> tuple[str, str | None]:
    """Refresh an expired GitHub token and persist the rotated credentials."""
    try:
        tokens = await refresh_github_access_token(refresh_token)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="GitHub access token expired. Please reconnect GitHub.",
        ) from exc

    new_access = str(tokens["access_token"])
    new_refresh = str(tokens["refresh_token"]) if tokens.get("refresh_token") else None
    expires_in = tokens.get("expires_in")
    installation.encrypted_access_token = encrypt_secret(
        pack_github_tokens(new_access, new_refresh)
    )
    installation.token_expires_at = (
        datetime.now(UTC) + timedelta(seconds=int(expires_in))
        if expires_in is not None
        else None
    )
    await db.commit()
    return new_access, new_refresh


async def _resolve_github_access_token(
    installation: GitHubInstallation,
    db: AsyncSession,
) -> tuple[str, str | None]:
    """Decrypt the stored GitHub token and refresh proactively if near expiry."""
    raw_secret = decrypt_secret(installation.encrypted_access_token)
    access_token, refresh_token = unpack_github_tokens(raw_secret)
    expires_at = installation.token_expires_at
    if expires_at is not None:
        normalized_expiry = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=UTC)
        if datetime.now(UTC) + timedelta(seconds=60) >= normalized_expiry and refresh_token:
            return await _refresh_and_save_token(installation, refresh_token, db)
    return access_token, refresh_token


@router.get("/github/available-repos", response_model=list[GitHubRepoOption])
async def get_available_github_repos(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[GitHubRepoOption]:
    """List repositories accessible from the user's connected GitHub account."""
    stmt = (
        select(GitHubInstallation)
        .where(GitHubInstallation.user_id == current_user.id)
        .order_by(GitHubInstallation.created_at.desc())
        .limit(1)
    )
    installation = (await db.execute(stmt)).scalar_one_or_none()
    if installation is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No GitHub connection found for this account",
        )

    token, refresh_token = await _resolve_github_access_token(installation, db)
    try:
        repos = await list_user_repos(token, username=current_user.username)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == status.HTTP_401_UNAUTHORIZED:
            if not refresh_token:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="GitHub access token expired. Please reconnect GitHub.",
                ) from exc
            token, _ = await _refresh_and_save_token(installation, refresh_token, db)
            try:
                repos = await list_user_repos(token, username=current_user.username)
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
            except httpx.RequestError as retry_exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Could not reach GitHub API",
                ) from retry_exc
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

    return [
        GitHubRepoOption(
            github_repo_id=int(repo["id"]),
            full_name=str(repo["full_name"]),
            default_branch=str(repo.get("default_branch") or "main"),
            private=bool(repo.get("private", False)),
            html_url=str(repo.get("html_url") or ""),
        )
        for repo in repos
    ]


@router.get("", response_model=list[ProjectRead])
async def list_projects(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectRead]:
    """List all projects belonging to the authenticated user."""
    stmt = (
        select(Project)
        .options(selectinload(Project.repos), selectinload(Project.tasks))
        .where(Project.user_id == current_user.id)
        .order_by(Project.created_at.desc())
    )
    projects = (await db.execute(stmt)).scalars().all()
    return [_serialize_project(project) for project in projects]


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectRead:
    """Create a new project for the authenticated user."""
    slug = f"{payload.key_prefix.lower()}-{secrets.token_hex(4)}" if payload.is_public else None
    project = Project(
        user_id=current_user.id,
        name=payload.name,
        key_prefix=payload.key_prefix.upper(),
        description=payload.description,
        accent_color=payload.accent_color,
        status=payload.status,
        is_public=payload.is_public,
        public_slug=slug,
    )
    db.add(project)
    await db.commit()
    reloaded = await _get_owned_project(project.id, current_user.id, db)
    return _serialize_project(reloaded)


@router.get("/{project_id}", response_model=ProjectRead)
async def get_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectRead:
    """Fetch a single project by ID."""
    project = await _get_owned_project(project_id, current_user.id, db)
    return _serialize_project(project)


@router.patch("/{project_id}", response_model=ProjectRead)
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectRead:
    """Update project metadata or visibility."""
    project = await _get_owned_project(project_id, current_user.id, db)
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(project, field, value)
    if project.is_public and not project.public_slug:
        project.public_slug = f"{project.key_prefix.lower()}-{secrets.token_hex(4)}"
    await db.commit()
    reloaded = await _get_owned_project(project.id, current_user.id, db)
    return _serialize_project(reloaded)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete an owned project and its tasks."""
    project = await _get_owned_project(project_id, current_user.id, db)
    await db.delete(project)
    await db.commit()


@router.post(
    "/{project_id}/repos",
    response_model=ProjectRepoRead,
    status_code=status.HTTP_201_CREATED,
)
async def attach_project_repo(
    project_id: uuid.UUID,
    payload: ProjectRepoAttach,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectRepoRead:
    """Attach a GitHub repository to a project."""
    project = await _get_owned_project(project_id, current_user.id, db)
    existing_stmt = select(ProjectRepo).where(
        ProjectRepo.project_id == project.id,
        ProjectRepo.github_repo_id == payload.github_repo_id,
    )
    existing = (await db.execute(existing_stmt)).scalar_one_or_none()
    if existing is not None:
        return ProjectRepoRead.model_validate(existing)

    repo = ProjectRepo(
        project_id=project.id,
        github_repo_id=payload.github_repo_id,
        full_name=payload.full_name,
        default_branch=payload.default_branch,
    )
    db.add(repo)
    await db.commit()
    await db.refresh(repo)
    return ProjectRepoRead.model_validate(repo)


@router.delete("/{project_id}/repos/{repo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unlink_project_repo(
    project_id: uuid.UUID,
    repo_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Unlink a GitHub repository from an owned project."""
    project = await _get_owned_project(project_id, current_user.id, db)
    repo_stmt = select(ProjectRepo).where(
        ProjectRepo.id == repo_id,
        ProjectRepo.project_id == project.id,
    )
    repo = (await db.execute(repo_stmt)).scalar_one_or_none()
    if repo is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Linked repository not found",
        )
    # Preserve provenance on imported milestones and tasks before cascade-deleting repo commits.
    ms_preserve_stmt = (
        select(ProjectMilestone, CommitEvent)
        .join(CommitEvent, CommitEvent.id == ProjectMilestone.commit_event_id)
        .where(CommitEvent.project_repo_id == repo.id)
    )
    for milestone, commit_ev in (await db.execute(ms_preserve_stmt)).all():
        milestone.source_repo_full_name = milestone.source_repo_full_name or repo.full_name
        milestone.source_commit_sha = milestone.source_commit_sha or commit_ev.sha

    task_preserve_stmt = (
        select(ProjectTask, CommitEvent)
        .join(TaskCommitLink, TaskCommitLink.task_id == ProjectTask.id)
        .join(CommitEvent, CommitEvent.id == TaskCommitLink.commit_event_id)
        .where(
            CommitEvent.project_repo_id == repo.id,
            ProjectTask.completion_source == "commit_import",
        )
    )
    for imported_task, commit_ev in (await db.execute(task_preserve_stmt)).all():
        imported_task.source_repo_full_name = (
            imported_task.source_repo_full_name or repo.full_name
        )
        imported_task.source_commit_sha = imported_task.source_commit_sha or commit_ev.sha

    await db.flush()
    await db.delete(repo)
    db.expire(project, ["repos"])
    await db.commit()


@router.post("/{project_id}/sync", response_model=ProjectSyncResponse)
async def sync_project_commits(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectSyncResponse:
    """Fetch the full GitHub history of linked repos, match commits against open tasks,
    then import remaining commits as done tasks and merge commits as milestones."""
    project = await _get_owned_project(project_id, current_user.id, db)
    if not project.repos:
        return ProjectSyncResponse(
            project_id=project.id,
            commits_ingested=0,
            tasks_auto_completed=0,
            suggestions_created=0,
        )

    inst_stmt = (
        select(GitHubInstallation)
        .where(GitHubInstallation.user_id == current_user.id)
        .order_by(GitHubInstallation.created_at.desc())
        .limit(1)
    )
    installation = (await db.execute(inst_stmt)).scalar_one_or_none()
    if installation is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Connect your GitHub account before syncing repositories",
        )

    token, refresh_token = await _resolve_github_access_token(installation, db)
    ai_provider = GeminiCommitMatcher()

    commits_ingested = 0
    tasks_auto_completed = 0
    suggestions_created = 0
    enriched_count = 0
    now = datetime.now(UTC)
    # Only the newest commits per repo go through (paid) AI matching; older history
    # still gets deterministic key matching and is imported as completed work.
    ai_match_budget = 20

    for repo in project.repos:
        try:
            raw_commits = await list_repo_commits(
                access_token=token,
                full_name=repo.full_name,
                branch=repo.default_branch,
                max_pages=None,
            )
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == status.HTTP_401_UNAUTHORIZED and refresh_token:
                token, refresh_token = await _refresh_and_save_token(
                    installation, refresh_token, db
                )
                try:
                    raw_commits = await list_repo_commits(
                        access_token=token,
                        full_name=repo.full_name,
                        branch=repo.default_branch,
                        max_pages=None,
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
                detail = await get_commit_detail(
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
                auto_approve_threshold=current_user.ai_auto_approve_threshold,
            )
            tasks_auto_completed += auto_done
            suggestions_created += suggested

        repo.last_synced_at = now

    import_result = await import_commits_as_tasks(db, project)
    await db.commit()
    return ProjectSyncResponse(
        project_id=project.id,
        commits_ingested=commits_ingested,
        tasks_auto_completed=tasks_auto_completed,
        suggestions_created=suggestions_created,
        tasks_imported=import_result.tasks_imported,
        milestones_created=import_result.milestones_created,
    )


@router.get("/{project_id}/commits", response_model=list[CommitEventRead])
async def list_project_commits(
    project_id: uuid.UUID,
    limit: int = Query(default=1000, ge=1, le=5000),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CommitEventRead]:
    """List all synced GitHub commits across the repos attached to a project (newest first)."""
    project = await _get_owned_project(project_id, current_user.id, db)
    repo_ids = [repo.id for repo in project.repos]
    if not repo_ids:
        return []

    stmt = (
        select(CommitEvent)
        .where(CommitEvent.project_repo_id.in_(repo_ids))
        .order_by(CommitEvent.committed_at.desc())
        .limit(limit)
    )
    commits = (await db.execute(stmt)).scalars().all()
    return [CommitEventRead.model_validate(c) for c in commits]


@router.get("/{project_id}/milestones", response_model=list[ProjectMilestoneRead])
async def list_project_milestones(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectMilestoneRead]:
    """List project milestones (merges) newest first, with task completion counts."""
    project = await _get_owned_project(project_id, current_user.id, db)
    stmt = (
        select(ProjectMilestone)
        .options(selectinload(ProjectMilestone.commit_event), selectinload(ProjectMilestone.tasks))
        .where(ProjectMilestone.project_id == project.id)
        .order_by(ProjectMilestone.reached_at.desc(), ProjectMilestone.created_at.desc())
    )
    milestones = (await db.execute(stmt)).scalars().all()
    return [
        ProjectMilestoneRead(
            id=m.id,
            project_id=m.project_id,
            commit_event_id=m.commit_event_id,
            title=m.title,
            description=m.description,
            source=m.source,
            reached_at=m.reached_at,
            created_at=m.created_at,
            commit_sha=m.commit_event.sha if m.commit_event else m.source_commit_sha,
            commit_url=m.commit_event.html_url if m.commit_event else None,
            task_count=len(m.tasks),
            completed_task_count=sum(1 for t in m.tasks if t.status == "done"),
        )
        for m in milestones
    ]
