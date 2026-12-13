from app.models.project import Project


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
