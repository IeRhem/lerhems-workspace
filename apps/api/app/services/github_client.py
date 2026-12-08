from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

import httpx

from app.core.config import settings

GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize"
GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token"
GITHUB_API_BASE = "https://api.github.com"


def build_github_login_url(state: str) -> str:
    """Build the GitHub OAuth authorization redirect URL."""
    params = {
        "client_id": settings.github_client_id,
        "redirect_uri": settings.github_oauth_redirect_uri,
        "scope": "read:user user:email repo",
        "state": state,
    }
    return f"{GITHUB_AUTHORIZE_URL}?{urlencode(params)}"


async def exchange_code_for_token(code: str) -> str:
    """Exchange a GitHub OAuth authorization code for an access token."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(
            GITHUB_TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.github_client_id,
                "client_secret": settings.github_client_secret,
                "code": code,
                "redirect_uri": settings.github_oauth_redirect_uri,
            },
        )
        response.raise_for_status()
        payload = response.json()

    token = payload.get("access_token")
    if not token:
        error_desc = payload.get("error_description") or payload.get("error") or "OAuth failure"
        raise ValueError(f"GitHub token exchange failed: {error_desc}")
    return str(token)


async def get_authenticated_user(access_token: str) -> dict[str, Any]:
    """Fetch the authenticated GitHub user profile and primary email."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        user_resp = await client.get(f"{GITHUB_API_BASE}/user", headers=headers)
        user_resp.raise_for_status()
        user_data: dict[str, Any] = user_resp.json()

        if not user_data.get("email"):
            emails_resp = await client.get(f"{GITHUB_API_BASE}/user/emails", headers=headers)
            if emails_resp.status_code == 200:
                for entry in emails_resp.json():
                    if entry.get("primary") and entry.get("verified"):
                        user_data["email"] = entry.get("email")
                        break

    return user_data


async def list_user_repos(access_token: str, per_page: int = 50) -> list[dict[str, Any]]:
    """List repositories accessible to the authenticated user."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            f"{GITHUB_API_BASE}/user/repos",
            headers=headers,
            params={"sort": "updated", "per_page": per_page},
        )
        resp.raise_for_status()
        return list(resp.json())


async def list_repo_commits(
    access_token: str,
    full_name: str,
    branch: str | None = None,
    per_page: int = 20,
) -> list[dict[str, Any]]:
    """Fetch recent commits for a repository, enriched with changed files when available."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    params: dict[str, Any] = {"per_page": per_page}
    if branch:
        params["sha"] = branch

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            f"{GITHUB_API_BASE}/repos/{full_name}/commits",
            headers=headers,
            params=params,
        )
        resp.raise_for_status()
        raw_commits = list(resp.json())

        normalized: list[dict[str, Any]] = []
        for item in raw_commits:
            sha = item["sha"]
            commit_obj = item.get("commit", {})
            author_obj = commit_obj.get("author") or {}
            committed_raw = author_obj.get("date")
            committed_at = (
                datetime.fromisoformat(committed_raw.replace("Z", "+00:00"))
                if committed_raw
                else datetime.now(UTC)
            )
            normalized.append(
                {
                    "sha": sha,
                    "message": commit_obj.get("message", ""),
                    "author_name": author_obj.get("name")
                    or (item.get("author") or {}).get("login")
                    or "unknown",
                    "branch": branch,
                    "html_url": item.get("html_url", ""),
                    "files_changed": [],
                    "additions": 0,
                    "deletions": 0,
                    "committed_at": committed_at,
                }
            )
        return normalized


async def get_commit_detail(access_token: str, full_name: str, sha: str) -> dict[str, Any]:
    """Fetch changed file paths and diff line stats for a single commit."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                f"{GITHUB_API_BASE}/repos/{full_name}/commits/{sha}",
                headers=headers,
            )
            if resp.status_code != 200:
                return {"files_changed": [], "additions": 0, "deletions": 0}
            data = resp.json()
    except httpx.HTTPError:
        return {"files_changed": [], "additions": 0, "deletions": 0}

    files = [
        str(file_entry["filename"])
        for file_entry in (data.get("files") or [])
        if file_entry.get("filename")
    ]
    stats = data.get("stats") or {}
    return {
        "files_changed": files,
        "additions": int(stats.get("additions") or 0),
        "deletions": int(stats.get("deletions") or 0),
    }
