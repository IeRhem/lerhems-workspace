import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.common import PriorityLevel
from app.schemas.project import ProjectRead
from app.schemas.task import PendingVerificationRead


class DashboardKPIs(BaseModel):
    active_projects: int
    tasks_completed_this_week: int
    commits_matched: int
    pending_verifications: int
    stalled_tasks: int = 0
    median_cycle_time_hours: float | None = None
    throughput_7d: int = 0


class UnifiedTodayTask(BaseModel):
    id: uuid.UUID
    source: Literal["project", "goal"]
    title: str
    subtitle: str
    status: str
    priority: PriorityLevel
    due_date: date | None = None
    scheduled_start: datetime | None = None
    scheduled_end: datetime | None = None
    task_key: str | None = None
    project_id: uuid.UUID | None = None
    goal_id: uuid.UUID | None = None


class DashboardResponse(BaseModel):
    kpis: DashboardKPIs
    projects: list[ProjectRead]
    today_tasks: list[UnifiedTodayTask]
    pending_verifications: list[PendingVerificationRead]
