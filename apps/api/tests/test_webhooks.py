import hashlib
import hmac
import json

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.project import Project, ProjectRepo, ProjectTask
from tests.conftest import create_user_with_headers


def _sign_payload(body: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()


async def test_webhook_rejects_invalid_signature(client: AsyncClient, monkeypatch) -> None:
    monkeypatch.setattr(settings, "github_webhook_secret", "super-secret-key")
    resp = await client.post(
        "/api/v1/webhooks/github",
        content=b"{}",
        headers={"X-Hub-Signature-256": "sha256=bad", "X-GitHub-Event": "push"},
    )
    assert resp.status_code == 401


async def test_webhook_push_auto_completes_matching_task(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "github_webhook_secret", "super-secret-key")
    monkeypatch.setattr(settings, "gemini_api_key", "")

    user, _ = await create_user_with_headers(db_session, github_id=777, username="builder")
    project = Project(user_id=user.id, name="Core", key_prefix="CORE")
    db_session.add(project)
    await db_session.flush()

    repo = ProjectRepo(project_id=project.id, github_repo_id=9991, full_name="builder/core")
    db_session.add(repo)
    await db_session.flush()

    task = ProjectTask(
        project_id=project.id,
        task_key="CORE-1",
        title="Build webhook endpoint",
        status="todo",
    )
    db_session.add(task)
    await db_session.commit()

    payload = {
        "ref": "refs/heads/main",
        "repository": {"id": 9991, "full_name": "builder/core"},
        "commits": [
            {
                "id": "deadbeef1234567890",
                "message": "feat: implement webhook receiver closes CORE-1",
                "url": "https://github.com/builder/core/commit/deadbeef",
                "timestamp": "2026-12-08T10:00:00Z",
                "author": {"name": "builder"},
                "added": ["apps/api/app/api/v1/webhooks.py"],
                "modified": [],
                "removed": [],
            }
        ],
    }
    body = json.dumps(payload).encode("utf-8")
    sig = _sign_payload(body, "super-secret-key")

    resp = await client.post(
        "/api/v1/webhooks/github",
        content=body,
        headers={"X-Hub-Signature-256": sig, "X-GitHub-Event": "push"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["commits_ingested"] == 1
    assert data["tasks_auto_completed"] == 1

    refreshed = (
        await db_session.execute(select(ProjectTask).where(ProjectTask.id == task.id))
    ).scalar_one()
    assert refreshed.status == "done"
    assert refreshed.completion_source == "commit_rule"


async def test_webhook_issues_close_and_reopen_clears_completion_source(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "github_webhook_secret", "super-secret-key")
    monkeypatch.setattr(settings, "gemini_api_key", "")

    user, _ = await create_user_with_headers(db_session, github_id=778, username="issuer")
    project = Project(user_id=user.id, name="Issues", key_prefix="ISS")
    db_session.add(project)
    await db_session.flush()

    repo = ProjectRepo(project_id=project.id, github_repo_id=9992, full_name="issuer/repo")
    db_session.add(repo)
    await db_session.flush()

    task = ProjectTask(
        project_id=project.id,
        task_key="ISS-1",
        title="Imported issue",
        status="todo",
        external_issue_number=42,
        source_repo_full_name="issuer/repo",
    )
    db_session.add(task)
    await db_session.commit()

    for action in ("closed", "reopened"):
        payload = {
            "action": action,
            "repository": {"id": 9992, "full_name": "issuer/repo"},
            "issue": {
                "number": 42,
                "title": "Imported issue",
                "body": "Details",
                "html_url": "https://github.com/issuer/repo/issues/42",
            },
        }
        body = json.dumps(payload).encode("utf-8")
        sig = _sign_payload(body, "super-secret-key")
        resp = await client.post(
            "/api/v1/webhooks/github",
            content=body,
            headers={"X-Hub-Signature-256": sig, "X-GitHub-Event": "issues"},
        )
        assert resp.status_code == 200

    await db_session.refresh(task)
    assert task.status == "todo"
    assert task.completed_at is None
    assert task.completion_source is None
