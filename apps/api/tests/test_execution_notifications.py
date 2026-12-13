import base64
import hashlib
import hmac
import json
import time
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.api.v1 import internal as internal_api
from app.core.config import settings
from app.models.notification import Notification
from app.models.project import Project, ProjectTask


async def test_task_comments_dependencies_and_activity(client, db_session):
    from tests.conftest import create_user_with_headers

    user, headers = await create_user_with_headers(
        db_session, github_id=8801, username="executor"
    )
    project = Project(
        user_id=user.id,
        name="Execution",
        key_prefix="EXEC",
        accent_color="#84cc16",
    )
    db_session.add(project)
    await db_session.commit()

    created = await client.post(
        f"/api/v1/projects/{project.id}/tasks",
        headers=headers,
        json={
            "title": "Implement comments",
            "estimate_minutes": 45,
            "labels": ["backend", "collaboration"],
            "blocked_by_ids": [],
        },
    )
    assert created.status_code == 201
    task = created.json()
    assert task["estimate_minutes"] == 45
    assert task["labels"] == ["backend", "collaboration"]

    commented = await client.post(
        f"/api/v1/tasks/{task['id']}/comments",
        headers=headers,
        json={"body": "Ready for implementation"},
    )
    assert commented.status_code == 201
    assert commented.json()["author_username"] == "executor"

    comments = await client.get(
        f"/api/v1/tasks/{task['id']}/comments",
        headers=headers,
    )
    assert comments.status_code == 200
    assert comments.json()[0]["body"] == "Ready for implementation"

    activities = await client.get(
        f"/api/v1/tasks/{task['id']}/activities",
        headers=headers,
    )
    assert activities.status_code == 200
    assert any(item["action"] == "commented" for item in activities.json())


