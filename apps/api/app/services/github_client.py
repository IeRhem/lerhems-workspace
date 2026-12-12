import logging
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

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


def pack_github_tokens(access_token: str, refresh_token: str | None = None) -> str:
    """Serialize GitHub OAuth tokens into a single secret string."""
    import json

    if not refresh_token:
        return access_token
    return json.dumps({"access_token": access_token, "refresh_token": refresh_token})


def unpack_github_tokens(raw_value: str) -> tuple[str, str | None]:
    """Extract (access_token, refresh_token) from stored encrypted payload."""
    import json

    stripped = raw_value.strip()
    if stripped.startswith("{"):
        try:
            payload = json.loads(stripped)
            if isinstance(payload, dict) and payload.get("access_token"):
                refresh = payload.get("refresh_token")
                return str(payload["access_token"]), str(refresh) if refresh else None
        except ValueError:
            pass
    return raw_value, None


async def exchange_code_for_tokens(code: str) -> dict[str, Any]:
    """Exchange a GitHub OAuth authorization code for token metadata."""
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
    return {
        "access_token": str(token),
        "refresh_token": str(payload["refresh_token"]) if payload.get("refresh_token") else None,
        "expires_in": int(payload["expires_in"]) if payload.get("expires_in") is not None else None,
    }


async def exchange_code_for_token(code: str) -> str:
    """Exchange a GitHub OAuth authorization code for an access token."""
    tokens = await exchange_code_for_tokens(code)
    return str(tokens["access_token"])


async def refresh_github_access_token(refresh_token: str) -> dict[str, Any]:
    """Refresh a GitHub App user-to-server access token using a refresh token."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(
            GITHUB_TOKEN_URL,
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.github_client_id,
                "client_secret": settings.github_client_secret,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            },
        )
        response.raise_for_status()
        payload = response.json()

    token = payload.get("access_token")
    if not token:
        error_desc = payload.get("error_description") or payload.get("error") or "Refresh failed"
        raise ValueError(f"GitHub token refresh failed: {error_desc}")
    return {
        "access_token": str(token),
        "refresh_token": (
            str(payload["refresh_token"]) if payload.get("refresh_token") else refresh_token
        ),
        "expires_in": int(payload["expires_in"]) if payload.get("expires_in") is not None else None,
    }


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


def _merge_repo_items(merged: dict[int, dict[str, Any]], items: Any) -> None:
    if not isinstance(items, list):
        return
    for repo in items:
        if isinstance(repo, dict) and "id" in repo:
            merged.setdefault(int(repo["id"]), repo)


async def list_user_repos(
    access_token: str,
    username: str | None = None,
    per_page: int = 100,
) -> list[dict[str, Any]]:
    """List repositories accessible to the authenticated user."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    merged: dict[int, dict[str, Any]] = {}
    async with httpx.AsyncClient(timeout=20.0) as client:
        for page in range(1, 4):
            resp = await client.get(
                f"{GITHUB_API_BASE}/user/repos",
                headers=headers,
                params={
                    "affiliation": "owner,collaborator,organization_member",
                    "sort": "updated",
                    "per_page": per_page,
                    "page": page,
                },
            )
            resp.raise_for_status()
            page_items = resp.json()
            _merge_repo_items(merged, page_items)
            if not isinstance(page_items, list) or len(page_items) < per_page:
                break

        if username:
            try:
                public_resp = await client.get(
                    f"{GITHUB_API_BASE}/users/{username}/repos",
                    headers=headers,
                    params={"sort": "updated", "per_page": per_page},
                )
                if public_resp.is_success:
                    _merge_repo_items(merged, public_resp.json())
            except httpx.HTTPError:
                pass

        try:
            inst_resp = await client.get(
                f"{GITHUB_API_BASE}/user/installations",
                headers=headers,
                params={"per_page": 20},
            )
            if inst_resp.is_success:
                installations = inst_resp.json().get("installations")
                if isinstance(installations, list):
                    for installation in installations[:5]:
                        inst_id = (
                            installation.get("id") if isinstance(installation, dict) else None
                        )
                        if not inst_id:
                            continue
                        try:
                            inst_repos_resp = await client.get(
                                f"{GITHUB_API_BASE}/user/installations/{inst_id}/repositories",
                                headers=headers,
                                params={"per_page": per_page},
                            )
                            if inst_repos_resp.is_success:
                                _merge_repo_items(
                                    merged, inst_repos_resp.json().get("repositories")
                                )
                        except httpx.HTTPError:
                            continue
        except httpx.HTTPError:
            pass

    return sorted(
        merged.values(),
        key=lambda repo: str(repo.get("updated_at") or ""),
        reverse=True,
    )


