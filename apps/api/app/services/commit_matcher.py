import json
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal, Protocol

from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.project import (
    AIUsageDaily,
    CommitEvent,
    Project,
    ProjectTask,
    TaskCommitLink,
)

logger = logging.getLogger(__name__)

_BOT_AUTHORS = ("[bot]", "dependabot", "renovate", "github-actions")
_MERGE_PREFIXES = (
    "merge pull request",
    "merge branch",
    "merge remote-tracking branch",
)


@dataclass(frozen=True)
class DeterministicMatch:
    task: ProjectTask
    match_type: Literal["explicit_id", "pr_merge"]
    confidence: float = 1.0


class AICandidateMatch(BaseModel):
    task_id: str
    confidence: float = Field(ge=0.0, le=1.0)
    reasoning: str


class AICommitMatchResponse(BaseModel):
    matches: list[AICandidateMatch] = []


class CommitMatcherProvider(Protocol):
    """Protocol for Tier 2 semantic commit-to-task matching providers."""

    async def suggest_matches(
        self,
        commit_event: CommitEvent,
        open_tasks: list[ProjectTask],
    ) -> list[AICandidateMatch]: ...


def is_noise_commit(message: str, author_name: str) -> bool:
    """Return True if commit is automated noise that should skip AI evaluation."""
    lower_author = author_name.strip().lower()
    if any(token in lower_author for token in _BOT_AUTHORS):
        return True

    first_line = message.strip().splitlines()[0].lower() if message.strip() else ""
    if not first_line:
        return True
    if any(first_line.startswith(prefix) for prefix in _MERGE_PREFIXES):
        return True
    if "[skip ci]" in message.lower() and (
        first_line.startswith("chore") or first_line.startswith("bump ")
    ):
        return True
    return False


def _key_matches_text(task_key: str, text: str) -> bool:
    if not text or not task_key:
        return False
    pattern = re.compile(
        rf"(?:^|[^A-Za-z0-9]){re.escape(task_key)}(?:[^0-9]|$)",
        re.IGNORECASE,
    )
    return bool(pattern.search(text))


def match_task_keys_deterministic(
    commit_message: str,
    branch: str | None,
    open_tasks: list[ProjectTask],
) -> list[DeterministicMatch]:
    """Tier 1 deterministic matching via explicit task keys or branch names."""
    matches: list[DeterministicMatch] = []
    for task in open_tasks:
        if _key_matches_text(task.task_key, commit_message):
            matches.append(DeterministicMatch(task=task, match_type="explicit_id", confidence=1.0))
        elif branch and _key_matches_text(task.task_key, branch):
            matches.append(DeterministicMatch(task=task, match_type="pr_merge", confidence=0.95))
    return matches


class GeminiCommitMatcher:
    """Gemini Flash Tier 2 commit-to-task matcher using structured JSON output."""

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self.api_key = (api_key if api_key is not None else settings.gemini_api_key).strip()
        self.model = model or settings.gemini_model

    async def suggest_matches(
        self,
        commit_event: CommitEvent,
        open_tasks: list[ProjectTask],
    ) -> list[AICandidateMatch]:
        if not self.api_key or not open_tasks:
            return []

        task_payload = [
            {
                "task_id": str(t.id),
                "task_key": t.task_key,
                "title": t.title,
                "description": (t.description or "")[:300],
            }
            for t in open_tasks[:30]
        ]

        prompt = (
            "You match a git commit to open project tasks.\n"
            "Only return tasks that the commit clearly completes or directly advances.\n"
            "Be conservative: if unsure, return an empty matches list.\n\n"
            f"Commit SHA: {commit_event.sha[:10]}\n"
            f"Branch: {commit_event.branch or 'unknown'}\n"
            f"Message: {commit_event.message[:800]}\n"
            f"Files changed: {json.dumps(commit_event.files_changed[:40])}\n\n"
            f"Open tasks: {json.dumps(task_payload)}"
        )

        try:
            client = genai.Client(api_key=self.api_key)
            response = await client.aio.models.generate_content(
                model=self.model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.1,
                    response_mime_type="application/json",
                    response_schema=AICommitMatchResponse,
                ),
            )
            if not response.text:
                return []
            parsed = AICommitMatchResponse.model_validate_json(response.text)
            return parsed.matches
        except Exception as exc:
            logger.warning("Gemini commit matching failed safely: %s", exc)
            return []


