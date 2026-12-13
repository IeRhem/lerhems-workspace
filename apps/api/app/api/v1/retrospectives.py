from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.habit import WeeklyRetrospective
from app.models.user import User
from app.schemas.retrospective import WeeklyRetrospectiveRead
from app.services.retrospective_service import generate_weekly_retrospective

router = APIRouter(prefix="/retrospectives", tags=["retrospectives"])


@router.get("", response_model=list[WeeklyRetrospectiveRead])
async def list_weekly_retrospectives(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[WeeklyRetrospectiveRead]:
    """List weekly retrospectives for the current user (newest first)."""
    stmt = (
        select(WeeklyRetrospective)
        .where(WeeklyRetrospective.user_id == current_user.id)
        .order_by(WeeklyRetrospective.week_start.desc())
        .limit(12)
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [WeeklyRetrospectiveRead.model_validate(row) for row in rows]


@router.post("/generate", response_model=WeeklyRetrospectiveRead)
async def generate_my_weekly_retrospective(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WeeklyRetrospectiveRead:
    """Generate or refresh the current week's retrospective summary."""
    retro = await generate_weekly_retrospective(db, current_user)
    return WeeklyRetrospectiveRead.model_validate(retro)
