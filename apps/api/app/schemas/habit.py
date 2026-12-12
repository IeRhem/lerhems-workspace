import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class HabitCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    cadence: Literal["daily", "weekly"] = "daily"
    target_per_period: int = Field(default=1, ge=1, le=21)
    goal_id: uuid.UUID | None = None


class HabitUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    cadence: Literal["daily", "weekly"] | None = None
    target_per_period: int | None = Field(default=None, ge=1, le=21)
    goal_id: uuid.UUID | None = None
    is_active: bool | None = None


class HabitCheckinToggleRequest(BaseModel):
    checkin_date: date


class HabitRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    goal_id: uuid.UUID | None = None
    title: str
    cadence: Literal["daily", "weekly"]
    target_per_period: int
    current_streak: int
    longest_streak: int
    is_active: bool
    created_at: datetime
    recent_dates: list[date] = []
