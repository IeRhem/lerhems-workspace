import logging
import time
import uuid
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.health import run_health_check
from app.api.v1.router import api_v1_router
from app.core.config import settings
from app.core.database import get_db
from app.core.logging import configure_logging, request_id_ctx
from app.schemas.auth import HealthResponse

configure_logging()
request_logger = logging.getLogger("workspace.http")

_STATE_CHANGING_METHODS = {"POST", "PATCH", "PUT", "DELETE"}
_CSRF_EXEMPT_PREFIXES = ("/api/v1/webhooks", "/api/v1/internal")


def _extract_origin(header_value: str) -> str | None:
    parsed = urlsplit(header_value.strip())
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
    return None


def create_app() -> FastAPI:
    """Create and configure the Workspace FastAPI application."""
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )

    allowed_origins = [settings.frontend_url.rstrip("/")]
    if not settings.is_production:
        allowed_origins.extend(["http://localhost:3000", "http://127.0.0.1:3000"])
    allowed_origin_set = {
        origin
        for raw in allowed_origins
        if (origin := _extract_origin(raw)) is not None
    }

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(dict.fromkeys(allowed_origins)),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Requested-With", "X-Request-ID"],
    )

    @application.middleware("http")
    async def request_context_and_csrf_middleware(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:16]
        token = request_id_ctx.set(req_id)
        start = time.perf_counter()

        try:
            # CSRF Origin verification for cookie-authenticated mutations
            if (
                request.method in _STATE_CHANGING_METHODS
                and not request.url.path.startswith(_CSRF_EXEMPT_PREFIXES)
                and not request.headers.get("Authorization", "").lower().startswith("bearer ")
                and settings.session_cookie_name in request.cookies
            ):
                origin_hdr = request.headers.get("Origin")
                referer_hdr = request.headers.get("Referer")
                source_origin = (
                    _extract_origin(origin_hdr)
                    if origin_hdr
                    else (_extract_origin(referer_hdr) if referer_hdr else None)
                )
                if source_origin is not None:
                    if source_origin not in allowed_origin_set:
                        return JSONResponse(
                            status_code=status.HTTP_403_FORBIDDEN,
                            content={"detail": "CSRF origin validation failed"},
                            headers={"X-Request-ID": req_id},
                        )
                elif settings.is_production:
                    return JSONResponse(
                        status_code=status.HTTP_403_FORBIDDEN,
                        content={"detail": "Missing Origin header for authenticated mutation"},
                        headers={"X-Request-ID": req_id},
                    )

            response = await call_next(request)
            duration_ms = round((time.perf_counter() - start) * 1000, 2)
            response.headers["X-Request-ID"] = req_id
            request_logger.info(
                "%s %s -> %s (%.2fms)",
                request.method,
                request.url.path,
                response.status_code,
                duration_ms,
            )
            return response
        finally:
            request_id_ctx.reset(token)

    application.include_router(api_v1_router)

    @application.get("/api/health", response_model=HealthResponse, tags=["health"])
    async def root_health(db: AsyncSession = Depends(get_db)) -> HealthResponse | JSONResponse:
        return await run_health_check(db)

    return application


app = create_app()
