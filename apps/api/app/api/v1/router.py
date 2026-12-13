from fastapi import APIRouter

from app.api.v1 import (
    auth,
    dashboard,
    goals,
    habits,
    health,
    internal,
    notifications,
    projects,
    public,
    retrospectives,
    search,
    tasks,
    webhooks,
)

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(health.router)
api_v1_router.include_router(auth.router)
api_v1_router.include_router(projects.router)
api_v1_router.include_router(tasks.router)
api_v1_router.include_router(goals.router)
api_v1_router.include_router(habits.router)
api_v1_router.include_router(retrospectives.router)
api_v1_router.include_router(dashboard.router)
api_v1_router.include_router(search.router)
api_v1_router.include_router(webhooks.router)
api_v1_router.include_router(public.router)
api_v1_router.include_router(internal.router)
api_v1_router.include_router(notifications.router)
