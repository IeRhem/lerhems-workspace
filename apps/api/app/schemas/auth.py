import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    github_id: int
    username: str
    email: str | None = None
    avatar_url: str | None = None
    theme: str
    ai_auto_approve_threshold: float | None = None
    overdue_reminders_enabled: bool = True
    weekly_digest_enabled: bool = True
    onboarding_completed: bool = False
    created_at: datetime


class UserPreferencesUpdate(BaseModel):
    theme: Literal["dark", "light", "system"] | None = None
    ai_auto_approve_threshold: float | None = Field(default=None, ge=0.5, le=1.0)
    clear_auto_approve: bool = False
    overdue_reminders_enabled: bool | None = None
    weekly_digest_enabled: bool | None = None
    onboarding_completed: bool | None = None


class IntegrationStatusResponse(BaseModel):
    github_oauth_configured: bool
    gemini_configured: bool
    webhook_secret_configured: bool
    webhook_url: str
    gemini_model: str
    github_app_install_url: str | None = None
    qstash_configured: bool = False
    rate_limit_backend: str = "memory"


class AuthStatusResponse(BaseModel):
    authenticated: bool
    user: UserRead | None = None
    github_connected: bool = False


class HealthResponse(BaseModel):
    status: str
    service: str
    database: str = "ok"
