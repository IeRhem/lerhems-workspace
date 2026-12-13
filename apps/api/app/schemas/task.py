import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import (
    CommitLinkStatus,
    CompletionSource,
    MatchType,
    PriorityLevel,
    TaskStatus,
)


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    description: str | None = None
    status: TaskStatus = "todo"
    priority: PriorityLevel = "medium"
    due_date: date | None = None
    scheduled_start: datetime | None = None
    scheduled_end: datetime | None = None
    linked_goal_id: uuid.UUID | None = None
    milestone_id: uuid.UUID | None = None
    assignee_id: uuid.UUID | None = None
    parent_task_id: uuid.UUID | None = None
    estimate_minutes: int | None = Field(default=None, ge=1, le=525600)
    labels: list[str] = Field(default_factory=list, max_length=20)
    blocked_by_ids: list[uuid.UUID] = Field(default_factory=list, max_length=100)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    description: str | None = None
    status: TaskStatus | None = None
    priority: PriorityLevel | None = None
    due_date: date | None = None
    scheduled_start: datetime | None = None
    scheduled_end: datetime | None = None
    linked_goal_id: uuid.UUID | None = None
    milestone_id: uuid.UUID | None = None
    assignee_id: uuid.UUID | None = None
    parent_task_id: uuid.UUID | None = None
    estimate_minutes: int | None = Field(default=None, ge=1, le=525600)
    started_at: datetime | None = None
    labels: list[str] | None = None
    blocked_by_ids: list[uuid.UUID] | None = None
    canvas_x: float | None = None
    canvas_y: float | None = None


class CommitEventSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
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


class TaskCommitLinkRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    commit_event_id: uuid.UUID
    match_type: MatchType
    confidence: float
    status: CommitLinkStatus
    ai_reasoning: str | None = None
    reviewed_at: datetime | None = None
    created_at: datetime
    commit_event: CommitEventSummary | None = None


class TaskRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    task_key: str
    title: str
    description: str | None = None
    status: TaskStatus
    priority: PriorityLevel
    due_date: date | None = None
    scheduled_start: datetime | None = None
    scheduled_end: datetime | None = None
    linked_goal_id: uuid.UUID | None = None
    completion_source: CompletionSource | None = None
    milestone_id: uuid.UUID | None = None
    assignee_id: uuid.UUID | None = None
    assignee_username: str | None = None
    parent_task_id: uuid.UUID | None = None
    estimate_minutes: int | None = None
    started_at: datetime | None = None
    labels: list[str] = []
    blocked_by_ids: list[uuid.UUID] = []
    external_issue_number: int | None = None
    canvas_x: float | None = None
    canvas_y: float | None = None
    completed_at: datetime | None = None
    created_at: datetime
    commit_links: list[TaskCommitLinkRead] = []


class TaskCommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body", mode="before")
    @classmethod
    def _strip_body(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class TaskCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    author_id: uuid.UUID
    author_username: str | None = None
    body: str
    created_at: datetime
    updated_at: datetime | None = None


class TaskActivityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    actor_id: uuid.UUID | None = None
    actor_username: str | None = None
    action: str
    details: dict[str, object]
    created_at: datetime


class PendingVerificationRead(BaseModel):
    link_id: uuid.UUID
    task_id: uuid.UUID
    task_key: str
    task_title: str
    project_id: uuid.UUID
    project_name: str
    commit_sha: str
    commit_message: str
    commit_url: str
    confidence: float
    ai_reasoning: str | None = None
    created_at: datetime


class VerificationReviewRequest(BaseModel):
    decision: Literal["approve", "dismiss"]
