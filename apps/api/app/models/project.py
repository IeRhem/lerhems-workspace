import uuid
from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.user import utcnow

if TYPE_CHECKING:
    from app.models.user import User


class Project(Base):
    """A software project tracked in Workspace and optionally synced with GitHub repos."""

    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    key_prefix: Mapped[str] = mapped_column(String(12), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    accent_color: Mapped[str] = mapped_column(String(32), default="#84cc16", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)
    is_public: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    public_slug: Mapped[str | None] = mapped_column(
        String(80), unique=True, index=True, nullable=True
    )
    next_task_number: Mapped[int] = mapped_column(
        Integer, default=1, server_default="1", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="projects")  # type: ignore[name-defined]
    repos: Mapped[list["ProjectRepo"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    tasks: Mapped[list["ProjectTask"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    milestones: Mapped[list["ProjectMilestone"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )
    members: Mapped[list["ProjectMember"]] = relationship(
        back_populates="project", cascade="all, delete-orphan"
    )


class ProjectRepo(Base):
    """GitHub repository connected to a Workspace project."""

    __tablename__ = "project_repos"
    __table_args__ = (UniqueConstraint("project_id", "github_repo_id", name="uq_project_repo"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    github_repo_id: Mapped[int] = mapped_column(BigInteger, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    default_branch: Mapped[str] = mapped_column(String(100), default="main", nullable=False)
    encrypted_webhook_secret: Mapped[str | None] = mapped_column(Text, nullable=True)
    github_webhook_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    project: Mapped[Project] = relationship(back_populates="repos")
    commits: Mapped[list["CommitEvent"]] = relationship(
        back_populates="project_repo", cascade="all, delete-orphan"
    )
    pull_requests: Mapped[list["PullRequestEvent"]] = relationship(
        back_populates="project_repo", cascade="all, delete-orphan"
    )


class ProjectTask(Base):
    """Actionable task inside a project with deterministic key and optional canvas coords."""

    __tablename__ = "project_tasks"
    __table_args__ = (UniqueConstraint("project_id", "task_key", name="uq_project_task_key"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    task_key: Mapped[str] = mapped_column(String(24), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="todo", nullable=False)
    priority: Mapped[str] = mapped_column(String(16), default="medium", nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    scheduled_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    scheduled_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    linked_goal_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("goals.id", ondelete="SET NULL"), nullable=True
    )
    completion_source: Mapped[str | None] = mapped_column(String(24), nullable=True)
    milestone_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("project_milestones.id", ondelete="SET NULL"), index=True, nullable=True
    )
    assignee_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    parent_task_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("project_tasks.id", ondelete="CASCADE"), index=True, nullable=True
    )
    estimate_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    labels: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    blocked_by_ids: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    external_issue_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_repo_full_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_commit_sha: Mapped[str | None] = mapped_column(String(40), index=True, nullable=True)
    canvas_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    canvas_y: Mapped[float | None] = mapped_column(Float, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    project: Mapped[Project] = relationship(back_populates="tasks")
    milestone: Mapped["ProjectMilestone | None"] = relationship(back_populates="tasks")
    assignee: Mapped["User | None"] = relationship(foreign_keys=[assignee_id])  # type: ignore[name-defined]
    parent_task: Mapped["ProjectTask | None"] = relationship(
        remote_side="ProjectTask.id", back_populates="subtasks"
    )
    subtasks: Mapped[list["ProjectTask"]] = relationship(
        back_populates="parent_task", cascade="all, delete-orphan"
    )
    comments: Mapped[list["TaskComment"]] = relationship(
        back_populates="task", cascade="all, delete-orphan"
    )
    activities: Mapped[list["TaskActivity"]] = relationship(
        back_populates="task", cascade="all, delete-orphan"
    )
    commit_links: Mapped[list["TaskCommitLink"]] = relationship(
        back_populates="task", cascade="all, delete-orphan"
    )


class TaskComment(Base):
    """Threaded comment or status note attached to a project task."""

    __tablename__ = "task_comments"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("project_tasks.id", ondelete="CASCADE"), index=True, nullable=False
    )
    author_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    task: Mapped[ProjectTask] = relationship(back_populates="comments")
    author: Mapped["User"] = relationship()  # type: ignore[name-defined]


class TaskActivity(Base):
    """Append-only audit trail for task mutations and workflow events."""

    __tablename__ = "task_activities"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("project_tasks.id", ondelete="CASCADE"), index=True, nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    details: Mapped[dict[str, object]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    task: Mapped[ProjectTask] = relationship(back_populates="activities")
    actor: Mapped["User | None"] = relationship()  # type: ignore[name-defined]


class CommitEvent(Base):
    """Cached GitHub commit ingested from push webhooks or manual repo sync."""

    __tablename__ = "commit_events"
    __table_args__ = (UniqueConstraint("project_repo_id", "sha", name="uq_repo_commit_sha"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_repo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("project_repos.id", ondelete="CASCADE"), index=True, nullable=False
    )
    sha: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    author_name: Mapped[str] = mapped_column(String(120), nullable=False)
    branch: Mapped[str | None] = mapped_column(String(120), nullable=True)
    html_url: Mapped[str] = mapped_column(Text, nullable=False)
    files_changed: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    additions: Mapped[int | None] = mapped_column(Integer, default=None, nullable=True)
    deletions: Mapped[int | None] = mapped_column(Integer, default=None, nullable=True)
    is_merge: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    committed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    project_repo: Mapped[ProjectRepo] = relationship(back_populates="commits")
    task_links: Mapped[list["TaskCommitLink"]] = relationship(
        back_populates="commit_event", cascade="all, delete-orphan"
    )


class TaskCommitLink(Base):
    """Evidence link connecting a GitHub commit to a ProjectTask."""

    __tablename__ = "task_commit_links"
    __table_args__ = (UniqueConstraint("task_id", "commit_event_id", name="uq_task_commit"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("project_tasks.id", ondelete="CASCADE"), index=True, nullable=False
    )
    commit_event_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("commit_events.id", ondelete="CASCADE"), index=True, nullable=False
    )
    match_type: Mapped[str] = mapped_column(String(24), nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending_review", nullable=False)
    ai_reasoning: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    task: Mapped[ProjectTask] = relationship(back_populates="commit_links")
    commit_event: Mapped[CommitEvent] = relationship(back_populates="task_links")


class ProjectMilestone(Base):
    """Project milestone, typically reached when a branch or pull request is merged."""

    __tablename__ = "project_milestones"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    commit_event_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("commit_events.id", ondelete="SET NULL"),
        unique=True,
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(String(24), default="merge", nullable=False)
    source_repo_full_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_commit_sha: Mapped[str | None] = mapped_column(String(40), index=True, nullable=True)
    reached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    project: Mapped[Project] = relationship(back_populates="milestones")
    commit_event: Mapped[CommitEvent | None] = relationship()
    tasks: Mapped[list[ProjectTask]] = relationship(back_populates="milestone")


class SyncJob(Base):
    """Tracks asynchronous or inline repository sync executions."""

    __tablename__ = "sync_jobs"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    status: Mapped[str] = mapped_column(String(24), default="queued", nullable=False)
    mode: Mapped[str] = mapped_column(String(24), default="incremental", nullable=False)
    commits_ingested: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tasks_auto_completed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    suggestions_created: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tasks_imported: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    milestones_created: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class AIUsageDaily(Base):
    """Tracks per-user daily Gemini AI matching calls for quota enforcement."""

    __tablename__ = "ai_usage_daily"
    __table_args__ = (UniqueConstraint("user_id", "usage_date", name="uq_ai_usage_user_date"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    usage_date: Mapped[date] = mapped_column(Date, nullable=False)
    call_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class PullRequestEvent(Base):
    """GitHub pull request synced from webhooks or repository sync."""

    __tablename__ = "pull_request_events"
    __table_args__ = (UniqueConstraint("project_repo_id", "pr_number", name="uq_repo_pr_number"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_repo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("project_repos.id", ondelete="CASCADE"), index=True, nullable=False
    )
    pr_number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    state: Mapped[str] = mapped_column(String(24), default="open", nullable=False)
    author_login: Mapped[str] = mapped_column(String(120), nullable=False)
    html_url: Mapped[str] = mapped_column(Text, nullable=False)
    head_branch: Mapped[str | None] = mapped_column(String(120), nullable=True)
    base_branch: Mapped[str | None] = mapped_column(String(120), nullable=True)
    merged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    project_repo: Mapped[ProjectRepo] = relationship(back_populates="pull_requests")


class ProjectMember(Base):
    """Collaborator membership linking another Workspace user to a Project."""

    __tablename__ = "project_members"
    __table_args__ = (UniqueConstraint("project_id", "user_id", name="uq_project_member"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    role: Mapped[str] = mapped_column(String(16), default="editor", nullable=False)
    invited_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    project: Mapped[Project] = relationship(back_populates="members")
    user: Mapped["User"] = relationship(foreign_keys=[user_id])  # type: ignore[name-defined]
