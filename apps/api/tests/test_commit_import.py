import uuid
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.project import (
    CommitEvent,
    Project,
    ProjectMilestone,
    ProjectRepo,
    ProjectTask,
    TaskCommitLink,
)
from app.services.commit_import import (
    import_commits_as_tasks,
    is_merge_commit,
    milestone_title_from_message,
)
from tests.conftest import create_user_with_headers


def test_is_merge_commit_detection() -> None:
    assert is_merge_commit("feat: add login", parent_count=2) is True
    assert is_merge_commit("Merge pull request #7 from org/feat-x\n\nAdd X") is True
    assert is_merge_commit("Merge branch 'dev' into main") is True
    assert is_merge_commit("feat: add login", parent_count=1) is False


def test_milestone_title_from_message() -> None:
    assert (
        milestone_title_from_message("Merge pull request #12 from org/feature-x\n\nAdd login page")
        == "Add login page (#12)"
    )
    assert milestone_title_from_message("Merge pull request #3 from org/fix-bug") == "fix-bug (#3)"
    assert milestone_title_from_message("Merge branch 'dev' into main") == "Merged dev"


async def _load_project(db_session: AsyncSession, project_id: uuid.UUID) -> Project:
    stmt = (
        select(Project)
        .options(selectinload(Project.repos), selectinload(Project.tasks))
        .where(Project.id == project_id)
    )
    return (await db_session.execute(stmt)).scalar_one()


async def test_import_commits_creates_done_tasks_and_merge_milestones(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=4001, username="importer")
    proj_resp = await client.post(
        "/api/v1/projects", headers=headers, json={"name": "History", "key_prefix": "HIS"}
    )
    project_id = uuid.UUID(proj_resp.json()["id"])

    # A manually-created task already completed by a commit (must not be duplicated).
    task_resp = await client.post(
        f"/api/v1/projects/{project_id}/tasks", headers=headers, json={"title": "Setup CI"}
    )
    existing_task_id = uuid.UUID(task_resp.json()["id"])

    repo = ProjectRepo(project_id=project_id, github_repo_id=4242, full_name="importer/history")
    db_session.add(repo)
    await db_session.flush()

    base = datetime(2026, 1, 1, tzinfo=UTC)

    def make_commit(sha: str, message: str, minutes: int, **kwargs: object) -> CommitEvent:
        return CommitEvent(
            project_repo_id=repo.id,
            sha=sha,
            message=message,
            author_name=str(kwargs.get("author", "importer")),
            branch="main",
            html_url=f"https://github.com/importer/history/commit/{sha}",
            files_changed=[],
            is_merge=bool(kwargs.get("is_merge", False)),
            committed_at=base + timedelta(minutes=minutes),
        )

    c1 = make_commit("a" * 40, "feat: initial scaffold\n\nSets up the repo", 1)
    c2 = make_commit("b" * 40, "ci: HIS-1 add workflow", 2)
    c3 = make_commit("c" * 40, "chore(deps): bump httpx", 3, author="dependabot[bot]")
    merge1 = make_commit(
        "d" * 40, "Merge pull request #1 from importer/setup\n\nProject setup", 4, is_merge=True
    )
    c4 = make_commit("e" * 40, "feat: add dashboard", 5)
    db_session.add_all([c1, c2, c3, merge1, c4])
    await db_session.flush()

    existing_task = await db_session.get(ProjectTask, existing_task_id)
    assert existing_task is not None
    existing_task.status = "done"
    db_session.add(
        TaskCommitLink(
            task_id=existing_task_id,
            commit_event_id=c2.id,
            match_type="explicit_id",
            status="auto_approved",
        )
    )
    await db_session.flush()

    project = await _load_project(db_session, project_id)
    result = await import_commits_as_tasks(db_session, project)
    await db_session.commit()

    assert result.tasks_imported == 2  # c1 + c4 (c2 already linked, c3 is a bot)
    assert result.milestones_created == 1

    tasks = (
        (await db_session.execute(select(ProjectTask).where(ProjectTask.project_id == project_id)))
        .scalars()
        .all()
    )
    by_title = {t.title: t for t in tasks}
    milestone = (await db_session.execute(select(ProjectMilestone))).scalar_one()
    assert milestone.title == "Project setup (#1)"
    assert milestone.commit_event_id == merge1.id

    scaffold = by_title["feat: initial scaffold"]
    assert scaffold.status == "done"
    assert scaffold.completion_source == "commit_import"
    assert scaffold.task_key == "HIS-2"
    assert scaffold.milestone_id == milestone.id
    assert by_title["Setup CI"].milestone_id == milestone.id
    assert by_title["feat: add dashboard"].milestone_id is None  # after last merge

    # Re-running is idempotent.
    project = await _load_project(db_session, project_id)
    again = await import_commits_as_tasks(db_session, project)
    assert again.tasks_imported == 0
    assert again.milestones_created == 0

    ms_resp = await client.get(f"/api/v1/projects/{project_id}/milestones", headers=headers)
    assert ms_resp.status_code == 200
    payload = ms_resp.json()
    assert len(payload) == 1
    assert payload[0]["task_count"] == 2
    assert payload[0]["completed_task_count"] == 2
    assert payload[0]["commit_sha"] == "d" * 40

    commits_resp = await client.get(f"/api/v1/projects/{project_id}/commits", headers=headers)
    assert commits_resp.status_code == 200
    commits = commits_resp.json()
    assert len(commits) == 5
    assert [c["is_merge"] for c in commits if c["sha"] == "d" * 40] == [True]
    assert payload[0]["commit_event_id"] == str(merge1.id)


