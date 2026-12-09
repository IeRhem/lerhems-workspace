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


def _next_task_number(existing_keys: list[str], prefix: str) -> int:
    highest = 0
    expected_head = f"{prefix.upper()}-"
    for key in existing_keys:
        if key.upper().startswith(expected_head):
            suffix = key[len(expected_head) :]
            if suffix.isdigit():
                highest = max(highest, int(suffix))
    return highest + 1


async def import_commits_as_tasks(db: AsyncSession, project: Project) -> CommitImportResult:
    """Create done tasks for unlinked commits and milestones for merges. Idempotent."""
    result = CommitImportResult()
    repo_ids = [repo.id for repo in project.repos]
    if not repo_ids:
        return result

    await db.flush()

    commits_stmt = (
        select(CommitEvent)
        .options(selectinload(CommitEvent.task_links).selectinload(TaskCommitLink.task))
        .where(CommitEvent.project_repo_id.in_(repo_ids))
        .order_by(CommitEvent.committed_at.asc())
        .execution_options(populate_existing=True)
    )
    commits = list((await db.execute(commits_stmt)).scalars().all())
    if not commits:
        return result

    milestones_stmt = select(ProjectMilestone).where(ProjectMilestone.project_id == project.id)
    milestones_by_commit = {
        m.commit_event_id: m
        for m in (await db.execute(milestones_stmt)).scalars().all()
        if m.commit_event_id is not None
    }

    keys_stmt = select(ProjectTask.task_key).where(ProjectTask.project_id == project.id)
    next_num = _next_task_number(
        list((await db.execute(keys_stmt)).scalars().all()), project.key_prefix
    )

    commits_by_repo: dict[uuid.UUID, list[CommitEvent]] = defaultdict(list)
    for commit in commits:
        commits_by_repo[commit.project_repo_id].append(commit)

    for repo_commits in commits_by_repo.values():
        since_last_merge: list[ProjectTask] = []

        for commit in repo_commits:
            if commit.is_merge or is_merge_commit(commit.message):
                commit.is_merge = True
                milestone = milestones_by_commit.get(commit.id)
                if milestone is None:
                    milestone = ProjectMilestone(
                        id=uuid.uuid4(),
                        project_id=project.id,
                        commit_event_id=commit.id,
                        title=milestone_title_from_message(commit.message),
                        description=_first_line(commit.message) or None,
                        source="merge",
                        reached_at=commit.committed_at,
                    )
                    db.add(milestone)
                    milestones_by_commit[commit.id] = milestone
                    result.milestones_created += 1
                for task in since_last_merge:
                    if task.milestone_id is None:
                        task.milestone_id = milestone.id
                since_last_merge = []
                continue

            if commit.task_links:
                # Commit already evidences a task (or awaits review): don't duplicate it.
                since_last_merge.extend(
                    link.task
                    for link in commit.task_links
                    if link.status in _EVIDENCE_STATUSES and link.task is not None
                )
                continue

            if is_bot_author(commit.author_name):
                continue

            title = _truncate(_first_line(commit.message) or f"Commit {commit.sha[:7]}")
            body = _body(commit.message)
            description = (
                f"{body}\n\nImported from commit {commit.sha[:7]}"
                if body
                else f"Imported from commit {commit.sha[:7]}"
            )
            task = ProjectTask(
                id=uuid.uuid4(),
                project_id=project.id,
                task_key=f"{project.key_prefix.upper()}-{next_num}",
                title=title,
                description=description,
                status="done",
                priority="medium",
                completion_source="commit_import",
                completed_at=commit.committed_at,
                created_at=commit.committed_at,
            )
            next_num += 1
            db.add(task)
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
