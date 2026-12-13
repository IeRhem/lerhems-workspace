from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from tests.conftest import create_user_with_headers


async def test_public_project_roadmap_privacy_and_sanitization(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=6001, username="publicmaker")

    priv_resp = await client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Secret", "key_prefix": "SEC", "is_public": False},
    )
    assert priv_resp.status_code == 201
    assert priv_resp.json()["public_slug"] is None

    pub_resp = await client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "OpenRoadmap", "key_prefix": "OPEN", "is_public": True},
    )
    assert pub_resp.status_code == 201
    pub_data = pub_resp.json()
    slug = pub_data["public_slug"]
    assert slug

    await client.post(
        f"/api/v1/projects/{pub_data['id']}/tasks",
        headers=headers,
        json={"title": "Launch beta", "status": "done"},
    )
    await client.post(
        f"/api/v1/projects/{pub_data['id']}/tasks",
        headers=headers,
        json={"title": "Write docs", "status": "todo"},
    )

    # Unauthenticated fetch succeeds for public project
    roadmap_resp = await client.get(f"/api/v1/public/projects/{slug}")
    assert roadmap_resp.status_code == 200
    body = roadmap_resp.json()
    assert body["owner_username"] == "publicmaker"
    assert body["total_tasks"] == 2
    assert body["completed_tasks"] == 1
    assert body["progress_percent"] == 50.0
    assert "email" not in body
    assert "user_id" not in body

    # Missing or private slug returns 404
    missing_resp = await client.get("/api/v1/public/projects/does-not-exist")
    assert missing_resp.status_code == 404


async def test_public_goal_roadmap_rollup(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=6002, username="goalmaker")

    root_resp = await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "horizon": "yearly",
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
            "title": "2026 Build in Public",
            "metric_type": "rollup",
            "is_public": True,
        },
    )
    assert root_resp.status_code == 201
    root = root_resp.json()
    slug = root["public_slug"]
    assert slug

    await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "parent_id": root["id"],
            "horizon": "monthly",
            "period_start": "2026-12-01",
            "period_end": "2026-12-31",
            "title": "Ship MVP",
            "metric_type": "boolean",
            "status": "done",
            "is_public": True,
        },
    )

    pub_goal = await client.get(f"/api/v1/public/goals/{slug}")
    assert pub_goal.status_code == 200
    payload = pub_goal.json()
    assert payload["owner_username"] == "goalmaker"
    assert payload["goal"]["progress_percent"] == 100.0
    assert len(payload["goal"]["children"]) == 1


async def test_user_preferences_and_integrations_status(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=6003, username="prefsuser")

    patch_resp = await client.patch(
        "/api/v1/auth/me",
        headers=headers,
        json={"theme": "light", "ai_auto_approve_threshold": 0.9},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["theme"] == "light"
    assert patch_resp.json()["ai_auto_approve_threshold"] == 0.9

    clear_resp = await client.patch(
        "/api/v1/auth/me",
        headers=headers,
        json={"clear_auto_approve": True},
    )
    assert clear_resp.status_code == 200
    assert clear_resp.json()["ai_auto_approve_threshold"] is None

    monkeypatch.setattr(settings, "gemini_api_key", "fake-gemini-key")
    monkeypatch.setattr(settings, "github_webhook_secret", "fake-webhook-secret")
    int_resp = await client.get("/api/v1/auth/integrations", headers=headers)
    assert int_resp.status_code == 200
    data = int_resp.json()
    assert data["gemini_configured"] is True
    assert data["webhook_secret_configured"] is True
    assert "fake-gemini-key" not in str(data)
    assert "fake-webhook-secret" not in str(data)
