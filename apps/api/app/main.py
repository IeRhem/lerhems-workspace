from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_v1_router
from app.core.config import settings
from app.schemas.auth import HealthResponse


def create_app() -> FastAPI:
    """Create and configure the Workspace FastAPI application."""
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )

    allowed_origins = [settings.frontend_url]
    if not settings.is_production:
        allowed_origins.extend(["http://localhost:3000", "http://127.0.0.1:3000"])

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(dict.fromkeys(allowed_origins)),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(api_v1_router)

    @application.get("/api/health", response_model=HealthResponse, tags=["health"])
    async def root_health() -> HealthResponse:
        return HealthResponse(status="ok", service="workspace-api")

    return application


app = create_app()
