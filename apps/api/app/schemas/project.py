import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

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
    repos: list[ProjectRepoRead] = []


class ProjectSyncResponse(BaseModel):
    project_id: uuid.UUID
    commits_ingested: int
    tasks_auto_completed: int
    suggestions_created: int
    tasks_imported: int = 0
    milestones_created: int = 0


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
