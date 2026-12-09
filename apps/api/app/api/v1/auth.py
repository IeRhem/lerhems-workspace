import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    encrypt_secret,
    generate_session_token,
    get_current_user,
    get_optional_user,
    hash_token,
)
from app.models.user import GitHubInstallation, Session, User
from app.schemas.auth import (
    AuthStatusResponse,
    IntegrationStatusResponse,
    UserPreferencesUpdate,
    UserRead,
)
from app.services.github_client import (
    build_github_login_url,
    exchange_code_for_tokens,
    get_authenticated_user,
    pack_github_tokens,
)

router = APIRouter(prefix="/auth", tags=["auth"])
OAUTH_STATE_COOKIE = "workspace_oauth_state"


@router.get("/github/login")
async def github_login() -> RedirectResponse:
    """Initiate GitHub OAuth login flow."""
    if not settings.github_client_id or not settings.github_client_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.",
        )
    state = secrets.token_urlsafe(24)
    redirect_url = build_github_login_url(state)
    response = RedirectResponse(url=redirect_url, status_code=status.HTTP_302_FOUND)
    response.set_cookie(
        key=OAUTH_STATE_COOKIE,
        value=state,
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
        max_age=600,
    )
    return response


@router.get("/github/callback")
async def github_callback(
    request: Request,
    code: str = Query(...),
    state: str = Query(...),
    db: AsyncSession = Depends(get_db),
) -> RedirectResponse:
    """Complete GitHub OAuth callback, create session, and redirect to frontend."""
    expected_state = request.cookies.get(OAUTH_STATE_COOKIE)
    if not expected_state or not secrets.compare_digest(expected_state, state):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid OAuth state parameter",
        )

    tokens = await exchange_code_for_tokens(code)
    access_token = str(tokens["access_token"])
    refresh_token = tokens.get("refresh_token")
    expires_in = tokens.get("expires_in")
    token_expires_at = (
        datetime.now(UTC) + timedelta(seconds=int(expires_in))
        if expires_in is not None
        else None
    )
    gh_user = await get_authenticated_user(access_token)
    github_id = int(gh_user["id"])
    username = str(gh_user["login"])

    user_stmt = select(User).where(User.github_id == github_id)
    user = (await db.execute(user_stmt)).scalar_one_or_none()
    if user is None:
        user = User(
            github_id=github_id,
            username=username,
            email=gh_user.get("email"),
            avatar_url=gh_user.get("avatar_url"),
        )
        db.add(user)
        await db.flush()
    else:
        user.username = username
        user.email = gh_user.get("email") or user.email
        user.avatar_url = gh_user.get("avatar_url") or user.avatar_url

    inst_stmt = select(GitHubInstallation).where(
        GitHubInstallation.user_id == user.id,
        GitHubInstallation.account_login == username,
    )
    installation = (await db.execute(inst_stmt)).scalar_one_or_none()
    encrypted_token = encrypt_secret(
        pack_github_tokens(
            access_token,
            str(refresh_token) if refresh_token else None,
        )
    )
    if installation is None:
        installation = GitHubInstallation(
            user_id=user.id,
            account_login=username,
            encrypted_access_token=encrypted_token,
            token_expires_at=token_expires_at,
        )
        db.add(installation)
    else:
        installation.encrypted_access_token = encrypted_token
        installation.token_expires_at = token_expires_at

    raw_session_token = generate_session_token()
    session_row = Session(
        user_id=user.id,
        token_hash=hash_token(raw_session_token),
        expires_at=datetime.now(UTC) + timedelta(days=settings.session_ttl_days),
    )
    db.add(session_row)
    await db.commit()

    response = RedirectResponse(url=settings.frontend_url, status_code=status.HTTP_302_FOUND)
    response.delete_cookie(OAUTH_STATE_COOKIE)
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_session_token,
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
        max_age=settings.session_ttl_days * 86400,
    )
    return response


@router.get("/me", response_model=AuthStatusResponse)
async def get_auth_status(
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> AuthStatusResponse:
    """Return current authentication state and user profile if signed in."""
    if user is None:
        return AuthStatusResponse(authenticated=False, user=None, github_connected=False)

    inst_stmt = select(GitHubInstallation.id).where(GitHubInstallation.user_id == user.id).limit(1)
    has_github = (await db.execute(inst_stmt)).scalar_one_or_none() is not None
    return AuthStatusResponse(
        authenticated=True,
        user=UserRead.model_validate(user),
        github_connected=has_github,
    )


@router.patch("/me", response_model=UserRead)
async def update_my_preferences(
    payload: UserPreferencesUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    """Update theme and AI auto-approve preferences for the current user."""
    if payload.theme is not None:
        current_user.theme = payload.theme
    if payload.clear_auto_approve:
        current_user.ai_auto_approve_threshold = None
    elif payload.ai_auto_approve_threshold is not None:
        current_user.ai_auto_approve_threshold = payload.ai_auto_approve_threshold
    await db.commit()
    await db.refresh(current_user)
    return UserRead.model_validate(current_user)


@router.get("/integrations", response_model=IntegrationStatusResponse)
async def get_integration_status(
    current_user: User = Depends(get_current_user),
) -> IntegrationStatusResponse:
    """Return non-sensitive readiness flags for GitHub, Gemini, and webhooks."""
    _ = current_user
    return IntegrationStatusResponse(
        github_oauth_configured=bool(settings.github_client_id and settings.github_client_secret),
        gemini_configured=bool(settings.gemini_api_key),
        webhook_secret_configured=bool(settings.github_webhook_secret),
        webhook_url=f"{settings.frontend_url.rstrip('/')}/api/v1/webhooks/github",
        gemini_model=settings.gemini_model,
    )


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Invalidate the current session cookie."""
    raw_token = request.cookies.get(settings.session_cookie_name)
    if raw_token:
        await db.execute(delete(Session).where(Session.token_hash == hash_token(raw_token)))
        await db.commit()
    response.delete_cookie(settings.session_cookie_name)
    return {"ok": True}