def _warn_if_rate_limited(resp: httpx.Response, endpoint: str) -> None:
    remaining_raw = resp.headers.get("X-RateLimit-Remaining")
    if remaining_raw and remaining_raw.isdigit() and int(remaining_raw) < 50:
        logger.warning(
            "GitHub API rate limit low (%s remaining) on %s",
            remaining_raw,
            endpoint,
        )


async def list_repo_commits(
    access_token: str,
    full_name: str,
    branch: str | None = None,
    per_page: int = 100,
    max_pages: int | None = None,
    since: datetime | None = None,
) -> list[dict[str, Any]]:
    """Fetch branch commit history (newest first), paginating until exhausted or ``max_pages``."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    params: dict[str, Any] = {"per_page": per_page}
    if branch:
        params["sha"] = branch
    if since is not None:
        normalized_since = since if since.tzinfo else since.replace(tzinfo=UTC)
        params["since"] = normalized_since.astimezone(UTC).isoformat().replace("+00:00", "Z")

    async with httpx.AsyncClient(timeout=20.0) as client:
        raw_commits: list[dict[str, Any]] = []
        page = 1
        while max_pages is None or page <= max(1, max_pages):
            resp = await client.get(
                f"{GITHUB_API_BASE}/repos/{full_name}/commits",
                headers=headers,
                params={**params, "page": page},
            )
            _warn_if_rate_limited(resp, f"/repos/{full_name}/commits")
            if resp.status_code == 409:
                # Empty repository: GitHub returns 409 Conflict.
                break
            resp.raise_for_status()
            page_items = resp.json()
            if not isinstance(page_items, list):
                break
            raw_commits.extend(page_items)
            if len(page_items) < per_page:
                break
            page += 1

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
                    "additions": None,
                    "deletions": None,
                    "parent_count": len(item.get("parents") or []),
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
                return {
                    "files_changed": [],
                    "additions": None,
                    "deletions": None,
                    "parent_count": None,
                }
            data = resp.json()
    except httpx.HTTPError:
        return {
            "files_changed": [],
            "additions": None,
            "deletions": None,
            "parent_count": None,
        }

    files = [
        str(file_entry["filename"])
        for file_entry in (data.get("files") or [])
        if file_entry.get("filename")
    ]
    raw_stats = data.get("stats")
    additions: int | None = None
    deletions: int | None = None
    if isinstance(raw_stats, dict):
        if raw_stats.get("additions") is not None:
            additions = int(raw_stats["additions"])
        if raw_stats.get("deletions") is not None:
            deletions = int(raw_stats["deletions"])
    raw_parents = data.get("parents")
    parent_count = len(raw_parents) if isinstance(raw_parents, list) else None
    return {
        "files_changed": files,
        "additions": additions,
        "deletions": deletions,
        "parent_count": parent_count,
    }


async def create_repo_webhook(
    access_token: str,
    full_name: str,
    webhook_url: str,
    secret: str,
) -> int | None:
    """Attempt to register a repository webhook via GitHub API; return hook ID on success."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    body = {
        "name": "web",
        "active": True,
        "events": ["push", "pull_request", "issues"],
        "config": {
            "url": webhook_url,
            "content_type": "json",
            "secret": secret,
            "insecure_ssl": "0",
        },
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{GITHUB_API_BASE}/repos/{full_name}/hooks",
                headers=headers,
                json=body,
            )
            if resp.status_code in {200, 201}:
                data = resp.json()
                hook_id = data.get("id")
                return int(hook_id) if hook_id is not None else None
            logger.info(
                "GitHub webhook auto-registration returned %s for %s",
                resp.status_code,
                full_name,
            )
    except httpx.HTTPError as exc:
        logger.warning("GitHub webhook auto-registration failed for %s: %s", full_name, exc)
    return None


async def list_repo_pull_requests(
    access_token: str,
    full_name: str,
    per_page: int = 50,
) -> list[dict[str, Any]]:
    """Fetch recent pull requests for a repository."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            f"{GITHUB_API_BASE}/repos/{full_name}/pulls",
            headers=headers,
            params={"state": "all", "sort": "updated", "direction": "desc", "per_page": per_page},
        )
        _warn_if_rate_limited(resp, f"/repos/{full_name}/pulls")
        resp.raise_for_status()
        items = resp.json()
        return items if isinstance(items, list) else []


async def list_repo_issues(
    access_token: str,
    full_name: str,
    per_page: int = 50,
) -> list[dict[str, Any]]:
    """Fetch open repository issues (filtering out pull requests)."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/vnd.github+json",
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            f"{GITHUB_API_BASE}/repos/{full_name}/issues",
            headers=headers,
            params={"state": "open", "per_page": per_page},
        )
        _warn_if_rate_limited(resp, f"/repos/{full_name}/issues")
        resp.raise_for_status()
        items = resp.json()
        if not isinstance(items, list):
            return []
        return [item for item in items if isinstance(item, dict) and "pull_request" not in item]
