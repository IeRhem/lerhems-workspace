import logging
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit_dependency
from app.core.security import (
    encrypt_secret,
    generate_session_token,
    get_current_user,
    get_optional_user,
    hash_token,
)
from app.models.goal import Goal
from app.models.project import Project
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

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])
OAUTH_STATE_COOKIE = "workspace_oauth_state"

_ALLOWED_AUTH_ERRORS = {
    "access_denied",
    "invalid_state",
    "oauth_failed",
    "oauth_not_configured",
}


def _redirect_auth_error(error_code: str) -> RedirectResponse:
    safe_code = error_code if error_code in _ALLOWED_AUTH_ERRORS else "oauth_failed"
    query = urlencode({"auth_error": safe_code})
    target = f"{settings.frontend_url.rstrip('/')}/?{query}"
    response = RedirectResponse(url=target, status_code=status.HTTP_302_FOUND)
    response.delete_cookie(OAUTH_STATE_COOKIE)
    return response


@router.get(
    "/github/login",
    dependencies=[Depends(rate_limit_dependency("auth_login", limit=20, window_seconds=60))],
)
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
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    error_description: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> RedirectResponse:
    """Complete GitHub OAuth callback, create session, and redirect to frontend."""
    if error:
        logger.info("GitHub OAuth returned error=%s (%s)", error, error_description or "")
        return _redirect_auth_error("access_denied" if error == "access_denied" else "oauth_failed")

    expected_state = request.cookies.get(OAUTH_STATE_COOKIE)
    if not expected_state or not state or not secrets.compare_digest(expected_state, state):
        return _redirect_auth_error("invalid_state")

    if not code:
        return _redirect_auth_error("oauth_failed")

    try:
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
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        logger.warning("GitHub OAuth callback exchange failed: %s", exc)
        return _redirect_auth_error("oauth_failed")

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

    # Prune expired sessions for this user before issuing a new session
    now = datetime.now(UTC)
    await db.execute(
        delete(Session).where(Session.user_id == user.id, Session.expires_at <= now)
    )

    raw_session_token = generate_session_token()
    session_row = Session(
        user_id=user.id,
        token_hash=hash_token(raw_session_token),
        expires_at=now + timedelta(days=settings.session_ttl_days),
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
    if payload.overdue_reminders_enabled is not None:
        current_user.overdue_reminders_enabled = payload.overdue_reminders_enabled
    if payload.weekly_digest_enabled is not None:
        current_user.weekly_digest_enabled = payload.weekly_digest_enabled
    if payload.onboarding_completed is not None:
        current_user.onboarding_completed = payload.onboarding_completed
    await db.commit()
    await db.refresh(current_user)
    return UserRead.model_validate(current_user)


@router.delete("/me")
async def delete_my_account(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Permanently delete the authenticated user and all owned data."""
    await db.delete(current_user)
    await db.commit()
    response.delete_cookie(settings.session_cookie_name)
    return {"ok": True}


@router.get("/export")
async def export_my_data(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Export all user-owned projects, tasks, milestones, and goals (without tokens/secrets)."""
    projects_stmt = (
        select(Project)
        .options(
            selectinload(Project.repos),
            selectinload(Project.tasks),
            selectinload(Project.milestones),
        )
        .where(Project.user_id == current_user.id)
        .order_by(Project.created_at.asc())
    )
    projects = list((await db.execute(projects_stmt)).scalars().all())

    goals_stmt = (
        select(Goal).where(Goal.user_id == current_user.id).order_by(Goal.created_at.asc())
    )
    goals = list((await db.execute(goals_stmt)).scalars().all())

    return {
        "exported_at": datetime.now(UTC).isoformat(),
        "user": {
            "id": str(current_user.id),
            "github_id": current_user.github_id,
            "username": current_user.username,
            "email": current_user.email,
            "theme": current_user.theme,
            "ai_auto_approve_threshold": current_user.ai_auto_approve_threshold,
            "overdue_reminders_enabled": current_user.overdue_reminders_enabled,
            "weekly_digest_enabled": current_user.weekly_digest_enabled,
            "onboarding_completed": current_user.onboarding_completed,
            "created_at": current_user.created_at.isoformat(),
        },
        "projects": [
            {
                "id": str(project.id),
                "name": project.name,
                "key_prefix": project.key_prefix,
                "description": project.description,
                "accent_color": project.accent_color,
                "status": project.status,
                "is_public": project.is_public,
                "public_slug": project.public_slug,
                "created_at": project.created_at.isoformat(),
                "repos": [
                    {
                        "id": str(repo.id),
                        "github_repo_id": repo.github_repo_id,
                        "full_name": repo.full_name,
                        "default_branch": repo.default_branch,
                        "last_synced_at": (
                            repo.last_synced_at.isoformat() if repo.last_synced_at else None
                        ),
                    }
                    for repo in project.repos
                ],
                "milestones": [
                    {
                        "id": str(ms.id),
                        "title": ms.title,
                        "description": ms.description,
                        "source": ms.source,
                        "reached_at": ms.reached_at.isoformat() if ms.reached_at else None,
                    }
                    for ms in project.milestones
                ],
                "tasks": [
                    {
                        "id": str(task.id),
                        "task_key": task.task_key,
                        "title": task.title,
                        "description": task.description,
                        "status": task.status,
                        "priority": task.priority,
                        "due_date": task.due_date.isoformat() if task.due_date else None,
                        "scheduled_start": (
                            task.scheduled_start.isoformat() if task.scheduled_start else None
                        ),
                        "scheduled_end": (
                            task.scheduled_end.isoformat() if task.scheduled_end else None
                        ),
                        "completion_source": task.completion_source,
                        "completed_at": (
                            task.completed_at.isoformat() if task.completed_at else None
                        ),
                        "created_at": task.created_at.isoformat(),
                    }
                    for task in project.tasks
                ],
            }
            for project in projects
        ],
        "goals": [
            {
                "id": str(goal.id),
                "parent_id": str(goal.parent_id) if goal.parent_id else None,
                "horizon": goal.horizon,
                "period_start": goal.period_start.isoformat(),
                "period_end": goal.period_end.isoformat(),
                "title": goal.title,
                "description": goal.description,
                "metric_type": goal.metric_type,
                "target_value": goal.target_value,
                "current_value": goal.current_value,
                "status": goal.status,
                "priority": goal.priority,
                "is_public": goal.is_public,
                "public_slug": goal.public_slug,
                "created_at": goal.created_at.isoformat(),
            }
            for goal in goals
        ],
    }


@router.get("/integrations", response_model=IntegrationStatusResponse)
async def get_integration_status(
    current_user: User = Depends(get_current_user),
) -> IntegrationStatusResponse:
    """Return non-sensitive readiness flags for GitHub, Gemini, and webhooks."""
    _ = current_user
    app_slug = settings.github_app_slug.strip()
    upstash_configured = bool(
        settings.upstash_redis_rest_url.strip() and settings.upstash_redis_rest_token.strip()
    )
    qstash_configured = bool(
        settings.qstash_token.strip() and settings.qstash_callback_base_url.strip()
    )
    return IntegrationStatusResponse(
        github_oauth_configured=bool(settings.github_client_id and settings.github_client_secret),
        gemini_configured=bool(settings.gemini_api_key),
        webhook_secret_configured=bool(settings.github_webhook_secret),
        webhook_url=f"{settings.frontend_url.rstrip('/')}/api/v1/webhooks/github",
        gemini_model=settings.gemini_model,
        github_app_install_url=(
            f"https://github.com/apps/{app_slug}/installations/new" if app_slug else None
        ),
        qstash_configured=qstash_configured,
        rate_limit_backend="upstash" if upstash_configured else "memory",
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


@router.post("/logout-all")
async def logout_all_sessions(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Revoke all active sessions for the current user across every device."""
    result = await db.execute(delete(Session).where(Session.user_id == current_user.id))
    await db.commit()
    response.delete_cookie(settings.session_cookie_name)
    return {"ok": True, "revoked_sessions": int(result.rowcount or 0)}
