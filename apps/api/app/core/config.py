from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = API_DIR.parents[1]


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env files."""

    model_config = SettingsConfigDict(
        env_file=(
            API_DIR / ".env",
            REPO_ROOT / ".env",
            REPO_ROOT / ".env.local",
            API_DIR / ".env.local",
        ),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Workspace API"
    environment: str = "development"
    vercel: bool = False

    # Database (defaults to local SQLite for zero-config startup; use Neon Postgres in staging/prod)
    database_url: str = "sqlite+aiosqlite:///./dev.db"

    # Security & Sessions
    secret_key: str = "dev-insecure-secret-key-change-in-production"
    encryption_key: str = ""
    session_cookie_name: str = "workspace_session"
    session_ttl_days: int = 30
    frontend_url: str = "http://localhost:3000"

    # GitHub OAuth & GitHub App
    github_client_id: str = ""
    github_client_secret: str = ""
    github_oauth_redirect_uri: str = "http://localhost:3000/api/v1/auth/github/callback"
    github_app_id: str = ""
    github_app_slug: str = ""
    github_app_private_key: str = ""
    github_webhook_secret: str = ""

    # Gemini AI (Tier 2 Commit Matching)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_daily_limit_per_user: int = 100

    # Upstash Redis, QStash & Observability (Optional in local dev)
    upstash_redis_rest_url: str = ""
    upstash_redis_rest_token: str = ""
    qstash_token: str = ""
    qstash_callback_base_url: str = ""
    qstash_current_signing_key: str = ""
    qstash_next_signing_key: str = ""
    sentry_dsn: str = ""

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()


settings = get_settings()
