import uuid
from datetime import datetime

from pydantic import BaseModel

from app.schemas.common import GoalHorizon, GoalStatus, PriorityLevel, ProjectStatus, TaskStatus


class SearchProjectHit(BaseModel):
    id: uuid.UUID
    name: str
    key_prefix: str
    status: ProjectStatus


class SearchTaskHit(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    task_key: str
    title: str
    status: TaskStatus
    priority: PriorityLevel


class SearchGoalHit(BaseModel):
    id: uuid.UUID
    title: str
    horizon: GoalHorizon
    status: GoalStatus


class SearchCommitHit(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    sha: str
    message: str
    author_name: str
    committed_at: datetime


class WorkspaceSearchResponse(BaseModel):
    projects: list[SearchProjectHit] = []
    tasks: list[SearchTaskHit] = []
    goals: list[SearchGoalHit] = []
    commits: list[SearchCommitHit] = []
