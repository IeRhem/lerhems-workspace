from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.project import CommitEvent, ProjectRepo
from tests.conftest import create_user_with_headers


async def test_manual_milestones_and_task_assignment(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=72001, username="msmaker")
    proj_resp = await client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "ReleaseApp", "key_prefix": "REL"},
    )
    project_id = proj_resp.json()["id"]

    ms_resp = await client.post(
        f"/api/v1/projects/{project_id}/milestones",
        headers=headers,
        json={
            "title": "v1.0 Launch",
            "description": "Public beta milestone",
            "reached_at": "2026-12-20T12:00:00Z",
        },
    )
    assert ms_resp.status_code == 201
    ms = ms_resp.json()
    assert ms["source"] == "manual"
    assert ms["title"] == "v1.0 Launch"

    task_resp = await client.post(
        f"/api/v1/projects/{project_id}/tasks",
        headers=headers,
        json={
            "title": "Publish release notes",
            "milestone_id": ms["id"],
            "scheduled_start": "2026-12-12T09:00:00Z",
            "scheduled_end": "2026-12-12T10:30:00Z",
        },
    )
    assert task_resp.status_code == 201
    task = task_resp.json()
    assert task["milestone_id"] == ms["id"]
    assert task["scheduled_start"] is not None

    patch_ms = await client.patch(
        f"/api/v1/projects/{project_id}/milestones/{ms['id']}",
        headers=headers,
        json={"title": "v1.0 GA"},
    )
    assert patch_ms.status_code == 200
    assert patch_ms.json()["title"] == "v1.0 GA"
    assert patch_ms.json()["task_count"] == 1

    del_ms = await client.delete(
        f"/api/v1/projects/{project_id}/milestones/{ms['id']}",
        headers=headers,
    )
    assert del_ms.status_code == 204


async def test_goal_full_edit_and_cycle_prevention(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=72002, username="goaleditor")
    parent_resp = await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "horizon": "yearly",
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
            "title": "2026 Yearly",
        },
    )
    parent_id = parent_resp.json()["id"]

    child_resp = await client.post(
        "/api/v1/goals",
        headers=headers,
        json={
            "parent_id": parent_id,
            "horizon": "monthly",
            "period_start": "2026-12-01",
            "period_end": "2026-12-31",
            "title": "December Sprint",
        },
    )
    child_id = child_resp.json()["id"]

    # Self-parenting and ancestor->descendant cycles are rejected
    self_cycle = await client.patch(
        f"/api/v1/goals/{parent_id}",
        headers=headers,
        json={"parent_id": parent_id},
    )
    assert self_cycle.status_code == 400

    descendant_cycle = await client.patch(
        f"/api/v1/goals/{parent_id}",
        headers=headers,
        json={"parent_id": child_id},
    )
    assert descendant_cycle.status_code == 400

    # Valid edit of metadata and period dates succeeds
    updated = await client.patch(
        f"/api/v1/goals/{child_id}",
        headers=headers,
        json={
            "title": "December Launch",
            "priority": "urgent",
            "period_start": "2026-12-05",
            "period_end": "2026-12-28",
            "is_public": True,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "December Launch"
    assert updated.json()["priority"] == "urgent"
    assert updated.json()["public_slug"] is not None


async def test_global_search_isolation_and_pagination(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers_a = await create_user_with_headers(db_session, github_id=72003, username="search_a")
    _, headers_b = await create_user_with_headers(db_session, github_id=72004, username="search_b")

    proj_a = (
        await client.post(
            "/api/v1/projects",
            headers=headers_a,
            json={"name": "Apollo Rocket", "key_prefix": "APL"},
        )
    ).json()
    await client.post(
        f"/api/v1/projects/{proj_a['id']}/tasks",
        headers=headers_a,
        json={"title": "Ignite Apollo booster"},
    )
    await client.post(
        f"/api/v1/projects/{proj_a['id']}/tasks",
        headers=headers_a,
        json={"title": "Calibrate Apollo telemetry"},
    )
    await client.post(
        "/api/v1/goals",
        headers=headers_a,
        json={
            "horizon": "yearly",
            "period_start": "2026-01-01",
            "period_end": "2026-12-31",
            "title": "Launch Apollo SaaS",
        },
    )

    import uuid
    from datetime import UTC, datetime

    repo = ProjectRepo(
        project_id=uuid.UUID(proj_a["id"]),
        github_repo_id=919191,
        full_name="search_a/apollo",
    )
    db_session.add(repo)
    await db_session.flush()

    db_session.add(
        CommitEvent(
            project_repo_id=repo.id,
            sha="a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
            message="feat: apollo engine ignition",
            author_name="search_a",
            branch="main",
            html_url="https://github.com/search_a/apollo/commit/a1b2c3",
            files_changed=[],
            committed_at=datetime.now(UTC),
        )
    )
    await db_session.commit()

    search_a = await client.get("/api/v1/search?q=Apollo", headers=headers_a)
    assert search_a.status_code == 200
    body_a = search_a.json()
    assert len(body_a["projects"]) == 1
    assert len(body_a["tasks"]) == 2
    assert len(body_a["goals"]) == 1
    assert len(body_a["commits"]) == 1

    # User B must not see User A's records
    search_b = await client.get("/api/v1/search?q=Apollo", headers=headers_b)
    assert search_b.status_code == 200
    assert search_b.json() == {"projects": [], "tasks": [], "goals": [], "commits": []}

    # Task pagination
    page1 = await client.get(
        f"/api/v1/projects/{proj_a['id']}/tasks?limit=1&offset=0",
        headers=headers_a,
    )
    page2 = await client.get(
        f"/api/v1/projects/{proj_a['id']}/tasks?limit=1&offset=1",
        headers=headers_a,
    )
    assert len(page1.json()) == 1
    assert len(page2.json()) == 1
    assert page1.json()[0]["id"] != page2.json()[0]["id"]


async def test_public_project_roadmap_includes_milestones(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=72005, username="pubms")
    proj = (
        await client.post(
            "/api/v1/projects",
            headers=headers,
            json={"name": "PublicMS", "key_prefix": "PMS", "is_public": True},
        )
    ).json()
    await client.post(
        f"/api/v1/projects/{proj['id']}/milestones",
        headers=headers,
        json={"title": "Beta Milestone"},
    )

    pub = await client.get(f"/api/v1/public/projects/{proj['public_slug']}")
    assert pub.status_code == 200
    assert len(pub.json()["milestones"]) == 1
    assert pub.json()["milestones"][0]["title"] == "Beta Milestone"
