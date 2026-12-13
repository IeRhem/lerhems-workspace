import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class CommitEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_repo_id: uuid.UUID
    sha: str
    message: str
    author_name: str
    branch: str | None = None
    html_url: str
    files_changed: list[str]
    additions: int | None = None
    deletions: int | None = None
    is_merge: bool = False
    committed_at: datetime


class GitHubRepoOption(BaseModel):
    github_repo_id: int
    full_name: str
    default_branch: str
    private: bool
    html_url: str
