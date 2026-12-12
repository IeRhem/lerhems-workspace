import uuid
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.goal import Goal
from app.models.habit import Habit, HabitCheckin
from app.models.user import User
from app.schemas.habit import HabitCheckinToggleRequest, HabitCreate, HabitRead, HabitUpdate

router = APIRouter(prefix="/habits", tags=["habits"])


def _recompute_streaks(
    dates: list[date],
    cadence: str,
    reference_date: date,
) -> tuple[int, int]:
    """Compute (current_streak, longest_streak) for daily or weekly check-ins."""
    if not dates:
        return 0, 0

    unique_dates = sorted(set(dates))
    if cadence == "weekly":
        weeks = sorted({d - timedelta(days=d.weekday()) for d in unique_dates})
        longest = 1
        run = 1
        for idx in range(1, len(weeks)):
            if (weeks[idx] - weeks[idx - 1]).days == 7:
                run += 1
                longest = max(longest, run)
            else:
                run = 1

        ref_week = reference_date - timedelta(days=reference_date.weekday())
        prev_week = ref_week - timedelta(days=7)
        week_set = set(weeks)
        anchor = (
            ref_week if ref_week in week_set else (prev_week if prev_week in week_set else None)
        )
        current = 0
        while anchor is not None and anchor in week_set:
            current += 1
            anchor -= timedelta(days=7)
        return current, longest

    longest = 1
    run = 1
    for idx in range(1, len(unique_dates)):
        if (unique_dates[idx] - unique_dates[idx - 1]).days == 1:
            run += 1
            longest = max(longest, run)
        else:
            run = 1

    date_set = set(unique_dates)
    yesterday = reference_date - timedelta(days=1)
    anchor_day = (
        reference_date
        if reference_date in date_set
        else (yesterday if yesterday in date_set else None)
    )
    current = 0
    while anchor_day is not None and anchor_day in date_set:
        current += 1
        anchor_day -= timedelta(days=1)
    return current, longest


def _serialize_habit(habit: Habit) -> HabitRead:
    today = datetime.now(UTC).date()
    cutoff = today - timedelta(days=6)
    recent = sorted({c.checkin_date for c in habit.checkins if c.checkin_date >= cutoff})
    return HabitRead(
        id=habit.id,
        user_id=habit.user_id,
        goal_id=habit.goal_id,
        title=habit.title,
        cadence=habit.cadence,  # type: ignore[arg-type]
        target_per_period=habit.target_per_period,
        current_streak=habit.current_streak,
        longest_streak=habit.longest_streak,
        is_active=habit.is_active,
        created_at=habit.created_at,
        recent_dates=recent,
    )


async def _get_owned_habit_or_404(
    habit_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> Habit:
    stmt = (
        select(Habit)
        .options(selectinload(Habit.checkins))
        .execution_options(populate_existing=True)
        .where(Habit.id == habit_id, Habit.user_id == user_id)
    )
    habit = (await db.execute(stmt)).scalar_one_or_none()
    if habit is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Habit not found")
    return habit


@router.get("", response_model=list[HabitRead])
async def list_habits(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[HabitRead]:
    """List recurring habits for the authenticated user."""
    stmt = (
        select(Habit)
        .options(selectinload(Habit.checkins))
        .where(Habit.user_id == current_user.id)
        .order_by(Habit.created_at.asc())
    )
    habits = (await db.execute(stmt)).scalars().all()
    return [_serialize_habit(habit) for habit in habits]


@router.post("", response_model=HabitRead, status_code=status.HTTP_201_CREATED)
async def create_habit(
    payload: HabitCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> HabitRead:
    """Create a recurring daily or weekly habit."""
    if payload.goal_id is not None:
        goal_stmt = select(Goal.id).where(
            Goal.id == payload.goal_id,
            Goal.user_id == current_user.id,
        )
        if (await db.execute(goal_stmt)).scalar_one_or_none() is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Goal not found")

    habit = Habit(
        user_id=current_user.id,
        goal_id=payload.goal_id,
        title=payload.title,
        cadence=payload.cadence,
        target_per_period=payload.target_per_period,
    )
    db.add(habit)
    await db.commit()
    reloaded = await _get_owned_habit_or_404(habit.id, current_user.id, db)
    return _serialize_habit(reloaded)


@router.patch("/{habit_id}", response_model=HabitRead)
async def update_habit(
    habit_id: uuid.UUID,
    payload: HabitUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> HabitRead:
    """Update habit metadata or active state."""
    habit = await _get_owned_habit_or_404(habit_id, current_user.id, db)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(habit, field, value)
    all_dates = [c.checkin_date for c in habit.checkins]
    ref_day = max([datetime.now(UTC).date(), *all_dates])
    habit.current_streak, habit.longest_streak = _recompute_streaks(
        all_dates, habit.cadence, ref_day
    )
    await db.commit()
    reloaded = await _get_owned_habit_or_404(habit.id, current_user.id, db)
    return _serialize_habit(reloaded)


@router.delete("/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_habit(
    habit_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete an owned habit and its check-ins."""
    habit = await _get_owned_habit_or_404(habit_id, current_user.id, db)
    await db.delete(habit)
    await db.commit()


@router.post("/{habit_id}/check-in", response_model=HabitRead)
async def toggle_habit_checkin(
    habit_id: uuid.UUID,
    payload: HabitCheckinToggleRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> HabitRead:
    """Toggle check-in for a date and recalculate current/longest streaks."""
    habit = await _get_owned_habit_or_404(habit_id, current_user.id, db)
    existing = next(
        (c for c in habit.checkins if c.checkin_date == payload.checkin_date),
        None,
    )
    if existing is not None:
        await db.delete(existing)
        await db.flush()
    else:
        db.add(HabitCheckin(habit_id=habit.id, checkin_date=payload.checkin_date))
        await db.flush()

    db.expire(habit, ["checkins"])
    reloaded = await _get_owned_habit_or_404(habit.id, current_user.id, db)
    all_dates = [c.checkin_date for c in reloaded.checkins]
    ref_day = max([datetime.now(UTC).date(), payload.checkin_date])
    current_streak, longest_streak = _recompute_streaks(all_dates, reloaded.cadence, ref_day)
    reloaded.current_streak = current_streak
    reloaded.longest_streak = max(longest_streak, current_streak)
    await db.commit()
    final = await _get_owned_habit_or_404(habit.id, current_user.id, db)
    return _serialize_habit(final)
