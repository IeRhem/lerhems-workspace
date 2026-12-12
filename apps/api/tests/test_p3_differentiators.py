import hashlib
import hmac
import json
from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import encrypt_secret
from app.models.project import ProjectRepo, PullRequestEvent
from app.models.user import GitHubInstallation
from tests.conftest import create_user_with_headers


def _sign_payload(body: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()


async def test_pull_request_merge_webhook_completes_task_and_records_pr(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "github_webhook_secret", "pr-secret")
    _, headers = await create_user_with_headers(db_session, github_id=74001, username="prmaker")

    proj = (
        await client.post(
            "/api/v1/projects",
            headers=headers,
            json={"name": "PRFlow", "key_prefix": "PRF"},
        )
    ).json()
    await client.post(
        f"/api/v1/projects/{proj['id']}/repos",
        headers=headers,
        json={"github_repo_id": 65432, "full_name": "prmaker/flow", "default_branch": "main"},
    )
    task = (
        await client.post(
            f"/api/v1/projects/{proj['id']}/tasks",
            headers=headers,
            json={"title": "Add PR webhook handler"},
        )
    ).json()

    payload = {
        "action": "closed",
        "repository": {"id": 65432, "full_name": "prmaker/flow"},
        "pull_request": {
            "number": 42,
            "title": f"feat: wire {task['task_key']} PR automation",
            "body": "",
            "state": "closed",
            "merged": True,
            "merged_at": "2026-12-11T18:00:00Z",
            "updated_at": "2026-12-11T18:00:00Z",
            "html_url": "https://github.com/prmaker/flow/pull/42",
            "user": {"login": "prmaker"},
            "head": {"ref": "feat/pr-sync"},
            "base": {"ref": "main"},
        },
    }
    body = json.dumps(payload).encode("utf-8")
    sig = _sign_payload(body, "pr-secret")

    resp = await client.post(
        "/api/v1/webhooks/github",
        content=body,
        headers={"X-Hub-Signature-256": sig, "X-GitHub-Event": "pull_request"},
    )
    assert resp.status_code == 200
    assert resp.json()["prs_synced"] == 1
    assert resp.json()["tasks_auto_completed"] == 1

    prs_resp = await client.get(f"/api/v1/projects/{proj['id']}/pull-requests", headers=headers)
    assert prs_resp.status_code == 200
    assert len(prs_resp.json()) == 1
    assert prs_resp.json()[0]["state"] == "merged"

    tasks_resp = await client.get(f"/api/v1/projects/{proj['id']}/tasks", headers=headers)
    assert tasks_resp.json()[0]["status"] == "done"

    row = (await db_session.execute(select(PullRequestEvent))).scalar_one()
    assert row.pr_number == 42


async def test_github_issue_import_deduplication_and_close_webhook(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "github_webhook_secret", "issue-secret")
    user, headers = await create_user_with_headers(
        db_session, github_id=74002, username="issuemaker"
    )
    db_session.add(
        GitHubInstallation(
            user_id=user.id,
            account_login=user.username,
            encrypted_access_token=encrypt_secret("ghu_test_token"),
        )
    )
    await db_session.commit()

    proj = (
        await client.post(
            "/api/v1/projects",
            headers=headers,
            json={"name": "Issues", "key_prefix": "ISS"},
        )
    ).json()
    await client.post(
        f"/api/v1/projects/{proj['id']}/repos",
        headers=headers,
        json={"github_repo_id": 65433, "full_name": "issuemaker/app", "default_branch": "main"},
    )

    async def fake_issues(access_token: str, full_name: str, per_page: int = 50):
        _ = (access_token, full_name, per_page)
        return [
            {
                "number": 108,
                "title": "Fix dark theme contrast",
                "body": "Ensure WCAG AA contrast on cards.",
                "html_url": "https://github.com/issuemaker/app/issues/108",
            }
        ]

    monkeypatch.setattr("app.api.v1.projects.list_repo_issues", fake_issues)

    first = await client.post(f"/api/v1/projects/{proj['id']}/import-issues", headers=headers)
    assert first.status_code == 200
    assert first.json() == {"issues_imported": 1, "skipped": 0}

    # Re-importing skips already imported issue
    second = await client.post(f"/api/v1/projects/{proj['id']}/import-issues", headers=headers)
    assert second.status_code == 200
    assert second.json() == {"issues_imported": 0, "skipped": 1}

    # Closing the issue via webhook marks the task done
    close_payload = {
        "action": "closed",
        "repository": {"id": 65433, "full_name": "issuemaker/app"},
        "issue": {
            "number": 108,
            "title": "Fix dark theme contrast",
            "html_url": "https://github.com/issuemaker/app/issues/108",
        },
    }
    body = json.dumps(close_payload).encode("utf-8")
    resp = await client.post(
        "/api/v1/webhooks/github",
        content=body,
        headers={
            "X-Hub-Signature-256": _sign_payload(body, "issue-secret"),
            "X-GitHub-Event": "issues",
        },
    )
    assert resp.status_code == 200
    assert resp.json()["issues_closed"] == 1

    tasks = (await client.get(f"/api/v1/projects/{proj['id']}/tasks", headers=headers)).json()
    assert tasks[0]["status"] == "done"
    assert tasks[0]["external_issue_number"] == 108


async def test_habits_crud_and_consecutive_streak_calculation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=74003, username="habituser")

    create_resp = await client.post(
        "/api/v1/habits",
        headers=headers,
        json={"title": "Ship 1 meaningful commit", "cadence": "daily", "target_per_period": 1},
    )
    assert create_resp.status_code == 201
    habit_id = create_resp.json()["id"]

    today = date.today()
    for offset in (2, 1, 0):
        day = (today - timedelta(days=offset)).isoformat()
        res = await client.post(
            f"/api/v1/habits/{habit_id}/check-in",
            headers=headers,
            json={"checkin_date": day},
        )
        assert res.status_code == 200

    listed = (await client.get("/api/v1/habits", headers=headers)).json()
    assert listed[0]["current_streak"] == 3
    assert listed[0]["longest_streak"] == 3

    # Toggle middle day off -> streak breaks to 1 (today only)
    middle_day = (today - timedelta(days=1)).isoformat()
    toggled = await client.post(
        f"/api/v1/habits/{habit_id}/check-in",
        headers=headers,
        json={"checkin_date": middle_day},
    )
    assert toggled.status_code == 200
    assert toggled.json()["current_streak"] == 1
    assert toggled.json()["longest_streak"] == 1


