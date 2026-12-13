import uuid
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.project import Project, ProjectMember

ProjectRole = Literal["owner", "editor", "viewer"]


async def get_accessible_project(
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
    *,
    allowed_roles: tuple[ProjectRole, ...] = ("owner", "editor", "viewer"),
    load_details: bool = True,
) -> tuple[Project, ProjectRole]:
    """Load a project and verify the user is either owner or permitted collaborator.

    Non-members receive 404 to preserve multi-tenant existence privacy. Members whose role
    is insufficient for the operation receive 403 Forbidden.
    """
    stmt = select(Project).where(Project.id == project_id)
    if load_details:
        stmt = stmt.options(
            selectinload(Project.repos),
            selectinload(Project.tasks),
            selectinload(Project.members),
        ).execution_options(populate_existing=True)

    project = (await db.execute(stmt)).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    if project.user_id == user_id:
        role: ProjectRole = "owner"
    else:
        member_stmt = select(ProjectMember).where(
            ProjectMember.project_id == project.id,
            ProjectMember.user_id == user_id,
        )
        member = (await db.execute(member_stmt)).scalar_one_or_none()
        if member is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
        role = member.role  # type: ignore[assignment]

    if role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient project permissions for this action",
        )

    return project, role
