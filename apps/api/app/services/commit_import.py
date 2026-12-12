"""Turn synced GitHub history into completed tasks, with merges as milestones.

Every non-merge commit that isn't already evidence for a task becomes a ``done``
task (``completion_source="commit_import"``). Every merge commit becomes a
``ProjectMilestone``; the tasks completed since the previous merge in the same
repository (chronologically) are attached to that milestone.
"""

import re
import uuid
from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.project import (
    CommitEvent,
    Project,
    ProjectMilestone,
    ProjectTask,
    TaskCommitLink,
)

_MERGE_PREFIXES = (
    "merge pull request",
    "merge branch",
    "merge remote-tracking branch",
)
_BOT_AUTHORS = ("[bot]", "dependabot", "renovate", "github-actions")
_PR_MERGE_RE = re.compile(r"^merge pull request #(\d+) from (\S+)", re.IGNORECASE)
_BRANCH_MERGE_RE = re.compile(r"^merge (?:remote-tracking )?branch '([^']+)'", re.IGNORECASE)
_EVIDENCE_STATUSES = {"auto_approved", "approved"}
_BLOCKING_LINK_STATUSES = {"auto_approved", "approved", "pending_review"}

MAX_TITLE_LEN = 240


@dataclass
class CommitImportResult:
    tasks_imported: int = 0
    milestones_created: int = 0


def _first_line(message: str) -> str:
    stripped = message.strip()
    return stripped.splitlines()[0].strip() if stripped else ""


def _body(message: str) -> str:
    lines = message.strip().splitlines()
    return "\n".join(lines[1:]).strip()


def _truncate(text: str, limit: int = MAX_TITLE_LEN) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def is_merge_commit(message: str, parent_count: int = 0) -> bool:
    """Return True if a commit is a merge (multiple parents or a merge-style message)."""
    if parent_count > 1:
        return True
    first = _first_line(message).lower()
    return any(first.startswith(prefix) for prefix in _MERGE_PREFIXES)


def is_bot_author(author_name: str) -> bool:
    lower = author_name.strip().lower()
    return any(token in lower for token in _BOT_AUTHORS)


def milestone_title_from_message(message: str) -> str:
    """Derive a readable milestone title from a merge commit message.

    ``Merge pull request #12 from org/feature-x`` + body ``Add login`` -> ``Add login (#12)``.
    """
    first = _first_line(message)
    body_first = _first_line(_body(message))

    pr_match = _PR_MERGE_RE.match(first)
    if pr_match:
        number, source = pr_match.groups()
        branch = source.split("/", 1)[1] if "/" in source else source
        label = body_first or branch
        return _truncate(f"{label} (#{number})")

    branch_match = _BRANCH_MERGE_RE.match(first)
    if branch_match:
        return _truncate(f"Merged {branch_match.group(1)}")

    return _truncate(first or "Merge")


def next_task_number_from_keys(existing_keys: list[str], prefix: str) -> int:
    highest = 0
    expected_head = f"{prefix.upper()}-"
    for key in existing_keys:
        if key.upper().startswith(expected_head):
            suffix = key[len(expected_head) :]
            if suffix.isdigit():
                highest = max(highest, int(suffix))
    return highest + 1


async def reserve_next_task_number(db: AsyncSession, project_id: uuid.UUID) -> str:
    """Atomically allocate the next unique task_key for ``project_id``."""
    locked_project = (
        await db.execute(select(Project).where(Project.id == project_id).with_for_update())
    ).scalar_one()
    existing_keys = list(
        (
            await db.execute(
                select(ProjectTask.task_key).where(ProjectTask.project_id == project_id)
            )
        )
        .scalars()
        .all()
    )
    candidate = max(
        locked_project.next_task_number,
        next_task_number_from_keys(existing_keys, locked_project.key_prefix),
    )
    locked_project.next_task_number = candidate + 1
    await db.flush()
    return f"{locked_project.key_prefix.upper()}-{candidate}"