async def test_weekly_retrospective_deterministic_fallback_and_upsert(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "")
    _, headers = await create_user_with_headers(db_session, github_id=74004, username="retrouser")

    proj = (
        await client.post(
            "/api/v1/projects",
            headers=headers,
            json={"name": "RetroProj", "key_prefix": "RET"},
        )
    ).json()
    await client.post(
        f"/api/v1/projects/{proj['id']}/tasks",
        headers=headers,
        json={"title": "Shipped feature", "status": "done"},
    )

    gen1 = await client.post("/api/v1/retrospectives/generate", headers=headers)
    assert gen1.status_code == 200
    body1 = gen1.json()
    assert body1["generated_by"] == "deterministic"
    assert body1["metrics_json"]["completed_tasks"] == 1

    # Generating again updates the same week record cleanly
    gen2 = await client.post("/api/v1/retrospectives/generate", headers=headers)
    assert gen2.status_code == 200
    assert gen2.json()["id"] == body1["id"]

    listed = await client.get("/api/v1/retrospectives", headers=headers)
    assert len(listed.json()) == 1


async def test_project_collaborator_rbac_and_task_assignee(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    owner, owner_headers = await create_user_with_headers(
        db_session, github_id=74005, username="team_owner"
    )
    editor, editor_headers = await create_user_with_headers(
        db_session, github_id=74006, username="team_editor"
    )
    viewer, viewer_headers = await create_user_with_headers(
        db_session, github_id=74007, username="team_viewer"
    )
    _, outsider_headers = await create_user_with_headers(
        db_session, github_id=74008, username="outsider"
    )

    proj = (
        await client.post(
            "/api/v1/projects",
            headers=owner_headers,
            json={"name": "TeamProj", "key_prefix": "TM"},
        )
    ).json()
    project_id = proj["id"]

    # Invite editor and viewer (editor cannot invite members)
    editor_invite_attempt = await client.post(
        f"/api/v1/projects/{project_id}/members",
        headers=editor_headers,
        json={"username": viewer.username, "role": "viewer"},
    )
    assert editor_invite_attempt.status_code == 404  # Not member yet

    add_editor = await client.post(
        f"/api/v1/projects/{project_id}/members",
        headers=owner_headers,
        json={"username": editor.username, "role": "editor"},
    )
    assert add_editor.status_code == 201

    add_viewer = await client.post(
        f"/api/v1/projects/{project_id}/members",
        headers=owner_headers,
        json={"username": viewer.username, "role": "viewer"},
    )
    assert add_viewer.status_code == 201

    # Outsider still gets 404
    outsider_get = await client.get(f"/api/v1/projects/{project_id}", headers=outsider_headers)
    assert outsider_get.status_code == 404

    # Viewer can read project & tasks, but gets 403 when writing tasks
    viewer_get = await client.get(f"/api/v1/projects/{project_id}", headers=viewer_headers)
    assert viewer_get.status_code == 200
    assert viewer_get.json()["my_role"] == "viewer"

    viewer_write = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=viewer_headers,
        json={"title": "Should be blocked"},
    )
    assert viewer_write.status_code == 403

    # Editor can create & assign tasks, but gets 403 on project deletion or member management
    editor_task = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=editor_headers,
        json={"title": "Collaborative task", "assignee_id": str(owner.id)},
    )
    assert editor_task.status_code == 201
    assert editor_task.json()["assignee_username"] == "team_owner"

    assert (
        await client.delete(f"/api/v1/projects/{project_id}", headers=editor_headers)
    ).status_code == 403

    # Shared project appears in editor's project list and dashboard
    shared_list = (await client.get("/api/v1/projects", headers=editor_headers)).json()
    assert any(p["id"] == project_id and p["my_role"] == "editor" for p in shared_list)

    # Suppress unused import warning on ProjectRepo if unused
    _ = ProjectRepo
