import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.goal import Goal
from app.models.user import User
from app.schemas.common import GoalHorizon
from app.schemas.goal import (
    DailyRolloverRequest,
    DailyRolloverResponse,
    GoalCreate,
    GoalRead,
    GoalTreeNode,
    GoalUpdate,
)
from app.services.goal_rollup import compute_goal_tree

router = APIRouter(prefix="/goals", tags=["goals"])


async def _get_owned_goal_or_404(
    goal_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> Goal:
    stmt = select(Goal).where(Goal.id == goal_id, Goal.user_id == user_id)
    goal = (await db.execute(stmt)).scalar_one_or_none()
    if goal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Goal not found")
    return goal


@router.get("", response_model=list[GoalRead])
async def list_goals(
    horizon: GoalHorizon | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[GoalRead]:
    """List personal goals for the authenticated user, optionally filtered by horizon."""
    stmt = select(Goal).where(Goal.user_id == current_user.id)
    if horizon is not None:
        stmt = stmt.where(Goal.horizon == horizon)
    stmt = stmt.order_by(Goal.sort_order.asc(), Goal.period_start.asc(), Goal.created_at.asc())
    goals = (await db.execute(stmt)).scalars().all()
    return [GoalRead.model_validate(goal) for goal in goals]


@router.get("/tree", response_model=list[GoalTreeNode])
async def get_goal_tree(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[GoalTreeNode]:
    """Return the nested Yearly -> Monthly -> Weekly -> Daily goal tree with rollup %."""
    stmt = select(Goal).where(Goal.user_id == current_user.id)
    goals = list((await db.execute(stmt)).scalars().all())
    return compute_goal_tree(goals)


@router.post("", response_model=GoalRead, status_code=status.HTTP_201_CREATED)
async def create_goal(
    payload: GoalCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GoalRead:
    """Create a personal goal at any horizon (yearly, monthly, weekly, daily)."""
    if payload.parent_id is not None:
        await _get_owned_goal_or_404(payload.parent_id, current_user.id, db)

    slug = f"goal-{secrets.token_hex(5)}" if payload.is_public else None
    goal = Goal(
        user_id=current_user.id,
        parent_id=payload.parent_id,
        horizon=payload.horizon,
        period_start=payload.period_start,
        period_end=payload.period_end,
        title=payload.title,
        description=payload.description,
        metric_type=payload.metric_type,
        target_value=payload.target_value,
        current_value=payload.current_value,
        status=payload.status,
        priority=payload.priority,
        is_public=payload.is_public,
        public_slug=slug,
        sort_order=payload.sort_order,
    )
    db.add(goal)
    await db.commit()
    await db.refresh(goal)
    return GoalRead.model_validate(goal)


@router.patch("/{goal_id}", response_model=GoalRead)
async def update_goal(
    goal_id: uuid.UUID,
    payload: GoalUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GoalRead:
    """Update a personal goal's progress, status, schedule, or hierarchy."""
    goal = await _get_owned_goal_or_404(goal_id, current_user.id, db)
    updates = payload.model_dump(exclude_unset=True)

    if "parent_id" in updates and updates["parent_id"] is not None:
        next_parent_id: uuid.UUID = updates["parent_id"]
        if next_parent_id == goal.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Circular goal hierarchy is not allowed",
            )
        await _get_owned_goal_or_404(next_parent_id, current_user.id, db)

        # Prevent cycles when reparenting under a descendant
        all_stmt = select(Goal.id, Goal.parent_id).where(Goal.user_id == current_user.id)
        parent_map = {row[0]: row[1] for row in (await db.execute(all_stmt)).all()}
        cursor: uuid.UUID | None = next_parent_id
        seen: set[uuid.UUID] = set()
        while cursor is not None and cursor not in seen:
            if cursor == goal.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Circular goal hierarchy is not allowed",
                )
            seen.add(cursor)
            cursor = parent_map.get(cursor)

    next_start = updates.get("period_start", goal.period_start)
    next_end = updates.get("period_end", goal.period_end)
    if next_end < next_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="period_end must be on or after period_start",
        )

    for field, value in updates.items():
        setattr(goal, field, value)
    if (
        goal.metric_type == "numeric"
        and "current_value" in updates
        and "status" not in updates
    ):
        if goal.target_value and goal.current_value >= goal.target_value:
            goal.status = "done"
        elif goal.current_value > 0:
            goal.status = "in_progress"
        else:
            goal.status = "todo"
    if goal.is_public and not goal.public_slug:
        goal.public_slug = f"goal-{secrets.token_hex(5)}"
    await db.commit()
    await db.refresh(goal)
    return GoalRead.model_validate(goal)


@router.delete("/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_goal(
    goal_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete an owned goal and any cascaded child goals."""
    goal = await _get_owned_goal_or_404(goal_id, current_user.id, db)
    await db.delete(goal)
    await db.commit()


@router.post("/daily/rollover", response_model=DailyRolloverResponse)
async def rollover_daily_goals(
    payload: DailyRolloverRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DailyRolloverResponse:
    """Carry unfinished daily goals from one date onto a target date."""
    stmt = select(Goal).where(
        Goal.user_id == current_user.id,
        Goal.horizon == "daily",
        Goal.period_start == payload.from_date,
        Goal.status.in_(["todo", "in_progress"]),
    )
    unfinished = list((await db.execute(stmt)).scalars().all())
    created_ids: list[uuid.UUID] = []

    for old_goal in unfinished:
        old_goal.status = "rolled_over"
        new_goal = Goal(
            user_id=current_user.id,
            parent_id=old_goal.parent_id,
            horizon="daily",
            period_start=payload.to_date,
            period_end=payload.to_date,
            title=old_goal.title,
            description=old_goal.description,
            metric_type=old_goal.metric_type,
            target_value=old_goal.target_value,
            current_value=old_goal.current_value,
            status="todo",
            priority=old_goal.priority,
            is_public=old_goal.is_public,
            sort_order=old_goal.sort_order,
        )
        db.add(new_goal)
        await db.flush()
        created_ids.append(new_goal.id)

    await db.commit()
    return DailyRolloverResponse(
        rolled_over_count=len(created_ids),
        created_goal_ids=created_ids,
    )
