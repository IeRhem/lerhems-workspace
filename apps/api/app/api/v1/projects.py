import secrets
import uuid

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit_dependency
from app.core.security import encrypt_secret, get_current_user
from app.models.project import (
    CommitEvent,
    Project,
    ProjectMilestone,
    ProjectRepo,
    ProjectTask,
    SyncJob,
    TaskCommitLink,
)
from app.models.user import GitHubInstallation, User
from app.schemas.commit import CommitEventRead, GitHubRepoOption
from app.schemas.project import (
    ProjectCreate,
    ProjectMilestoneCreate,
    ProjectMilestoneRead,
    ProjectMilestoneUpdate,
    ProjectRead,
    ProjectRepoAttach,
    ProjectRepoRead,
    ProjectSyncResponse,
    ProjectUpdate,
    RepoWebhookSetupResponse,
    SyncJobRead,
)
from app.services.github_auth import refresh_and_save_token, resolve_github_access_token
from app.services.github_client import (
    create_repo_webhook,
    get_commit_detail,
    list_repo_commits,
    list_user_repos,
    refresh_github_access_token,
)
from app.services.sync_service import (
    dispatch_qstash_job,
    execute_sync_job,
    run_sync_job_in_background,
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

    token, refresh_token = await resolve_github_access_token(
        installation, db, refresh_fn=refresh_github_access_token
    )
    try:
        repos = await list_user_repos(token, username=current_user.username)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == status.HTTP_401_UNAUTHORIZED:
            if not refresh_token:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="GitHub access token expired. Please reconnect GitHub.",
                ) from exc
            token, _ = await refresh_and_save_token(
                installation,
                refresh_token,
                db,
                refresh_fn=refresh_github_access_token,
            )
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


