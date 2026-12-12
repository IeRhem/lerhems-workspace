from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.rate_limit import reset_rate_limiter
from app.core.security import generate_session_token, hash_token
from app.main import app
from app.models.user import Session, User


@pytest.fixture(autouse=True)
def _reset_rate_limiter_between_tests() -> None:
    reset_rate_limiter()


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        yield session

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.clear()


async def create_user_with_headers(
    db_session: AsyncSession,
    *,
    github_id: int,
    username: str,
) -> tuple[User, dict[str, str]]:
    user = User(github_id=github_id, username=username, email=f"{username}@example.com")
    db_session.add(user)
    await db_session.flush()

    raw_token = generate_session_token()
    session_row = Session(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        expires_at=datetime.now(UTC) + timedelta(days=7),
    )
    db_session.add(session_row)
    await db_session.commit()
    return user, {"Authorization": f"Bearer {raw_token}"}