async def test_notifications_list_and_read_all(client, db_session):
    from app.models.notification import Notification
    from tests.conftest import create_user_with_headers

    user, headers = await create_user_with_headers(
        db_session, github_id=8802, username="notified"
    )
    db_session.add(
        Notification(
            user_id=user.id,
            type="task_overdue",
            title="EXEC-1 is overdue",
            message="A task is overdue.",
            link="/projects",
        )
    )
    await db_session.commit()

    listed = await client.get("/api/v1/notifications", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["read_at"] is None

    marked = await client.post("/api/v1/notifications/read-all", headers=headers)
    assert marked.status_code == 204

    unread = await client.get(
        "/api/v1/notifications",
        headers=headers,
        params={"unread_only": "true"},
    )
    assert unread.status_code == 200
    assert unread.json() == []


def _worker_secret_headers() -> dict[str, str]:
    secret = hmac.new(
        settings.secret_key.encode("utf-8"),
        b"workspace-worker",
        hashlib.sha256,
    ).hexdigest()
    return {"X-Workspace-Worker-Secret": secret}


def _make_qstash_jwt(
    signing_key: str,
    *,
    sub: str,
    body: bytes,
    exp_offset: int = 60,
    iss: str = "Upstash",
) -> str:
    def b64url(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")

    header = b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    body_hash = b64url(hashlib.sha256(body).digest())
    now = int(time.time())
    payload = b64url(
        json.dumps(
            {
                "iss": iss,
                "sub": sub,
                "exp": now + exp_offset,
                "nbf": now - 5,
                "body": body_hash,
            }
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = b64url(hmac.new(signing_key.encode("utf-8"), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


async def test_qstash_signature_verification_rejects_forged_and_accepts_valid(
    client, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "qstash_current_signing_key", "qstash-current-secret")
    monkeypatch.setattr(settings, "qstash_next_signing_key", "")
    monkeypatch.setattr(settings, "qstash_callback_base_url", "http://test")

    # Arbitrary Upstash-Signature header must be rejected
    forged = await client.post(
        "/api/v1/internal/notifications/generate-overdue",
        headers={"Upstash-Signature": "not-a-valid-jwt"},
        content=b"{}",
    )
    assert forged.status_code == 401

    # Valid JWT with matching body and sub is accepted
    body = b'{"source":"qstash"}'
    valid_jwt = _make_qstash_jwt(
        "qstash-current-secret",
        sub="http://test/api/v1/internal/notifications/generate-overdue",
        body=body,
    )
    ok = await client.post(
        "/api/v1/internal/notifications/generate-overdue",
        headers={"Upstash-Signature": valid_jwt},
        content=body,
    )
    assert ok.status_code == 200

    # Tampered body fails body digest check
    tampered = await client.post(
        "/api/v1/internal/notifications/generate-overdue",
        headers={"Upstash-Signature": valid_jwt},
        content=b'{"source":"attacker"}',
    )
    assert tampered.status_code == 401

    # Expired token is rejected
    expired_jwt = _make_qstash_jwt(
        "qstash-current-secret",
        sub="http://test/api/v1/internal/notifications/generate-overdue",
        body=body,
        exp_offset=-30,
    )
    expired = await client.post(
        "/api/v1/internal/notifications/generate-overdue",
        headers={"Upstash-Signature": expired_jwt},
        content=body,
    )
    assert expired.status_code == 401

    # Deeply nested JSON triggering RecursionError must be rejected cleanly with 401
    deep_json = ("[" * 2000 + "]" * 2000).encode("utf-8")
    deep_b64 = base64.urlsafe_b64encode(deep_json).decode("ascii").rstrip("=")
    deep_resp = await client.post(
        "/api/v1/internal/notifications/generate-overdue",
        headers={"Upstash-Signature": f"{deep_b64}.{deep_b64}.sig"},
        content=body,
    )
    assert deep_resp.status_code == 401


async def test_generate_overdue_notifications_dedup_and_batches(
    client, db_session, monkeypatch
) -> None:
    from tests.conftest import create_user_with_headers

    user, _ = await create_user_with_headers(
        db_session, github_id=8803, username="overdue-owner"
    )
    project = Project(
        user_id=user.id,
        name="Ops",
        key_prefix="OPS",
        accent_color="#84cc16",
    )
    db_session.add(project)
    await db_session.flush()

    yesterday = datetime.now(UTC).date() - timedelta(days=1)
    for idx in range(1, 6):
        db_session.add(
            ProjectTask(
                project_id=project.id,
                task_key=f"OPS-{idx}",
                title=f"Renew certificate {idx}",
                status="todo",
                due_date=yesterday,
            )
        )
    await db_session.commit()

    # Force multi-batch traversal (5 tasks with batch size 2)
    monkeypatch.setattr(internal_api, "OVERDUE_BATCH_SIZE", 2)

    first = await client.post(
        "/api/v1/internal/notifications/generate-overdue",
        headers=_worker_secret_headers(),
    )
    assert first.status_code == 200
    assert first.json()["notifications_created"] == 5

    # Second run on the same day must create 0 duplicates even though title lacks task_key
    second = await client.post(
        "/api/v1/internal/notifications/generate-overdue",
        headers=_worker_secret_headers(),
    )
    assert second.status_code == 200
    assert second.json()["notifications_created"] == 0

    all_notifs = (
        await db_session.execute(
            select(Notification).where(Notification.user_id == user.id)
        )
    ).scalars().all()
    assert len(all_notifs) == 5
    assert all(
        notif.task_id is not None and notif.reminder_date is not None
        for notif in all_notifs
    )


async def test_task_update_activity_encoding_reopen_comments_and_blocker_cleanup(
    client, db_session
) -> None:
    from tests.conftest import create_user_with_headers

    user, headers = await create_user_with_headers(
        db_session, github_id=8804, username="task-tester"
    )
    project = Project(
        user_id=user.id,
        name="Reliability",
        key_prefix="REL",
        accent_color="#84cc16",
    )
    db_session.add(project)
    await db_session.commit()

    # Create blockers B and C, plus dependent task A
    b_resp = await client.post(
        f"/api/v1/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Blocker B"},
    )
    c_resp = await client.post(
        f"/api/v1/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Blocker C"},
    )
    assert b_resp.status_code == 201 and c_resp.status_code == 201
    b_id = b_resp.json()["id"]
    c_id = c_resp.json()["id"]

    a_resp = await client.post(
        f"/api/v1/projects/{project.id}/tasks",
        headers=headers,
        json={
            "title": "Dependent A",
            "status": "done",
            "blocked_by_ids": [b_id, c_id],
        },
    )
    assert a_resp.status_code == 201
    a_id = a_resp.json()["id"]
    assert a_resp.json()["completion_source"] == "manual"

    # Setting and clearing due_date & assignee_id must JSON-encode activity details
    set_due = await client.patch(
        f"/api/v1/tasks/{a_id}",
        headers=headers,
        json={"due_date": "2026-12-20", "assignee_id": str(user.id)},
    )
    assert set_due.status_code == 200
    assert set_due.json()["due_date"] == "2026-12-20"

    clear_due = await client.patch(
        f"/api/v1/tasks/{a_id}",
        headers=headers,
        json={"due_date": None, "assignee_id": None},
    )
    assert clear_due.status_code == 200
    assert clear_due.json()["due_date"] is None

    # Reopening done -> todo clears completion_source alongside completed_at
    reopen = await client.patch(
        f"/api/v1/tasks/{a_id}",
        headers=headers,
        json={"status": "todo"},
    )
    assert reopen.status_code == 200
    assert reopen.json()["completed_at"] is None
    assert reopen.json()["completion_source"] is None

    # Done -> in_progress also clears completion_source
    reclose = await client.patch(
        f"/api/v1/tasks/{a_id}",
        headers=headers,
        json={"status": "done"},
    )
    assert reclose.status_code == 200 and reclose.json()["completion_source"] == "manual"
    reopen_ip = await client.patch(
        f"/api/v1/tasks/{a_id}",
        headers=headers,
        json={"status": "in_progress"},
    )
    assert reopen_ip.status_code == 200
    assert reopen_ip.json()["completed_at"] is None
    assert reopen_ip.json()["completion_source"] is None

    # Whitespace-only comments must be rejected with 422 without recording activity
    blank_comment = await client.post(
        f"/api/v1/tasks/{a_id}/comments",
        headers=headers,
        json={"body": "   \t\n  "},
    )
    assert blank_comment.status_code == 422

    # Deleting blocker B (which also has a comment) must scrub B from A while keeping C
    b_comment = await client.post(
        f"/api/v1/tasks/{b_id}/comments",
        headers=headers,
        json={"body": "To be deleted"},
    )
    assert b_comment.status_code == 201

    del_b = await client.delete(f"/api/v1/tasks/{b_id}", headers=headers)
    assert del_b.status_code == 204

    rename_a = await client.patch(
        f"/api/v1/tasks/{a_id}",
        headers=headers,
        json={"title": "Dependent A renamed"},
    )
    assert rename_a.status_code == 200
    assert rename_a.json()["title"] == "Dependent A renamed"
    assert rename_a.json()["blocked_by_ids"] == [c_id]

    # Verify activities recorded serialized JSON dates/UUIDs and no comment activity from blank body
    activities = await client.get(f"/api/v1/tasks/{a_id}/activities", headers=headers)
    assert activities.status_code == 200
    actions = [item["action"] for item in activities.json()]
    assert "commented" not in actions
    assert any(
        isinstance(item["details"].get("due_date"), dict)
        and item["details"]["due_date"].get("to") == "2026-12-20"
        for item in activities.json()
    )
    assert uuid.UUID(a_id)


async def test_reparent_with_children_rejected_and_nested_subtree_deleted(
    client, db_session
) -> None:
    from tests.conftest import create_user_with_headers

    user, headers = await create_user_with_headers(
        db_session, github_id=8805, username="subtree-tester"
    )
    project = Project(
        user_id=user.id,
        name="Hierarchy",
        key_prefix="HIER",
        accent_color="#84cc16",
    )
    db_session.add(project)
    await db_session.commit()

    # Create top-level task, another top-level task, and a direct child of root
    other_top = await client.post(
        f"/api/v1/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Other top"},
    )
    root_resp = await client.post(
        f"/api/v1/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Root task"},
    )
    assert other_top.status_code == 201 and root_resp.status_code == 201
    other_top_id = other_top.json()["id"]
    root_id = root_resp.json()["id"]

    child_resp = await client.post(
        f"/api/v1/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Child task", "parent_task_id": root_id},
    )
    assert child_resp.status_code == 201
    child_id = child_resp.json()["id"]

    # Reparenting root under other_top must fail because root already has a child
    reparent = await client.patch(
        f"/api/v1/tasks/{root_id}",
        headers=headers,
        json={"parent_task_id": other_top_id},
    )
    assert reparent.status_code == 400

    # Insert a pre-existing grandchild directly in DB to simulate legacy/nested hierarchy
    grandchild = ProjectTask(
        project_id=project.id,
        task_key="HIER-99",
        title="Grandchild task",
        status="todo",
        parent_task_id=uuid.UUID(child_id),
    )
    db_session.add(grandchild)
    await db_session.flush()
    grandchild_id = str(grandchild.id)

    dependent = ProjectTask(
        project_id=project.id,
        task_key="HIER-100",
        title="Dependent task",
        status="todo",
        blocked_by_ids=[child_id, grandchild_id, other_top_id],
    )
    db_session.add(dependent)
    await db_session.commit()

    # Deleting root must delete root, child, and grandchild and scrub all of them from dependent
    del_root = await client.delete(f"/api/v1/tasks/{root_id}", headers=headers)
    assert del_root.status_code == 204

    remaining_ids = {
        str(tid)
        for tid in (
            await db_session.execute(
                select(ProjectTask.id).where(ProjectTask.project_id == project.id)
            )
        )
        .scalars()
        .all()
    }
    assert remaining_ids == {other_top_id, str(dependent.id)}

    await db_session.refresh(dependent)
    assert dependent.blocked_by_ids == [other_top_id]