async def insert_task_with_unique_key(
    db: AsyncSession,
    project_id: uuid.UUID,
    build_task: callable,
    max_attempts: int = 5,
) -> ProjectTask:
    """Insert a ProjectTask with an allocated key, retrying inside a savepoint on key collision."""
    last_exc: IntegrityError | None = None
    for _ in range(max_attempts):
        task_key = await reserve_next_task_number(db, project_id)
        task: ProjectTask = build_task(task_key)
        try:
            async with db.begin_nested():
                db.add(task)
                await db.flush()
            return task
        except IntegrityError as exc:
            last_exc = exc
            continue
    assert last_exc is not None
    raise last_exc


async def import_commits_as_tasks(db: AsyncSession, project: Project) -> CommitImportResult:
    """Create done tasks for unlinked commits and milestones for merges. Idempotent."""
    result = CommitImportResult()
    repo_name_by_id = {repo.id: repo.full_name for repo in project.repos}
    repo_ids = list(repo_name_by_id.keys())
    if not repo_ids:
        return result

    await db.flush()

    commits_stmt = (
        select(CommitEvent)
        .options(selectinload(CommitEvent.task_links).selectinload(TaskCommitLink.task))
        .where(CommitEvent.project_repo_id.in_(repo_ids))
        .order_by(CommitEvent.committed_at.asc(), CommitEvent.id.asc())
        .execution_options(populate_existing=True)
    )
    commits = list((await db.execute(commits_stmt)).scalars().all())
    if not commits:
        return result

    milestones_stmt = select(ProjectMilestone).where(ProjectMilestone.project_id == project.id)
    all_milestones = list((await db.execute(milestones_stmt)).scalars().all())
    merge_milestone_ids = {m.id for m in all_milestones if m.source == "merge"}
    milestones_by_commit: dict[uuid.UUID, ProjectMilestone] = {}
    milestones_by_provenance: dict[tuple[str | None, str], ProjectMilestone] = {}
    for m in all_milestones:
        if m.commit_event_id is not None:
            milestones_by_commit[m.commit_event_id] = m
        if m.source_commit_sha:
            milestones_by_provenance[(m.source_repo_full_name, m.source_commit_sha)] = m
            milestones_by_provenance.setdefault((None, m.source_commit_sha), m)

    # Index retained imported tasks by provenance so relinking a repo reuses them.
    existing_tasks_stmt = select(ProjectTask).where(ProjectTask.project_id == project.id)
    all_project_tasks = list((await db.execute(existing_tasks_stmt)).scalars().all())
    tasks_by_provenance: dict[tuple[str | None, str], ProjectTask] = {}
    for existing_task in all_project_tasks:
        if existing_task.source_commit_sha:
            tasks_by_provenance[
                (existing_task.source_repo_full_name, existing_task.source_commit_sha)
            ] = existing_task
            tasks_by_provenance.setdefault((None, existing_task.source_commit_sha), existing_task)

    commits_by_repo: dict[uuid.UUID, list[CommitEvent]] = defaultdict(list)
    for commit in commits:
        commits_by_repo[commit.project_repo_id].append(commit)

    for repo_id, repo_commits in commits_by_repo.items():
        repo_full_name = repo_name_by_id[repo_id]

        # Reset importer-managed milestone assignments for tasks evidenced in this repo's commits
        # so out-of-order / incremental earlier merges recompute identical membership while
        # preserving any manual (non-'merge') milestone assignment.
        for commit in repo_commits:
            for link in commit.task_links:
                if (
                    link.status in _EVIDENCE_STATUSES
                    and link.task is not None
                    and link.task.milestone_id in merge_milestone_ids
                ):
                    link.task.milestone_id = None
            retained = tasks_by_provenance.get(
                (repo_full_name, commit.sha)
            ) or tasks_by_provenance.get((None, commit.sha))
            if retained is not None and retained.milestone_id in merge_milestone_ids:
                retained.milestone_id = None

        since_last_merge: list[ProjectTask] = []

        for commit in repo_commits:
            if commit.is_merge or is_merge_commit(commit.message):
                commit.is_merge = True
                # Include tasks deterministically completed by the merge commit itself.
                for link in commit.task_links:
                    if link.status in _EVIDENCE_STATUSES and link.task is not None:
                        since_last_merge.append(link.task)

                milestone = milestones_by_commit.get(commit.id)
                if milestone is None:
                    retained_ms = milestones_by_provenance.get(
                        (repo_full_name, commit.sha)
                    ) or milestones_by_provenance.get((None, commit.sha))
                    if retained_ms is not None and retained_ms.commit_event_id is None:
                        milestone = retained_ms
                        milestone.commit_event_id = commit.id
                        milestone.source_repo_full_name = repo_full_name
                        milestone.source_commit_sha = commit.sha
                        milestones_by_commit[commit.id] = milestone

                if milestone is None:
                    milestone = ProjectMilestone(
                        id=uuid.uuid4(),
                        project_id=project.id,
                        commit_event_id=commit.id,
                        title=milestone_title_from_message(commit.message),
                        description=_first_line(commit.message) or None,
                        source="merge",
                        source_repo_full_name=repo_full_name,
                        source_commit_sha=commit.sha,
                        reached_at=commit.committed_at,
                    )
                    db.add(milestone)
                    milestones_by_commit[commit.id] = milestone
                    milestones_by_provenance[(repo_full_name, commit.sha)] = milestone
                    merge_milestone_ids.add(milestone.id)
                    result.milestones_created += 1
                else:
                    if not milestone.source_repo_full_name:
                        milestone.source_repo_full_name = repo_full_name
                    if not milestone.source_commit_sha:
                        milestone.source_commit_sha = commit.sha

                for task in since_last_merge:
                    if task.milestone_id is None:
                        task.milestone_id = milestone.id
                since_last_merge = []
                continue

            has_blocking_link = any(
                link.status in _BLOCKING_LINK_STATUSES for link in commit.task_links
            )
            if has_blocking_link:
                for link in commit.task_links:
                    if link.status in _EVIDENCE_STATUSES and link.task is not None:
                        if (
                            link.task.completion_source == "commit_import"
                            and not link.task.source_commit_sha
                        ):
                            link.task.source_commit_sha = commit.sha
                            link.task.source_repo_full_name = repo_full_name
                        since_last_merge.append(link.task)
                continue

            if is_bot_author(commit.author_name):
                continue

            # Reconcile retained imported task from a previously unlinked repository.
            retained_task = tasks_by_provenance.get(
                (repo_full_name, commit.sha)
            ) or tasks_by_provenance.get((None, commit.sha))
            if retained_task is not None:
                retained_task.source_repo_full_name = repo_full_name
                retained_task.source_commit_sha = commit.sha
                already_linked = any(link.task_id == retained_task.id for link in commit.task_links)
                if not already_linked:
                    db.add(
                        TaskCommitLink(
                            task_id=retained_task.id,
                            commit_event_id=commit.id,
                            match_type="commit_import",
                            confidence=1.0,
                            status="auto_approved",
                            ai_reasoning="Reconciled imported commit history",
                            reviewed_at=commit.committed_at,
                        )
                    )
                since_last_merge.append(retained_task)
                continue

            title = _truncate(_first_line(commit.message) or f"Commit {commit.sha[:7]}")
            body = _body(commit.message)
            description = (
                f"{body}\n\nImported from commit {commit.sha[:7]}"
                if body
                else f"Imported from commit {commit.sha[:7]}"
            )
            def _build_imported_task(
                key: str,
                _title: str = title,
                _desc: str = description,
                _commit: CommitEvent = commit,
                _repo_name: str = repo_full_name,
            ) -> ProjectTask:
                return ProjectTask(
                    id=uuid.uuid4(),
                    project_id=project.id,
                    task_key=key,
                    title=_title,
                    description=_desc,
                    status="done",
                    priority="medium",
                    completion_source="commit_import",
                    source_repo_full_name=_repo_name,
                    source_commit_sha=_commit.sha,
                    completed_at=_commit.committed_at,
                    created_at=_commit.committed_at,
                )

            task = await insert_task_with_unique_key(db, project.id, _build_imported_task)
            tasks_by_provenance[(repo_full_name, commit.sha)] = task
            db.add(
                TaskCommitLink(
                    task_id=task.id,
                    commit_event_id=commit.id,
                    match_type="commit_import",
                    confidence=1.0,
                    status="auto_approved",
                    ai_reasoning="Imported from commit history",
                    reviewed_at=commit.committed_at,
                )
            )
            since_last_merge.append(task)
            result.tasks_imported += 1

    await db.flush()
    return result
