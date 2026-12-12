from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.schemas.auth import HealthResponse

router = APIRouter(tags=["health"])


async def run_health_check(db: AsyncSession) -> HealthResponse | JSONResponse:
    """Verify database connectivity for readiness and health endpoints."""
    try:
        await db.execute(text("SELECT 1"))
        return HealthResponse(status="ok", service="workspace-api", database="ok")
    except Exception:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "degraded", "service": "workspace-api", "database": "error"},
        )


@router.get("/health", response_model=HealthResponse)
async def health_check(db: AsyncSession = Depends(get_db)) -> HealthResponse | JSONResponse:
    """Service health probe with DB connectivity check."""
    return await run_health_check(db)
