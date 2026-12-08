import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    github_id: int
    username: str
    email: str | None = None
    avatar_url: str | None = None
    theme: str
    ai_auto_approve_threshold: float | None = None
    created_at: datetime


class AuthStatusResponse(BaseModel):
    authenticated: bool
    user: UserRead | None = None
    github_connected: bool = False


class HealthResponse(BaseModel):
    status: str
    service: str
