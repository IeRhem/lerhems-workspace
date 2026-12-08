from app.core.database import normalize_async_database_url


def test_neon_url_normalization_strips_sslmode_and_channel_binding() -> None:
    raw = (
        "postgresql://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/neondb"
        "?sslmode=require&channel_binding=require"
    )
    normalized, connect_args = normalize_async_database_url(raw)
    assert normalized == (
        "postgresql+asyncpg://user:pass@ep-cool-pooler.us-east-2.aws.neon.tech/neondb"
    )
    assert connect_args == {"ssl": True}


def test_postgres_scheme_upgrade_preserves_other_query_params() -> None:
    raw = "postgres://user:pass@localhost:5432/workspace?application_name=api&sslmode=verify-full"
    normalized, connect_args = normalize_async_database_url(raw)
    assert normalized == "postgresql+asyncpg://user:pass@localhost:5432/workspace?application_name=api"
    assert connect_args == {"ssl": True}


def test_sqlite_url_remains_unchanged() -> None:
    normalized, connect_args = normalize_async_database_url("sqlite+aiosqlite:///./dev.db")
    assert normalized == "sqlite+aiosqlite:///./dev.db"
    assert connect_args == {"check_same_thread": False}
