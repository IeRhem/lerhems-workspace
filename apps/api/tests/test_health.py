from httpx import AsyncClient


async def test_health_endpoints(client: AsyncClient) -> None:
    root_resp = await client.get("/api/health")
    assert root_resp.status_code == 200
    assert root_resp.json() == {"status": "ok", "service": "workspace-api", "database": "ok"}

    v1_resp = await client.get("/api/v1/health")
    assert v1_resp.status_code == 200
    assert v1_resp.json() == {"status": "ok", "service": "workspace-api", "database": "ok"}


async def test_auth_me_unauthenticated(client: AsyncClient) -> None:
    resp = await client.get("/api/v1/auth/me")
    assert resp.status_code == 200
    assert resp.json() == {
        "authenticated": False,
        "user": None,
        "github_connected": False,
    }