async def consume_ai_quota(db: AsyncSession, user_id: uuid.UUID) -> bool:
    """Check and increment the user's daily Gemini AI matching counter."""
    limit = max(0, settings.gemini_daily_limit_per_user)
    if limit == 0:
        return False

    today = datetime.now(UTC).date()
    stmt = select(AIUsageDaily).where(
        AIUsageDaily.user_id == user_id,
        AIUsageDaily.usage_date == today,
    )
    usage = (await db.execute(stmt)).scalar_one_or_none()
    if usage is None:
        usage = AIUsageDaily(user_id=user_id, usage_date=today, call_count=1)
        db.add(usage)
        await db.flush()
        return True

    if usage.call_count >= limit:
        return False

    usage.call_count += 1
    await db.flush()
    return True


async def process_commit_for_project(
    db: AsyncSession,
    project: Project,
    commit_event: CommitEvent,
    ai_provider: CommitMatcherProvider | None = None,
    auto_approve_threshold: float | None = None,
) -> tuple[int, int]:
    """Run Tier 1 + optional Tier 2 commit matching for a project's open tasks.

    Returns (tasks_auto_completed, suggestions_created).
    """
    stmt = select(ProjectTask).where(
        ProjectTask.project_id == project.id,
        ProjectTask.status != "done",
    )
    open_tasks = list((await db.execute(stmt)).scalars().all())
    if not open_tasks:
        return 0, 0

    now = datetime.now(UTC)
    auto_completed = 0
    suggestions_created = 0

    deterministic = match_task_keys_deterministic(
        commit_message=commit_event.message,
        branch=commit_event.branch,
        open_tasks=open_tasks,
    )

    if deterministic:
        for match in deterministic:
            existing_stmt = select(TaskCommitLink).where(
                TaskCommitLink.task_id == match.task.id,
                TaskCommitLink.commit_event_id == commit_event.id,
            )
            if (await db.execute(existing_stmt)).scalar_one_or_none() is not None:
                continue

            link = TaskCommitLink(
                task_id=match.task.id,
                commit_event_id=commit_event.id,
                match_type=match.match_type,
                confidence=match.confidence,
                status="auto_approved",
                ai_reasoning=f"Matched {match.task.task_key} via {match.match_type}",
                reviewed_at=now,
            )
            db.add(link)
            match.task.status = "done"
            match.task.completion_source = "commit_rule"
            match.task.completed_at = now
            auto_completed += 1
        return auto_completed, suggestions_created

    if ai_provider is None or is_noise_commit(commit_event.message, commit_event.author_name):
        return 0, 0

    if not await consume_ai_quota(db, project.user_id):
        logger.info("Daily Gemini AI matching quota reached for user %s", project.user_id)
        return 0, 0

    tasks_by_id = {str(t.id): t for t in open_tasks}
    candidates = await ai_provider.suggest_matches(commit_event, open_tasks)

    for candidate in candidates:
        if candidate.confidence < 0.70:
            continue
        task = tasks_by_id.get(candidate.task_id)
        if task is None:
            try:
                parsed_uuid = str(uuid.UUID(candidate.task_id))
                task = tasks_by_id.get(parsed_uuid)
            except ValueError:
                task = None
        if task is None:
            continue

        existing_stmt = select(TaskCommitLink).where(
            TaskCommitLink.task_id == task.id,
            TaskCommitLink.commit_event_id == commit_event.id,
        )
        if (await db.execute(existing_stmt)).scalar_one_or_none() is not None:
            continue

        should_auto_approve = (
            auto_approve_threshold is not None and candidate.confidence >= auto_approve_threshold
        )

        if should_auto_approve:
            link = TaskCommitLink(
                task_id=task.id,
                commit_event_id=commit_event.id,
                match_type="ai_suggested",
                confidence=candidate.confidence,
                status="auto_approved",
                ai_reasoning=candidate.reasoning,
                reviewed_at=now,
            )
            db.add(link)
            task.status = "done"
            task.completion_source = "commit_ai"
            task.completed_at = now
            auto_completed += 1
        else:
            link = TaskCommitLink(
                task_id=task.id,
                commit_event_id=commit_event.id,
                match_type="ai_suggested",
                confidence=candidate.confidence,
                status="pending_review",
                ai_reasoning=candidate.reasoning,
            )
            db.add(link)
            if task.status in {"todo", "in_progress"}:
                task.status = "needs_review"
            suggestions_created += 1

    return auto_completed, suggestions_created
