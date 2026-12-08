import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from app.schemas.common import (
    CompletionSource,
    GoalHorizon,
    GoalMetricType,
    GoalStatus,
    PriorityLevel,
    ProjectStatus,
    TaskStatus,
)


class PublicTaskRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    task_key: str
    title: str
    status: TaskStatus
    priority: PriorityLevel
    completion_source: CompletionSource | None = None
    completed_at: datetime | None = None


class PublicProjectRoadmap(BaseModel):
    name: str
    key_prefix: str
    description: str | None = None
    accent_color: str
    status: ProjectStatus
    public_slug: str
    owner_username: str
    total_tasks: int
    completed_tasks: int
    progress_percent: float
    tasks: list[PublicTaskRead] = []


class PublicGoalNode(BaseModel):
    id: uuid.UUID
    horizon: GoalHorizon
    period_start: date
    period_end: date
    title: str
    metric_type: GoalMetricType
    target_value: float | None = None
    current_value: float
    status: GoalStatus
    progress_percent: float
    children: list["PublicGoalNode"] = []


PublicGoalNode.model_rebuild()


class PublicGoalRoadmap(BaseModel):
    public_slug: str
    owner_username: str
    goal: PublicGoalNode
