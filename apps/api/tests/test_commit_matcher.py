import uuid
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.project import CommitEvent, Project, ProjectRepo, ProjectTask
from app.models.user import User
from app.services.commit_matcher import (
    AICandidateMatch,
    is_noise_commit,
    match_task_keys_deterministic,
    process_commit_for_project,
)


def _make_task(task_key: str, title: str = "Task") -> ProjectTask:
    return ProjectTask(
        id=uuid.uuid4(),
        project_id=uuid.uuid4(),
        task_key=task_key,
        title=title,
        status="todo",
        priority="medium",
    )


def test_tier1_deterministic_key_matching_and_boundary_safety() -> None:
    t1 = _make_task("CORE-1", "Init project")
    t12 = _make_task("CORE-12", "Add OAuth callback")
    tasks = [t1, t12]

    # Should match CORE-12, NOT CORE-1
    matches = match_task_keys_deterministic("closes #CORE-12", None, tasks)
    assert len(matches) == 1
    assert matches[0].task.task_key == "CORE-12"
    assert matches[0].match_type == "explicit_id"

    # Case-insensitive bracketed key
    matches_bracket = match_task_keys_deterministic("[core-1] bootstrap", None, tasks)
    assert [m.task.task_key for m in matches_bracket] == ["CORE-1"]

    # Branch prefix match
    matches_branch = match_task_keys_deterministic(
        "wire oauth endpoint",
        "feat/core-12-oauth",
        tasks,
    )
    assert len(matches_branch) == 1
    assert matches_branch[0].task.task_key == "CORE-12"
    assert matches_branch[0].match_type == "pr_merge"


def test_noise_commit_filter() -> None:
    assert is_noise_commit("Merge pull request #42 from org/feat", "alice") is True
    assert is_noise_commit("chore(deps): bump httpx", "dependabot[bot]") is True
    assert is_noise_commit("feat: implement github webhook handler", "alice") is False


class _FakeAIProvider:
    def __init__(self, target_task_id: uuid.UUID, confidence: float) -> None:
        self.target_task_id = target_task_id
        self.confidence = confidence

    async def suggest_matches(
        self,
        commit_event: CommitEvent,
        open_tasks: list[ProjectTask],
    ) -> list[AICandidateMatch]:
        return [
            AICandidateMatch(
                task_id=str(self.target_task_id),
                confidence=self.confidence,
                reasoning="Commit updates webhook verification logic.",
            )
        ]


async def test_tier2_ai_creates_pending_verification(db_session: AsyncSession) -> None:
    user = User(github_id=101, username="alice")
    db_session.add(user)
    await db_session.flush()

    project = Project(user_id=user.id, name="Workspace", key_prefix="CORE")
    db_session.add(project)
    await db_session.flush()

    repo = ProjectRepo(project_id=project.id, github_repo_id=555, full_name="alice/workspace")
    db_session.add(repo)
    await db_session.flush()

    task = ProjectTask(
        project_id=project.id,
        task_key="CORE-1",
        title="Verify webhook HMAC signature",
        status="todo",
    )
    db_session.add(task)
    await db_session.flush()

    commit = CommitEvent(
        project_repo_id=repo.id,
        sha="abc1234567890",
        message="security: validate X-Hub-Signature-256 header",
        author_name="alice",
        branch="main",
        html_url="https://github.com/alice/workspace/commit/abc1234567890",
        files_changed=["apps/api/app/api/v1/webhooks.py"],
        committed_at=datetime.now(UTC),
    )
    db_session.add(commit)
    await db_session.flush()

    auto_done, suggested = await process_commit_for_project(
        db=db_session,
        project=project,
        commit_event=commit,
        ai_provider=_FakeAIProvider(task.id, confidence=0.88),
    )
    assert auto_done == 0
    assert suggested == 1
    assert task.status == "needs_review"
