"""Add sync jobs, daily AI usage quotas, and per-repo webhook secrets

Revision ID: 0004_p0_sync_jobs_and_webhook_secrets
Revises: 0003_provenance_keys_and_stats
Create Date: 2026-12-11 23:20:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004_p0_sync_jobs_and_webhook_secrets"
down_revision: str | Sequence[str] | None = "0003_provenance_keys_and_stats"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("project_repos") as batch_op:
        batch_op.add_column(sa.Column("encrypted_webhook_secret", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("github_webhook_id", sa.BigInteger(), nullable=True))

    op.create_table(
        "sync_jobs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("mode", sa.String(length=24), nullable=False),
        sa.Column("commits_ingested", sa.Integer(), nullable=False),
        sa.Column("tasks_auto_completed", sa.Integer(), nullable=False),
        sa.Column("suggestions_created", sa.Integer(), nullable=False),
        sa.Column("tasks_imported", sa.Integer(), nullable=False),
        sa.Column("milestones_created", sa.Integer(), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_sync_jobs_project_id"), "sync_jobs", ["project_id"], unique=False)
    op.create_index(op.f("ix_sync_jobs_user_id"), "sync_jobs", ["user_id"], unique=False)

    op.create_table(
        "ai_usage_daily",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("usage_date", sa.Date(), nullable=False),
        sa.Column("call_count", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "usage_date", name="uq_ai_usage_user_date"),
    )
    op.create_index(
        op.f("ix_ai_usage_daily_user_id"), "ai_usage_daily", ["user_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_ai_usage_daily_user_id"), table_name="ai_usage_daily")
    op.drop_table("ai_usage_daily")

    op.drop_index(op.f("ix_sync_jobs_user_id"), table_name="sync_jobs")
    op.drop_index(op.f("ix_sync_jobs_project_id"), table_name="sync_jobs")
    op.drop_table("sync_jobs")

    with op.batch_alter_table("project_repos") as batch_op:
        batch_op.drop_column("github_webhook_id")
        batch_op.drop_column("encrypted_webhook_secret")
