import uuid
from datetime import UTC, datetime

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.project import CommitEvent, ProjectRepo, ProjectTask, TaskCommitLink
from tests.conftest import create_user_with_headers


async def test_multi_tenant_isolation_and_task_keys(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers_a = await create_user_with_headers(db_session, github_id=1001, username="user_a")
    _, headers_b = await create_user_with_headers(db_session, github_id=1002, username="user_b")

    create_proj = await client.post(
        "/api/v1/projects",
        headers=headers_a,
        json={"name": "Alpha", "key_prefix": "alp"},
    )
    assert create_proj.status_code == 201
    project_id = create_proj.json()["id"]
    assert create_proj.json()["key_prefix"] == "ALP"

    # User B cannot access User A's project
    forbidden_get = await client.get(f"/api/v1/projects/{project_id}", headers=headers_b)
    assert forbidden_get.status_code == 404

    # Sequential task keys
    t1 = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=headers_a,
        json={"title": "First task"},
    )
    t2 = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=headers_a,
        json={"title": "Second task"},
    )
    assert t1.status_code == 201 and t1.json()["task_key"] == "ALP-1"
    assert t2.status_code == 201 and t2.json()["task_key"] == "ALP-2"


async def test_pending_verification_approve_and_dismiss(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=2001, username="reviewer")

    proj_resp = await client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "ReviewApp", "key_prefix": "REV"},
    )
    project_id = proj_resp.json()["id"]

    t1 = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=headers,
        json={"title": "Task to approve"},
    )
    t2 = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=headers,
        json={"title": "Task to dismiss"},
    )
    task1_id = t1.json()["id"]
    task2_id = t2.json()["id"]

    task1_uuid = uuid.UUID(task1_id)
    task2_uuid = uuid.UUID(task2_id)

    task1_obj = await db_session.get(ProjectTask, task1_uuid)
    task2_obj = await db_session.get(ProjectTask, task2_uuid)
    assert task1_obj is not None and task2_obj is not None

    repo = ProjectRepo(
        project_id=task1_obj.project_id,
        github_repo_id=888,
        full_name="reviewer/app",
    )
    db_session.add(repo)
    await db_session.flush()

    commit = CommitEvent(
        project_repo_id=repo.id,
        sha="123456abcdef",
        message="refactor auth",
        author_name="reviewer",
        branch="main",
        html_url="https://github.com/reviewer/app/commit/123456abcdef",
        files_changed=["auth.py"],
        committed_at=datetime.now(UTC),
    )
    db_session.add(commit)
    await db_session.flush()

    link1 = TaskCommitLink(
        task_id=task1_obj.id,
        commit_event_id=commit.id,
        match_type="ai_suggested",
        confidence=0.91,
        status="pending_review",
        ai_reasoning="Looks complete",
    )
    link2 = TaskCommitLink(
        task_id=task2_obj.id,
        commit_event_id=commit.id,
        match_type="ai_suggested",
        confidence=0.75,
        status="pending_review",
        ai_reasoning="Partial match",
    )
    db_session.add_all([link1, link2])
    await db_session.commit()

    pending = await client.get("/api/v1/tasks/pending-verifications", headers=headers)
    assert pending.status_code == 200
    assert len(pending.json()) == 2

    approve_resp = await client.post(
        f"/api/v1/tasks/verifications/{link1.id}/review",
        headers=headers,
        json={"decision": "approve"},
    )
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "approved"

    dismiss_resp = await client.post(
        f"/api/v1/tasks/verifications/{link2.id}/review",
        headers=headers,
        json={"decision": "dismiss"},
    )
    assert dismiss_resp.status_code == 200
    assert dismiss_resp.json()["status"] == "dismissed"

    tasks_resp = await client.get(f"/api/v1/projects/{project_id}/tasks", headers=headers)
    by_id = {row["id"]: row for row in tasks_resp.json()}
    assert by_id[task1_id]["status"] == "done"
    assert by_id[task1_id]["completion_source"] == "commit_ai"
    assert by_id[task2_id]["status"] == "todo"


async def test_daily_goal_rollover(client: AsyncClient, db_session: AsyncSession) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=3001, username="planner")

    g1 = await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "horizon": "daily",
            "period_start": "2026-12-07",
            "period_end": "2026-12-07",
            "title": "Unfinished workout",
        },
    )
    assert g1.status_code == 201

    rollover = await client.post(
        "/api/v1/goals/daily/rollover",
        headers=headers,
        json={"from_date": "2026-12-07", "to_date": "2026-12-08"},
    )
    assert rollover.status_code == 200
    assert rollover.json()["rolled_over_count"] == 1

    goals_resp = await client.get("/api/v1/goals?horizon=daily", headers=headers)
    statuses = {(g["period_start"], g["status"]) for g in goals_resp.json()}
    assert ("2026-12-07", "rolled_over") in statuses
    assert ("2026-12-08", "todo") in statuses


async def test_attach_and_unlink_project_repo_with_isolation(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers_a = await create_user_with_headers(db_session, github_id=4001, username="repo_owner")
    _, headers_b = await create_user_with_headers(db_session, github_id=4002, username="other_user")

    proj_resp = await client.post(
        "/api/v1/projects",
        headers=headers_a,
        json={"name": "RepoSync", "key_prefix": "RS"},
    )
    assert proj_resp.status_code == 201
    project_id = proj_resp.json()["id"]

    attach_resp = await client.post(
        f"/api/v1/projects/{project_id}/repos",
        headers=headers_a,
        json={
            "github_repo_id": 777123,
            "full_name": "repo_owner/workspace",
            "default_branch": "main",
        },
    )
    assert attach_resp.status_code == 201
    repo_id = attach_resp.json()["id"]

    # User B cannot unlink User A's repo
    forbidden_del = await client.delete(
        f"/api/v1/projects/{project_id}/repos/{repo_id}",
        headers=headers_b,
    )
    assert forbidden_del.status_code == 404

    del_resp = await client.delete(
        f"/api/v1/projects/{project_id}/repos/{repo_id}",
        headers=headers_a,
    )
    assert del_resp.status_code == 204

    refreshed = await client.get(f"/api/v1/projects/{project_id}", headers=headers_a)
    assert refreshed.json()["repos"] == []


async def test_numeric_goal_auto_status_transition(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=5001, username="reader")

    create_resp = await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "horizon": "yearly",
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
            "title": "Read 12 books",
            "metric_type": "numeric",
            "target_value": 12.0,
            "current_value": 0.0,
        },
    )
    assert create_resp.status_code == 201
    goal_id = create_resp.json()["id"]
    assert create_resp.json()["status"] == "todo"

    step_resp = await client.patch(
        f"/api/v1/goals/{goal_id}",
        headers=headers,
        json={"current_value": 4.0},
    )
    assert step_resp.status_code == 200
    assert step_resp.json()["status"] == "in_progress"

    done_resp = await client.patch(
        f"/api/v1/goals/{goal_id}",
        headers=headers,
        json={"current_value": 12.0},
    )
    assert done_resp.status_code == 200
    assert done_resp.json()["status"] == "done"