@router.post("/{project_id}/repos/{repo_id}/webhook", response_model=RepoWebhookSetupResponse)
async def configure_repo_webhook(
    project_id: uuid.UUID,
    repo_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RepoWebhookSetupResponse:
    """Generate a per-repo webhook secret and attempt GitHub webhook registration."""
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

    plaintext_secret = secrets.token_hex(24)
    repo.encrypted_webhook_secret = encrypt_secret(plaintext_secret)
    webhook_url = f"{settings.frontend_url.rstrip('/')}/api/v1/webhooks/github"

    auto_registered = False
    hook_id: int | None = None
    inst_stmt = (
        select(GitHubInstallation)
        .where(GitHubInstallation.user_id == current_user.id)
        .order_by(GitHubInstallation.created_at.desc())
        .limit(1)
    )
    installation = (await db.execute(inst_stmt)).scalar_one_or_none()
    if installation is not None:
        try:
            token, _ = await resolve_github_access_token(
                installation, db, refresh_fn=refresh_github_access_token
            )
            hook_id = await create_repo_webhook(
                access_token=token,
                full_name=repo.full_name,
                webhook_url=webhook_url,
                secret=plaintext_secret,
            )
            if hook_id is not None:
                repo.github_webhook_id = hook_id
                auto_registered = True
        except HTTPException:
            pass

    await db.commit()
    return RepoWebhookSetupResponse(
        repo_id=repo.id,
        webhook_url=webhook_url,
        secret=plaintext_secret,
        auto_registered=auto_registered,
        github_webhook_id=hook_id,
    )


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


@router.post(
    "/{project_id}/sync",
    response_model=ProjectSyncResponse,
    dependencies=[
        Depends(rate_limit_dependency("project_sync", limit=10, window_seconds=60, by_user=True))
    ],
)
async def sync_project_commits(
    project_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    background: bool = Query(default=False),
    full: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectSyncResponse | JSONResponse:
    """Sync GitHub repo commits inline or asynchronously via QStash / background task."""
    project = await _get_owned_project(project_id, current_user.id, db)
    if not project.repos:
        return ProjectSyncResponse(
            project_id=project.id,
            commits_ingested=0,
            tasks_auto_completed=0,
            suggestions_created=0,
            status="completed",
        )

    job = SyncJob(
        project_id=project.id,
        user_id=current_user.id,
        status="queued",
        mode="full" if full else "incremental",
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)

    if background:
        queued_via_qstash = await dispatch_qstash_job(
            f"/api/v1/internal/sync-jobs/{job.id}/run",
            {"job_id": str(job.id)},
        )
        if not queued_via_qstash:
            background_tasks.add_task(run_sync_job_in_background, job.id)
        payload = ProjectSyncResponse(
            project_id=project.id,
            job_id=job.id,
            status="queued",
        )
        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content=payload.model_dump(mode="json"),
        )

    completed_job = await execute_sync_job(
        db,
        job.id,
        list_commits_fn=list_repo_commits,
        get_detail_fn=get_commit_detail,
        refresh_fn=refresh_github_access_token,
    )
    return ProjectSyncResponse(
        project_id=project.id,
        commits_ingested=completed_job.commits_ingested,
        tasks_auto_completed=completed_job.tasks_auto_completed,
        suggestions_created=completed_job.suggestions_created,
        tasks_imported=completed_job.tasks_imported,
        milestones_created=completed_job.milestones_created,
        job_id=completed_job.id,
        status=completed_job.status,
    )


@router.get("/{project_id}/sync-jobs", response_model=list[SyncJobRead])
async def list_project_sync_jobs(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SyncJobRead]:
    """List recent repository sync jobs for an owned project."""
    project = await _get_owned_project(project_id, current_user.id, db)
    stmt = (
        select(SyncJob)
        .where(SyncJob.project_id == project.id)
        .order_by(SyncJob.created_at.desc())
        .limit(20)
    )
    jobs = (await db.execute(stmt)).scalars().all()
    return [SyncJobRead.model_validate(job) for job in jobs]


@router.get("/{project_id}/sync-jobs/{job_id}", response_model=SyncJobRead)
async def get_project_sync_job(
    project_id: uuid.UUID,
    job_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SyncJobRead:
    """Fetch the status of a specific project sync job."""
    project = await _get_owned_project(project_id, current_user.id, db)
    stmt = select(SyncJob).where(SyncJob.id == job_id, SyncJob.project_id == project.id)
    job = (await db.execute(stmt)).scalar_one_or_none()
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sync job not found")
    return SyncJobRead.model_validate(job)


@router.get("/{project_id}/commits", response_model=list[CommitEventRead])
async def list_project_commits(
    project_id: uuid.UUID,
    limit: int = Query(default=100, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
    q: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CommitEventRead]:
    """List synced GitHub commits across a project's repos (newest first) with pagination."""
    project = await _get_owned_project(project_id, current_user.id, db)
    repo_ids = [repo.id for repo in project.repos]
    if not repo_ids:
        return []

    stmt = select(CommitEvent).where(CommitEvent.project_repo_id.in_(repo_ids))
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            CommitEvent.message.ilike(term)
            | CommitEvent.author_name.ilike(term)
            | CommitEvent.sha.ilike(term)
        )
    stmt = stmt.order_by(CommitEvent.committed_at.desc()).offset(offset).limit(limit)
    commits = (await db.execute(stmt)).scalars().all()
    return [CommitEventRead.model_validate(c) for c in commits]


def _serialize_milestone(m: ProjectMilestone) -> ProjectMilestoneRead:
    return ProjectMilestoneRead(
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


@router.get("/{project_id}/milestones", response_model=list[ProjectMilestoneRead])
async def list_project_milestones(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectMilestoneRead]:
    """List project milestones newest first, with task completion counts."""
    project = await _get_owned_project(project_id, current_user.id, db)
    stmt = (
        select(ProjectMilestone)
        .options(selectinload(ProjectMilestone.commit_event), selectinload(ProjectMilestone.tasks))
        .where(ProjectMilestone.project_id == project.id)
        .order_by(ProjectMilestone.reached_at.desc(), ProjectMilestone.created_at.desc())
    )
    milestones = (await db.execute(stmt)).scalars().all()
    return [_serialize_milestone(m) for m in milestones]


@router.post(
    "/{project_id}/milestones",
    response_model=ProjectMilestoneRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_project_milestone(
    project_id: uuid.UUID,
    payload: ProjectMilestoneCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectMilestoneRead:
    """Create a manual milestone for a project."""
    project = await _get_owned_project(project_id, current_user.id, db)
    milestone = ProjectMilestone(
        project_id=project.id,
        title=payload.title,
        description=payload.description,
        source="manual",
        reached_at=payload.reached_at,
    )
    db.add(milestone)
    await db.commit()
    stmt = (
        select(ProjectMilestone)
        .options(selectinload(ProjectMilestone.commit_event), selectinload(ProjectMilestone.tasks))
        .where(ProjectMilestone.id == milestone.id)
    )
    reloaded = (await db.execute(stmt)).scalar_one()
    return _serialize_milestone(reloaded)


@router.patch("/{project_id}/milestones/{milestone_id}", response_model=ProjectMilestoneRead)
async def update_project_milestone(
    project_id: uuid.UUID,
    milestone_id: uuid.UUID,
    payload: ProjectMilestoneUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectMilestoneRead:
    """Update a project milestone's title, description, or reached date."""
    project = await _get_owned_project(project_id, current_user.id, db)
    stmt = (
        select(ProjectMilestone)
        .options(selectinload(ProjectMilestone.commit_event), selectinload(ProjectMilestone.tasks))
        .where(ProjectMilestone.id == milestone_id, ProjectMilestone.project_id == project.id)
    )
    milestone = (await db.execute(stmt)).scalar_one_or_none()
    if milestone is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(milestone, field, value)
    await db.commit()
    reloaded = (await db.execute(stmt)).scalar_one()
    return _serialize_milestone(reloaded)


@router.delete("/{project_id}/milestones/{milestone_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project_milestone(
    project_id: uuid.UUID,
    milestone_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a project milestone (detaches linked tasks)."""
    project = await _get_owned_project(project_id, current_user.id, db)
    stmt = select(ProjectMilestone).where(
        ProjectMilestone.id == milestone_id,
        ProjectMilestone.project_id == project.id,
    )
    milestone = (await db.execute(stmt)).scalar_one_or_none()
    if milestone is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found")
    await db.delete(milestone)
    await db.commit()
