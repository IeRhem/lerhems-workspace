from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decrypt_secret, encrypt_secret
from app.models.user import GitHubInstallation
from app.services.github_client import (
    pack_github_tokens,
    refresh_github_access_token,
    unpack_github_tokens,
)

RefreshTokenFn = Callable[[str], Awaitable[dict[str, Any]]]


async def refresh_and_save_token(
    installation: GitHubInstallation,
    refresh_token: str,
    db: AsyncSession,
    *,
    refresh_fn: RefreshTokenFn | None = None,
) -> tuple[str, str | None]:
    """Refresh an expired GitHub token and persist the rotated credentials."""
    fn = refresh_fn or refresh_github_access_token
    try:
        tokens = await fn(refresh_token)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="GitHub access token expired. Please reconnect GitHub.",
        ) from exc

    new_access = str(tokens["access_token"])
    new_refresh = str(tokens["refresh_token"]) if tokens.get("refresh_token") else None
    expires_in = tokens.get("expires_in")
    installation.encrypted_access_token = encrypt_secret(
        pack_github_tokens(new_access, new_refresh)
    )
    installation.token_expires_at = (
        datetime.now(UTC) + timedelta(seconds=int(expires_in))
        if expires_in is not None
        else None
    )
    await db.commit()
    return new_access, new_refresh


async def resolve_github_access_token(
    installation: GitHubInstallation,
    db: AsyncSession,
    *,
    refresh_fn: RefreshTokenFn | None = None,
) -> tuple[str, str | None]:
    """Decrypt the stored GitHub token and refresh proactively if near expiry."""
    raw_secret = decrypt_secret(installation.encrypted_access_token)
    access_token, refresh_token = unpack_github_tokens(raw_secret)
    expires_at = installation.token_expires_at
    if expires_at is not None:
        normalized_expiry = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=UTC)
        if datetime.now(UTC) + timedelta(seconds=60) >= normalized_expiry and refresh_token:
            return await refresh_and_save_token(
                installation,
                refresh_token,
                db,
                refresh_fn=refresh_fn,
            )
    return access_token, refresh_token
