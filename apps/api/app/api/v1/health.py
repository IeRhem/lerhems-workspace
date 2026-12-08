from fastapi import APIRouter

from app.schemas.auth import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Service health probe."""
    return HealthResponse(status="ok", service="workspace-api")
