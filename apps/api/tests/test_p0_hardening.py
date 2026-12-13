import hashlib
import hmac
import json

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.models.project import Project, ProjectRepo
from app.models.user import User
from tests.conftest import create_user_with_headers


def _sign_payload(body: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()


async def test_public_goal_roadmap_hides_private_children(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=71001, username="privowner")
    root_resp = await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "horizon": "yearly",
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
            "title": "2026 Public Pillar",
            "metric_type": "rollup",
            "is_public": True,
        },
    )
    assert root_resp.status_code == 201
    root = root_resp.json()

    await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "parent_id": root["id"],
            "horizon": "monthly",
            "period_start": "2026-01-01",
            "period_end": "2026-01-31",
            "title": "Visible child",
            "metric_type": "boolean",
            "status": "done",
            "is_public": True,
        },
    )
    await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "parent_id": root["id"],
            "horizon": "monthly",
            "period_start": "2026-02-01",
            "period_end": "2026-02-28",
            "title": "Secret private child",
            "metric_type": "boolean",
            "status": "todo",
            "is_public": False,
        },
    )

    pub_resp = await client.get(f"/api/v1/public/goals/{root['public_slug']}")
    assert pub_resp.status_code == 200
    children = pub_resp.json()["goal"]["children"]
    assert len(children) == 1
    assert children[0]["title"] == "Visible child"


async def test_health_returns_503_when_db_unavailable() -> None:
    class BrokenDB:
        async def execute(self, *args: object, **kwargs: object) -> None:
            raise RuntimeError("db down")

    async def _broken_db():
        yield BrokenDB()

    app.dependency_overrides[get_db] = _broken_db
    try:
        from httpx import ASGITransport

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.get("/api/v1/health")
            assert resp.status_code == 503
            assert resp.json() == {
                "status": "degraded",
                "service": "workspace-api",
                "database": "error",
            }
    finally:
        app.dependency_overrides.clear()


async def test_oauth_callback_redirects_cleanly_on_access_denied(client: AsyncClient) -> None:
    resp = await client.get(
        "/api/v1/auth/github/callback?error=access_denied",
        follow_redirects=False,
    )
    assert resp.status_code == 302
    assert "auth_error=access_denied" in resp.headers["location"]


async def test_rate_limit_enforced_on_public_endpoint(client: AsyncClient) -> None:
    for _ in range(60):
        resp = await client.get("/api/v1/public/projects/does-not-exist")
        assert resp.status_code == 404

    limited = await client.get("/api/v1/public/projects/does-not-exist")
    assert limited.status_code == 429
    assert "retry-after" in limited.headers


async def test_per_repo_webhook_secret_validates_push(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "github_webhook_secret", "")
    monkeypatch.setattr(settings, "gemini_api_key", "")

    user, headers = await create_user_with_headers(
        db_session, github_id=71002, username="hookmaker"
    )
    proj_resp = await client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "HookApp", "key_prefix": "HK"},
    )
    project_id = proj_resp.json()["id"]

    repo_resp = await client.post(
        f"/api/v1/projects/{project_id}/repos",
        headers=headers,
        json={"github_repo_id": 88441, "full_name": "hookmaker/app", "default_branch": "main"},
    )
    repo_id = repo_resp.json()["id"]

    webhook_resp = await client.post(
        f"/api/v1/projects/{project_id}/repos/{repo_id}/webhook",
        headers=headers,
    )
    assert webhook_resp.status_code == 200
    secret = webhook_resp.json()["secret"]
    assert secret

    task_resp = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=headers,
        json={"title": "Wire webhook verification"},
    )
    task_key = task_resp.json()["task_key"]

    payload = {
        "ref": "refs/heads/main",
        "repository": {"id": 88441, "full_name": "hookmaker/app"},
        "commits": [
            {
                "id": "abcdef0123456789",
                "message": f"feat: wire per-repo webhook closes {task_key}",
                "url": "https://github.com/hookmaker/app/commit/abcdef01",
                "timestamp": "2026-12-11T12:00:00Z",
                "author": {"name": "hookmaker"},
                "added": [],
                "modified": [],
                "removed": [],
            }
        ],
    }
    body = json.dumps(payload).encode("utf-8")
    sig = _sign_payload(body, secret)

    resp = await client.post(
        "/api/v1/webhooks/github",
        content=body,
        headers={"X-Hub-Signature-256": sig, "X-GitHub-Event": "push"},
    )
    assert resp.status_code == 200
    assert resp.json()["commits_ingested"] == 1
    assert resp.json()["tasks_auto_completed"] == 1


async def test_background_sync_creates_sync_job_and_returns_202(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user, headers = await create_user_with_headers(db_session, github_id=71003, username="syncuser")
    proj = Project(user_id=user.id, name="AsyncSync", key_prefix="SYN")
    db_session.add(proj)
    await db_session.flush()
    repo = ProjectRepo(project_id=proj.id, github_repo_id=55661, full_name="syncuser/repo")
    db_session.add(repo)
    await db_session.commit()

    scheduled: list[str] = []

    async def fake_bg_runner(job_id) -> None:
        scheduled.append(str(job_id))

    monkeypatch.setattr("app.api.v1.projects.run_sync_job_in_background", fake_bg_runner)

    resp = await client.post(
        f"/api/v1/projects/{proj.id}/sync?background=true",
        headers=headers,
    )
    assert resp.status_code == 202
    data = resp.json()
    assert data["status"] == "queued"
    job_id = data["job_id"]
    assert job_id in scheduled

    job_resp = await client.get(f"/api/v1/projects/{proj.id}/sync-jobs/{job_id}", headers=headers)
    assert job_resp.status_code == 200
    assert job_resp.json()["id"] == job_id


async def test_auth_logout_all_export_and_delete_account(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    user, headers = await create_user_with_headers(db_session, github_id=71004, username="acctuser")
    await client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Exportable", "key_prefix": "EXP"},
    )

    export_resp = await client.get("/api/v1/auth/export", headers=headers)
    assert export_resp.status_code == 200
    assert export_resp.json()["user"]["username"] == "acctuser"
    assert len(export_resp.json()["projects"]) == 1

    logout_all_resp = await client.post("/api/v1/auth/logout-all", headers=headers)
    assert logout_all_resp.status_code == 200
    assert logout_all_resp.json()["revoked_sessions"] >= 1

    # Token is now invalid
    me_after = await client.get("/api/v1/auth/me", headers=headers)
    assert me_after.json()["authenticated"] is False

    # Re-issue user session and delete account
    user2, headers2 = await create_user_with_headers(
        db_session, github_id=71005, username="deluser"
    )
    del_resp = await client.delete("/api/v1/auth/me", headers=headers2)
    assert del_resp.status_code == 200
    assert (await db_session.get(User, user2.id)) is None


async def test_csrf_origin_validation_for_cookie_mutations(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=71006, username="csrfuser")
    raw_token = headers["Authorization"].removeprefix("Bearer ")

    # Cross-origin cookie mutation is blocked with 403
    blocked = await client.post(
        "/api/v1/projects",
        json={"name": "Evil", "key_prefix": "EVL"},
        cookies={settings.session_cookie_name: raw_token},
        headers={"Origin": "https://evil.example.com"},
    )
    assert blocked.status_code == 403

    # Matching frontend origin is allowed
    allowed = await client.post(
        "/api/v1/projects",
        json={"name": "Good", "key_prefix": "GOD"},
        cookies={settings.session_cookie_name: raw_token},
        headers={"Origin": settings.frontend_url},
    )
    assert allowed.status_code == 201
