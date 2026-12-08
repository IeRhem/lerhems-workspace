from collections.abc import AsyncGenerator
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.core.config import settings


def normalize_async_database_url(url: str) -> tuple[str, dict[str, Any]]:
    """Normalize Postgres/Neon URLs for SQLAlchemy + asyncpg and extract connect_args.

    Neon connection strings typically include `sslmode=require` and `channel_binding=require`,
    which asyncpg rejects as unknown keyword arguments when passed via URL query parameters.
    """
    cleaned = url.strip()
    if cleaned.startswith("sqlite"):
        return cleaned, {"check_same_thread": False}

    for prefix in (
        "postgres://",
        "postgresql://",
        "postgresql+psycopg://",
        "postgresql+psycopg2://",
    ):
        if cleaned.startswith(prefix):
            cleaned = "postgresql+asyncpg://" + cleaned[len(prefix) :]
            break

    parts = urlsplit(cleaned)
    query_pairs = parse_qsl(parts.query, keep_blank_values=True)

    connect_args: dict[str, Any] = {}
    filtered_pairs: list[tuple[str, str]] = []

    for key, value in query_pairs:
        lower_key = key.lower()
        if lower_key == "sslmode":
            if value.lower() in {"require", "verify-ca", "verify-full"}:
                connect_args["ssl"] = True
            continue
        if lower_key == "channel_binding":
            continue
        if lower_key == "ssl":
            if value.lower() in {"true", "1", "require"}:
                connect_args["ssl"] = True
            continue
        filtered_pairs.append((key, value))

    normalized_url = urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(filtered_pairs), parts.fragment)
    )
    return normalized_url, connect_args


class Base(DeclarativeBase):
    """Declarative base for all SQLAlchemy models."""


db_url, db_connect_args = normalize_async_database_url(settings.database_url)
is_sqlite = db_url.startswith("sqlite")

engine_kwargs: dict[str, Any] = {
    "connect_args": db_connect_args,
    "echo": False,
}
if settings.vercel and not is_sqlite:
    engine_kwargs["poolclass"] = NullPool
elif not is_sqlite:
    engine_kwargs["pool_pre_ping"] = True

engine = create_async_engine(db_url, **engine_kwargs)
AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session for a single request."""
    async with AsyncSessionLocal() as session:
        yield session
