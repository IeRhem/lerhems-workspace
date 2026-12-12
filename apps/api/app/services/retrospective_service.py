import json
import logging
from datetime import UTC, date, datetime, timedelta
from typing import Any

from google import genai
from google.genai import types
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.goal import Goal
from app.models.habit import Habit, HabitCheckin, WeeklyRetrospective
from app.models.project import (
    CommitEvent,
    Project,
    ProjectMember,
    ProjectMilestone,
    ProjectRepo,
    ProjectTask,
    PullRequestEvent,
)
from app.models.user import User
from app.services.commit_matcher import consume_ai_quota

logger = logging.getLogger(__name__)


class AIRetroPayload(BaseModel):
    summary_markdown: str
    highlights: list[str] = []


def current_week_bounds(today: date | None = None) -> tuple[date, date]:
    ref = today or datetime.now(UTC).date()
    week_start = ref - timedelta(days=ref.weekday())
    week_end = week_start + timedelta(days=6)
    return week_start, week_end


async def generate_weekly_retrospective(
    db: AsyncSession,
    user: User,
) -> WeeklyRetrospective:
    """Aggregate 7-day engineering & goal progress and synthesize a weekly review."""
    now = datetime.now(UTC)
    week_start, week_end = current_week_bounds(now.date())
    window_start_dt = datetime.combine(week_start, datetime.min.time(), tzinfo=UTC)

    member_subq = select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)
    proj_ids = list(
        (
            await db.execute(
                select(Project.id).where(
                    or_(Project.user_id == user.id, Project.id.in_(member_subq))
                )
            )
        )
        .scalars()
        .all()
    )

    completed_tasks = 0
    commits_count = 0
    prs_merged = 0
    milestones_reached = 0
    stalled_tasks = 0

    if proj_ids:
        completed_tasks = int(
            (
                await db.execute(
                    select(func.count(ProjectTask.id)).where(
                        ProjectTask.project_id.in_(proj_ids),
                        ProjectTask.status == "done",
                        ProjectTask.completed_at >= window_start_dt,
                    )
                )
            ).scalar_one()
            or 0
        )

        stalled_tasks = int(
            (
                await db.execute(
                    select(func.count(ProjectTask.id)).where(
                        ProjectTask.project_id.in_(proj_ids),
                        ProjectTask.status != "done",
                        ProjectTask.created_at < now - timedelta(days=14),
                    )
                )
            ).scalar_one()
            or 0
        )

        repo_ids = list(
            (
                await db.execute(
                    select(ProjectRepo.id).where(ProjectRepo.project_id.in_(proj_ids))
                )
            )
            .scalars()
            .all()
        )
        if repo_ids:
            commits_count = int(
                (
                    await db.execute(
                        select(func.count(CommitEvent.id)).where(
                            CommitEvent.project_repo_id.in_(repo_ids),
                            CommitEvent.committed_at >= window_start_dt,
                        )
                    )
                ).scalar_one()
                or 0
            )
            prs_merged = int(
                (
                    await db.execute(
                        select(func.count(PullRequestEvent.id)).where(
                            PullRequestEvent.project_repo_id.in_(repo_ids),
                            PullRequestEvent.merged_at >= window_start_dt,
                        )
                    )
                ).scalar_one()
                or 0
            )

        milestones_reached = int(
            (
                await db.execute(
                    select(func.count(ProjectMilestone.id)).where(
                        ProjectMilestone.project_id.in_(proj_ids),
                        ProjectMilestone.reached_at >= window_start_dt,
                    )
                )
            ).scalar_one()
            or 0
        )

    goals_completed = int(
        (
            await db.execute(
                select(func.count(Goal.id)).where(
                    Goal.user_id == user.id,
                    Goal.status == "done",
                    Goal.period_end >= week_start,
                )
            )
        ).scalar_one()
        or 0
    )

    habit_checkins = int(
        (
            await db.execute(
                select(func.count(HabitCheckin.id))
                .join(Habit, Habit.id == HabitCheckin.habit_id)
                .where(
                    Habit.user_id == user.id,
                    HabitCheckin.checkin_date >= week_start,
                )
            )
        ).scalar_one()
        or 0
    )

    metrics: dict[str, Any] = {
        "completed_tasks": completed_tasks,
        "commits_ingested": commits_count,
        "prs_merged": prs_merged,
        "milestones_reached": milestones_reached,
        "goals_completed": goals_completed,
        "habit_checkins": habit_checkins,
        "stalled_tasks": stalled_tasks,
    }

    highlights = [
        f"Completed {completed_tasks} project task(s) and {goals_completed} personal goal(s).",
        (
            f"Synced {commits_count} commit(s), {prs_merged} merged PR(s), "
            f"and {milestones_reached} milestone(s)."
        ),
        f"Logged {habit_checkins} habit check-in(s) across the week.",
    ]
    if stalled_tasks > 0:
        highlights.append(
            f"{stalled_tasks} open task(s) have been waiting over 14 days — prioritize or close."
        )

    summary = (
        f"### Weekly Review ({week_start.isoformat()} → {week_end.isoformat()})\n\n"
        f"You shipped **{completed_tasks} task(s)** across **{len(proj_ids)} project(s)** with "
        f"**{commits_count} commit(s)** and **{prs_merged} merged PR(s)**. "
        f"On personal goals and routines, you completed **{goals_completed} goal(s)** and "
        f"recorded **{habit_checkins} habit check-in(s)**."
    )
    generated_by = "deterministic"

    if settings.gemini_api_key.strip() and await consume_ai_quota(db, user.id):
        try:
            client = genai.Client(api_key=settings.gemini_api_key.strip())
            prompt_metrics = {
                "week_start": week_start.isoformat(),
                "week_end": week_end.isoformat(),
                **metrics,
            }
            prompt = (
                "Write a crisp, encouraging weekly engineering & personal productivity "
                "retrospective for a software builder based strictly on these metrics:\n"
                f"{json.dumps(prompt_metrics)}\n"
                "Return concise Markdown in summary_markdown and 3-4 short bullet strings "
                "in highlights."
            )
            response = await client.aio.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.3,
                    response_mime_type="application/json",
                    response_schema=AIRetroPayload,
                ),
            )
            if response.text:
                parsed = AIRetroPayload.model_validate_json(response.text)
                if parsed.summary_markdown.strip():
                    summary = parsed.summary_markdown.strip()
                if parsed.highlights:
                    highlights = parsed.highlights[:5]
                generated_by = "gemini"
        except Exception as exc:
            logger.warning("Gemini weekly retrospective fallback to deterministic: %s", exc)

    existing_stmt = select(WeeklyRetrospective).where(
        WeeklyRetrospective.user_id == user.id,
        WeeklyRetrospective.week_start == week_start,
    )
    retro = (await db.execute(existing_stmt)).scalar_one_or_none()
    if retro is None:
        retro = WeeklyRetrospective(
            user_id=user.id,
            week_start=week_start,
            week_end=week_end,
            summary_markdown=summary,
            highlights_json=highlights,
            metrics_json=metrics,
            generated_by=generated_by,
        )
        db.add(retro)
    else:
        retro.week_end = week_end
        retro.summary_markdown = summary
        retro.highlights_json = highlights
        retro.metrics_json = metrics
        retro.generated_by = generated_by

    await db.commit()
    await db.refresh(retro)
    return retro
