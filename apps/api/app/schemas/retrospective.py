import uuid
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


class WeeklyRetrospectiveRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    week_start: date
    week_end: date
    summary_markdown: str
    highlights_json: list[str]
    metrics_json: dict[str, Any]
    generated_by: str
    created_at: datetime
