import asyncio
import logging
import time
from collections import defaultdict
from collections.abc import Callable, Coroutine
from typing import Any

import httpx
from fastapi import HTTPException, Request, status

from app.core.config import settings

logger = logging.getLogger(__name__)

# In-memory fallback store: key -> (window_bucket, count)
_MEMORY_WINDOWS: dict[str, tuple[int, int]] = defaultdict(lambda: (0, 0))
_MEMORY_LOCK = asyncio.Lock()


def reset_rate_limiter() -> None:
    """Clear in-memory rate limit buckets (intended for test isolation)."""
    _MEMORY_WINDOWS.clear()


async def check_rate_limit(key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    """Check and increment a fixed-window rate limit counter.

    Uses Upstash Redis REST pipeline when configured, falling back to in-memory counters.
    Returns ``(allowed, retry_after_seconds)``.
    """
    now = int(time.time())
    bucket = now // max(1, window_seconds)
    retry_after = max(1, (bucket + 1) * window_seconds - now)
    bucket_key = f"rl:{key}:{bucket}"

    if settings.upstash_redis_rest_url.strip() and settings.upstash_redis_rest_token.strip():
        base_url = settings.upstash_redis_rest_url.strip().rstrip("/")
        headers = {
            "Authorization": f"Bearer {settings.upstash_redis_rest_token.strip()}",
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.post(
                    f"{base_url}/pipeline",
                    headers=headers,
                    json=[
                        ["INCR", bucket_key],
                        ["EXPIRE", bucket_key, str(window_seconds + 5)],
                    ],
                )
                if resp.is_success:
                    items = resp.json()
                    if isinstance(items, list) and items and isinstance(items[0], dict):
                        count = int(items[0].get("result", 1))
                        return count <= limit, retry_after
        except httpx.HTTPError as exc:
            logger.warning("Upstash Redis rate limit check failed, using memory fallback: %s", exc)

    async with _MEMORY_LOCK:
        stored_bucket, count = _MEMORY_WINDOWS.get(key, (bucket, 0))
        if stored_bucket != bucket:
            count = 0
        next_count = count + 1
        _MEMORY_WINDOWS[key] = (bucket, next_count)
        return next_count <= limit, retry_after


def _extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
    if forwarded:
        return forwarded
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def rate_limit_dependency(
    scope: str,
    limit: int,
    window_seconds: int,
    *,
    by_user: bool = False,
) -> Callable[..., Coroutine[Any, Any, None]]:
    """Build a FastAPI dependency that enforces rate limits per IP or session/token."""

    async def _limiter(request: Request) -> None:
        identifier = _extract_client_ip(request)
        if by_user:
            cookie_val = request.cookies.get(settings.session_cookie_name)
            auth_val = request.headers.get("Authorization", "")
            token_hint = cookie_val or auth_val
            if token_hint:
                identifier = f"tok:{hash(token_hint)}"
        allowed, retry_after = await check_rate_limit(
            key=f"{scope}:{identifier}",
            limit=limit,
            window_seconds=window_seconds,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please try again shortly.",
                headers={"Retry-After": str(retry_after)},
            )

    return _limiter
