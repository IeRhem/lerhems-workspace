"""Add task_id and reminder_date deduplication to notifications

Revision ID: 0008_notif_dedup
Revises: 0007_notifications
Create Date: 2026-12-13 10:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008_notif_dedup"
down_revision: str | Sequence[str] | None = "0007_notifications"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("notifications") as batch_op:
        batch_op.add_column(sa.Column("task_id", sa.Uuid(), nullable=True))
        batch_op.add_column(sa.Column("reminder_date", sa.Date(), nullable=True))
        batch_op.create_foreign_key(
            "fk_notifications_task_id",
            "project_tasks",
            ["task_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index(op.f("ix_notifications_task_id"), ["task_id"], unique=False)
        batch_op.create_unique_constraint(
            "uq_notifications_user_type_task_date",
            ["user_id", "type", "task_id", "reminder_date"],
        )


def downgrade() -> None:
    with op.batch_alter_table("notifications") as batch_op:
        batch_op.drop_constraint("uq_notifications_user_type_task_date", type_="unique")
        batch_op.drop_index(op.f("ix_notifications_task_id"))
        batch_op.drop_constraint("fk_notifications_task_id", type_="foreignkey")
        batch_op.drop_column("reminder_date")
        batch_op.drop_column("task_id")
