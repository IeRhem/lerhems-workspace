import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import GoalHorizon, GoalMetricType, GoalStatus, PriorityLevel


class GoalCreate(BaseModel):
    parent_id: uuid.UUID | None = None
    horizon: GoalHorizon
    period_start: date
    period_end: date
    title: str = Field(min_length=1, max_length=240)
    description: str | None = None
    metric_type: GoalMetricType = "boolean"
    target_value: float | None = Field(default=None, gt=0)
    current_value: float = Field(default=0.0, ge=0)
    status: GoalStatus = "todo"
    priority: PriorityLevel = "medium"
    is_public: bool = False
    sort_order: int = 0


class GoalUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    description: str | None = None
    horizon: GoalHorizon | None = None
    parent_id: uuid.UUID | None = None
    period_start: date | None = None
    period_end: date | None = None
    metric_type: GoalMetricType | None = None
    status: GoalStatus | None = None
    priority: PriorityLevel | None = None
    current_value: float | None = Field(default=None, ge=0)
    target_value: float | None = Field(default=None, gt=0)
    is_public: bool | None = None
    canvas_x: float | None = None
    canvas_y: float | None = None
    sort_order: int | None = None


class GoalRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    parent_id: uuid.UUID | None = None
    horizon: GoalHorizon
    period_start: date
    period_end: date
    title: str
    description: str | None = None
    metric_type: GoalMetricType
    target_value: float | None = None
    current_value: float
    status: GoalStatus
    priority: PriorityLevel
    is_public: bool
    public_slug: str | None = None
    canvas_x: float | None = None
    canvas_y: float | None = None
    sort_order: int
    created_at: datetime


class GoalTreeNode(GoalRead):
    progress_percent: float = 0.0
    children: list["GoalTreeNode"] = []


GoalTreeNode.model_rebuild()


class DailyRolloverRequest(BaseModel):
    from_date: date
    to_date: date


class DailyRolloverResponse(BaseModel):
    rolled_over_count: int
    created_goal_ids: list[uuid.UUID]
