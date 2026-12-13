"""Add task execution metadata, subtasks, comments, and activity history

Revision ID: 0006_task_execution
Revises: 0005_prs_habits_retro_members
Create Date: 2026-12-12 05:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0006_task_execution"
down_revision: str | Sequence[str] | None = "0005_prs_habits_retro_members"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    with op.batch_alter_table("project_tasks") as batch_op:
        batch_op.add_column(sa.Column("parent_task_id", sa.Uuid(), nullable=True))
        batch_op.add_column(sa.Column("estimate_minutes", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("started_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("labels", json_type, nullable=False, server_default="[]"))
        batch_op.add_column(
            sa.Column("blocked_by_ids", json_type, nullable=False, server_default="[]")
        )
        batch_op.create_index(
            op.f("ix_project_tasks_parent_task_id"), ["parent_task_id"], unique=False
        )
        batch_op.create_foreign_key(
            "fk_project_tasks_parent_task_id",
            "project_tasks",
            ["parent_task_id"],
            ["id"],
            ondelete="CASCADE",
        )

    op.create_table(
        "task_comments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("task_id", sa.Uuid(), nullable=False),
        sa.Column("author_id", sa.Uuid(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["author_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["task_id"], ["project_tasks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_task_comments_task_id"), "task_comments", ["task_id"], unique=False)
    op.create_index(
        op.f("ix_task_comments_author_id"), "task_comments", ["author_id"], unique=False
    )

    op.create_table(
        "task_activities",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("task_id", sa.Uuid(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=True),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column("details", json_type, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["task_id"], ["project_tasks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_task_activities_task_id"), "task_activities", ["task_id"], unique=False
    )
    op.create_index(
        op.f("ix_task_activities_actor_id"), "task_activities", ["actor_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_task_activities_actor_id"), table_name="task_activities")
    op.drop_index(op.f("ix_task_activities_task_id"), table_name="task_activities")
    op.drop_table("task_activities")
    op.drop_index(op.f("ix_task_comments_author_id"), table_name="task_comments")
    op.drop_index(op.f("ix_task_comments_task_id"), table_name="task_comments")
    op.drop_table("task_comments")
    with op.batch_alter_table("project_tasks") as batch_op:
        batch_op.drop_constraint("fk_project_tasks_parent_task_id", type_="foreignkey")
        batch_op.drop_index(op.f("ix_project_tasks_parent_task_id"))
        batch_op.drop_column("blocked_by_ids")
        batch_op.drop_column("labels")
        batch_op.drop_column("started_at")
        batch_op.drop_column("estimate_minutes")
        batch_op.drop_column("parent_task_id")
