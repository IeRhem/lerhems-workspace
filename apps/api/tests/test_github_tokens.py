from datetime import UTC, datetime, timedelta

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decrypt_secret, encrypt_secret
from app.models.user import GitHubInstallation
from app.services.github_client import pack_github_tokens, unpack_github_tokens
from tests.conftest import create_user_with_headers


def test_pack_and_unpack_github_tokens() -> None:
    packed = pack_github_tokens("ghu_access_123", "ghr_refresh_456")
    access, refresh = unpack_github_tokens(packed)
    assert access == "ghu_access_123"
    assert refresh == "ghr_refresh_456"

    legacy_access, legacy_refresh = unpack_github_tokens("gho_legacy_only")
    assert legacy_access == "gho_legacy_only"
    assert legacy_refresh is None


@pytest.mark.asyncio
async def test_available_repos_returns_401_on_expired_token_without_refresh(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user, headers = await create_user_with_headers(
        db_session, github_id=90001, username="expired-user"
    )
    installation = GitHubInstallation(
        user_id=user.id,
        account_login=user.username,
        encrypted_access_token=encrypt_secret("ghu_dead_token"),
    )
    db_session.add(installation)
    await db_session.commit()

    async def fake_list_user_repos(
        access_token: str,
        username: str | None = None,
        per_page: int = 100,
    ) -> list[dict]:
        request = httpx.Request("GET", "https://api.github.com/user/repos")
        response = httpx.Response(status_code=401, request=request)
        raise httpx.HTTPStatusError("401 Unauthorized", request=request, response=response)

    monkeypatch.setattr("app.api.v1.projects.list_user_repos", fake_list_user_repos)

    resp = await client.get("/api/v1/projects/github/available-repos", headers=headers)
    assert resp.status_code == 401
    assert "reconnect github" in resp.json()["detail"].lower()


@pytest.mark.asyncio
async def test_available_repos_refreshes_expired_token_and_persists(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user, headers = await create_user_with_headers(
        db_session, github_id=90002, username="refresh-user"
    )
    installation = GitHubInstallation(
        user_id=user.id,
        account_login=user.username,
        encrypted_access_token=encrypt_secret(
            pack_github_tokens("ghu_old_token", "ghr_valid_refresh")
        ),
        token_expires_at=datetime.now(UTC) - timedelta(minutes=10),
    )
    db_session.add(installation)
    await db_session.commit()

    seen_tokens: list[tuple[str, str | None]] = []

    async def fake_refresh(refresh_token: str) -> dict[str, object]:
        assert refresh_token == "ghr_valid_refresh"
        return {
            "access_token": "ghu_fresh_token",
            "refresh_token": "ghr_rotated_refresh",
            "expires_in": 28800,
        }

    async def fake_list_user_repos(
        access_token: str,
        username: str | None = None,
        per_page: int = 100,
    ) -> list[dict]:
        seen_tokens.append((access_token, username))
        return [
            {
                "id": 101,
                "full_name": "refresh-user/workspace",
                "default_branch": "main",
                "private": False,
                "html_url": "https://github.com/refresh-user/workspace",
            }
        ]

    monkeypatch.setattr("app.api.v1.projects.refresh_github_access_token", fake_refresh)
    monkeypatch.setattr("app.api.v1.projects.list_user_repos", fake_list_user_repos)

    resp = await client.get("/api/v1/projects/github/available-repos", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 1
    assert data[0]["full_name"] == "refresh-user/workspace"
    assert seen_tokens == [("ghu_fresh_token", "refresh-user")]

    refreshed_row = (
        await db_session.execute(
            select(GitHubInstallation).where(GitHubInstallation.user_id == user.id)
        )
    ).scalar_one()
    stored_access, stored_refresh = unpack_github_tokens(
        decrypt_secret(refreshed_row.encrypted_access_token)
    )
    assert stored_access == "ghu_fresh_token"
    assert stored_refresh == "ghr_rotated_refresh"
    assert refreshed_row.token_expires_at is not None


@pytest.mark.asyncio
async def test_list_user_repos_merges_sources_and_deduplicates(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.services.github_client import list_user_repos

    class FakeAsyncClient:
        def __init__(self, *args: object, **kwargs: object) -> None:
            pass

        async def __aenter__(self) -> "FakeAsyncClient":
            return self

        async def __aexit__(self, *args: object) -> None:
            return None

        async def get(
            self,
            url: str,
            headers: dict[str, str] | None = None,
            params: dict[str, object] | None = None,
        ) -> httpx.Response:
            req = httpx.Request("GET", url)
            if url.endswith("/user/repos"):
                return httpx.Response(
                    200,
                    request=req,
                    json=[
                        {
                            "id": 1,
                            "full_name": "me/app",
                            "updated_at": "2026-12-08T10:00:00Z",
                            "private": False,
                        }
                    ],
                )
            if url.endswith("/users/me/repos"):
                return httpx.Response(
                    200,
                    request=req,
                    json=[
                        {
                            "id": 1,
                            "full_name": "me/app",
                            "updated_at": "2026-12-08T10:00:00Z",
                            "private": False,
                        },
                        {
                            "id": 2,
                            "full_name": "me/public-lib",
                            "updated_at": "2026-12-09T10:00:00Z",
                            "private": False,
                        },
                    ],
                )
            if url.endswith("/user/installations"):
                return httpx.Response(200, request=req, json={"installations": [{"id": 77}]})
            if url.endswith("/user/installations/77/repositories"):
                return httpx.Response(
                    200,
                    request=req,
                    json={
                        "repositories": [
                            {
                                "id": 3,
                                "full_name": "me/private-secret",
                                "updated_at": "2026-12-10T10:00:00Z",
                                "private": True,
                            }
                        ]
                    },
                )
            return httpx.Response(404, request=req, json={})

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    repos = await list_user_repos("ghu_test", username="me", per_page=100)
    assert [repo["full_name"] for repo in repos] == [
        "me/private-secret",
        "me/public-lib",
        "me/app",
    ]