async def test_relink_reconciles_provenance_and_incremental_milestones_and_dismissed_links(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, headers = await create_user_with_headers(db_session, github_id=4002, username="relinker")
    proj_resp = await client.post(
        "/api/v1/projects", headers=headers, json={"name": "Relink", "key_prefix": "REL"}
    )
    project_id = uuid.UUID(proj_resp.json()["id"])

    task_resp = await client.post(
        f"/api/v1/projects/{project_id}/tasks", headers=headers, json={"title": "Unrelated"}
    )
    unrelated_task_id = uuid.UUID(task_resp.json()["id"])

    attach_resp = await client.post(
        f"/api/v1/projects/{project_id}/repos",
        headers=headers,
        json={"github_repo_id": 9901, "full_name": "relinker/app", "default_branch": "main"},
    )
    assert attach_resp.status_code in (200, 201)
    repo_id = uuid.UUID(attach_resp.json()["id"])

    base = datetime(2026, 2, 1, tzinfo=UTC)
    c1 = CommitEvent(
        project_repo_id=repo_id,
        sha="1" * 40,
        message="feat: step one",
        author_name="relinker",
        branch="main",
        html_url="https://github.com/relinker/app/commit/" + "1" * 40,
        files_changed=[],
        is_merge=False,
        committed_at=base + timedelta(minutes=1),
    )
    c2 = CommitEvent(
        project_repo_id=repo_id,
        sha="2" * 40,
        message="feat: step two (had dismissed suggestion)",
        author_name="relinker",
        branch="main",
        html_url="https://github.com/relinker/app/commit/" + "2" * 40,
        files_changed=[],
        is_merge=False,
        committed_at=base + timedelta(minutes=3),
    )
    merge_late = CommitEvent(
        project_repo_id=repo_id,
        sha="4" * 40,
        message="Merge pull request #2 from relinker/two\n\nSecond release",
        author_name="relinker",
        branch="main",
        html_url="https://github.com/relinker/app/commit/" + "4" * 40,
        files_changed=[],
        is_merge=True,
        committed_at=base + timedelta(minutes=5),
    )
    db_session.add_all([c1, c2, merge_late])
    await db_session.flush()

    # Dismissed AI suggestion on c2 must NOT prevent standalone commit import.
    db_session.add(
        TaskCommitLink(
            task_id=unrelated_task_id,
            commit_event_id=c2.id,
            match_type="ai_suggested",
            confidence=0.72,
            status="dismissed",
        )
    )
    await db_session.flush()

    project = await _load_project(db_session, project_id)
    first_import = await import_commits_as_tasks(db_session, project)
    await db_session.commit()
    assert first_import.tasks_imported == 2
    assert first_import.milestones_created == 1

    # Now an earlier merge arrives between c1 (t=1) and c2 (t=3) -> c1 must move to earlier merge!
    merge_early = CommitEvent(
        project_repo_id=repo_id,
        sha="3" * 40,
        message="Merge pull request #1 from relinker/one\n\nFirst release",
        author_name="relinker",
        branch="main",
        html_url="https://github.com/relinker/app/commit/" + "3" * 40,
        files_changed=[],
        is_merge=True,
        committed_at=base + timedelta(minutes=2),
    )
    db_session.add(merge_early)
    await db_session.flush()

    project = await _load_project(db_session, project_id)
    second_import = await import_commits_as_tasks(db_session, project)
    await db_session.commit()
    assert second_import.tasks_imported == 0
    assert second_import.milestones_created == 1

    milestones = {
        m.title: m
        for m in (
            await db_session.execute(
                select(ProjectMilestone).where(ProjectMilestone.project_id == project_id)
            )
        )
        .scalars()
        .all()
    }
    tasks_by_title = {
        t.title: t
        for t in (
            await db_session.execute(
                select(ProjectTask).where(ProjectTask.project_id == project_id)
            )
        )
        .scalars()
        .all()
    }
    assert tasks_by_title["feat: step one"].milestone_id == milestones["First release (#1)"].id
    assert (
        tasks_by_title["feat: step two (had dismissed suggestion)"].milestone_id
        == milestones["Second release (#2)"].id
    )

    # Unlink repository, relink same repository, re-ingest same SHAs -> zero duplicates!
    del_resp = await client.delete(
        f"/api/v1/projects/{project_id}/repos/{repo_id}", headers=headers
    )
    assert del_resp.status_code == 204

    reattach_resp = await client.post(
        f"/api/v1/projects/{project_id}/repos",
        headers=headers,
        json={"github_repo_id": 9901, "full_name": "relinker/app", "default_branch": "main"},
    )
    new_repo_id = uuid.UUID(reattach_resp.json()["id"])
    for sha, msg, mins, is_m in [
        ("1" * 40, "feat: step one", 1, False),
        ("3" * 40, "Merge pull request #1 from relinker/one\n\nFirst release", 2, True),
        ("2" * 40, "feat: step two (had dismissed suggestion)", 3, False),
        ("4" * 40, "Merge pull request #2 from relinker/two\n\nSecond release", 5, True),
    ]:
        db_session.add(
            CommitEvent(
                project_repo_id=new_repo_id,
                sha=sha,
                message=msg,
                author_name="relinker",
                branch="main",
                html_url=f"https://github.com/relinker/app/commit/{sha}",
                files_changed=[],
                is_merge=is_m,
                committed_at=base + timedelta(minutes=mins),
            )
        )
    await db_session.flush()

    project = await _load_project(db_session, project_id)
    relink_import = await import_commits_as_tasks(db_session, project)
    await db_session.commit()
    assert relink_import.tasks_imported == 0
    assert relink_import.milestones_created == 0

