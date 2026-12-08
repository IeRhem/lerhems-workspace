import secrets
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import decrypt_secret, get_current_user
from app.models.project import CommitEvent, Project, ProjectRepo
from app.models.user import GitHubInstallation, User
from app.schemas.commit import CommitEventRead, GitHubRepoOption
from app.schemas.project import (
    ProjectCreate,
    ProjectRead,
    ProjectRepoAttach,
    ProjectRepoRead,
    ProjectSyncResponse,
    ProjectUpdate,
)
from app.services.commit_matcher import GeminiCommitMatcher, process_commit_for_project
from app.services.github_client import get_commit_detail, list_repo_commits, list_user_repos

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
    token = decrypt_secret(installation.encrypted_access_token)
    repos = await list_user_repos(token)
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
    await db.delete(repo)
    db.expire(project, ["repos"])
    await db.commit()


@router.post("/{project_id}/sync", response_model=ProjectSyncResponse)
async def sync_project_commits(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectSyncResponse:
    """Fetch recent GitHub commits for linked repos and match them against open tasks."""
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

    token = decrypt_secret(installation.encrypted_access_token)
    ai_provider = GeminiCommitMatcher()

    commits_ingested = 0
    tasks_auto_completed = 0
    suggestions_created = 0
    enriched_count = 0
    now = datetime.now(UTC)

    for repo in project.repos:
        raw_commits = await list_repo_commits(
            access_token=token,
            full_name=repo.full_name,
            branch=repo.default_branch,
        )
        for item in raw_commits:
            exists_stmt = select(CommitEvent).where(
                CommitEvent.project_repo_id == repo.id,
                CommitEvent.sha == item["sha"],
            )
            if (await db.execute(exists_stmt)).scalar_one_or_none() is not None:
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
                committed_at=item["committed_at"],
            )
            db.add(commit_event)
            await db.flush()
            commits_ingested += 1

            auto_done, suggested = await process_commit_for_project(
                db=db,
                project=project,
                commit_event=commit_event,
                ai_provider=ai_provider,
                auto_approve_threshold=current_user.ai_auto_approve_threshold,
            )
            tasks_auto_completed += auto_done
            suggestions_created += suggested

        repo.last_synced_at = now

    await db.commit()
    return ProjectSyncResponse(
        project_id=project.id,
        commits_ingested=commits_ingested,
        tasks_auto_completed=tasks_auto_completed,
        suggestions_created=suggestions_created,
    )


@router.get("/{project_id}/commits", response_model=list[CommitEventRead])
async def list_project_commits(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CommitEventRead]:
    """List recent GitHub commits across all repos attached to a project."""
    project = await _get_owned_project(project_id, current_user.id, db)
    repo_ids = [repo.id for repo in project.repos]
    if not repo_ids:
        return []

    stmt = (
        select(CommitEvent)
        .where(CommitEvent.project_repo_id.in_(repo_ids))
        .order_by(CommitEvent.committed_at.desc())
        .limit(50)
    )
    commits = (await db.execute(stmt)).scalars().all()
    return [CommitEventRead.model_validate(c) for c in commits]
