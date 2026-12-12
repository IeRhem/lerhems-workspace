import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.common import ProjectStatus


class ProjectRepoAttach(BaseModel):
    github_repo_id: int
    full_name: str = Field(min_length=3, max_length=255)
    default_branch: str = Field(default="main", min_length=1, max_length=100)


class ProjectRepoRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    github_repo_id: int
    full_name: str
    default_branch: str
    last_synced_at: datetime | None = None
    webhook_configured: bool = False
    github_webhook_id: int | None = None

    @model_validator(mode="before")
    @classmethod
    def _derive_webhook_flag(cls, data: object) -> object:
        if hasattr(data, "__dict__") and not isinstance(data, dict):
            encrypted = getattr(data, "encrypted_webhook_secret", None)
            if encrypted:
                return {
                    "id": data.id,
                    "project_id": data.project_id,
                    "github_repo_id": data.github_repo_id,
                    "full_name": data.full_name,
                    "default_branch": data.default_branch,
                    "last_synced_at": data.last_synced_at,
                    "webhook_configured": True,
                    "github_webhook_id": getattr(data, "github_webhook_id", None),
                }
        return data


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    key_prefix: str = Field(min_length=2, max_length=12, pattern=r"^[A-Za-z0-9]+$")
    description: str | None = None
    accent_color: str = Field(default="#84cc16", max_length=32)
    status: ProjectStatus = "active"
    is_public: bool = False


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=140)
    description: str | None = None
    accent_color: str | None = Field(default=None, max_length=32)
    status: ProjectStatus | None = None
    is_public: bool | None = None


class ProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    name: str
    key_prefix: str
    description: str | None = None
    accent_color: str
    status: ProjectStatus
    is_public: bool
    public_slug: str | None = None
    created_at: datetime
    total_tasks: int = 0
    completed_tasks: int = 0
    progress_percent: float = 0.0
    my_role: Literal["owner", "editor", "viewer"] = "owner"
    repos: list[ProjectRepoRead] = []


class ProjectSyncResponse(BaseModel):
    project_id: uuid.UUID
    commits_ingested: int = 0
    tasks_auto_completed: int = 0
    suggestions_created: int = 0
    tasks_imported: int = 0
    milestones_created: int = 0
    job_id: uuid.UUID | None = None
    status: str = "completed"


class SyncJobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    status: str
    mode: str
    commits_ingested: int
    tasks_auto_completed: int
    suggestions_created: int
    tasks_imported: int
    milestones_created: int
    error_message: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    created_at: datetime


class RepoWebhookSetupResponse(BaseModel):
    repo_id: uuid.UUID
    webhook_url: str
    secret: str
    auto_registered: bool
    github_webhook_id: int | None = None


class PullRequestEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_repo_id: uuid.UUID
    pr_number: int
    title: str
    state: str
    author_login: str
    html_url: str
    head_branch: str | None = None
    base_branch: str | None = None
    merged_at: datetime | None = None
    updated_at: datetime


class ProjectMemberCreate(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    role: Literal["editor", "viewer"] = "editor"


class ProjectMemberRead(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    user_id: uuid.UUID
    username: str
    avatar_url: str | None = None
    role: Literal["owner", "editor", "viewer"]
    created_at: datetime


class ImportIssuesResponse(BaseModel):
    issues_imported: int
    skipped: int


class ProjectMilestoneCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    description: str | None = None
    reached_at: datetime | None = None


class ProjectMilestoneUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    description: str | None = None
    reached_at: datetime | None = None


class ProjectMilestoneRead(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    commit_event_id: uuid.UUID | None = None
    title: str
    description: str | None = None
    source: str
    reached_at: datetime | None = None
    created_at: datetime
    commit_sha: str | None = None
    commit_url: str | None = None
    task_count: int = 0
    completed_task_count: int = 0
