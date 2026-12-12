"""Add pull request events, habits, weekly retrospectives, project members, and task assignees

Revision ID: 0005_p3_prs_habits_retro_and_members
Revises: 0004_p0_sync_jobs_and_webhook_secrets
Create Date: 2026-12-12 00:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0005_p3_prs_habits_retro_and_members"
down_revision: str | Sequence[str] | None = "0004_p0_sync_jobs_and_webhook_secrets"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("project_tasks") as batch_op:
        batch_op.add_column(sa.Column("assignee_id", sa.Uuid(), nullable=True))
        batch_op.add_column(sa.Column("external_issue_number", sa.Integer(), nullable=True))
        batch_op.create_index(
            op.f("ix_project_tasks_assignee_id"), ["assignee_id"], unique=False
        )
        batch_op.create_foreign_key(
            "fk_project_tasks_assignee_id",
            "users",
            ["assignee_id"],
            ["id"],
            ondelete="SET NULL",
        )

    op.create_table(
        "pull_request_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_repo_id", sa.Uuid(), nullable=False),
        sa.Column("pr_number", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("state", sa.String(length=24), nullable=False),
        sa.Column("author_login", sa.String(length=120), nullable=False),
        sa.Column("html_url", sa.Text(), nullable=False),
        sa.Column("head_branch", sa.String(length=120), nullable=True),
        sa.Column("base_branch", sa.String(length=120), nullable=True),
        sa.Column("merged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_repo_id"], ["project_repos.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_repo_id", "pr_number", name="uq_repo_pr_number"),
    )
    op.create_index(
        op.f("ix_pull_request_events_project_repo_id"),
        "pull_request_events",
        ["project_repo_id"],
        unique=False,
    )

    op.create_table(
        "project_members",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("invited_by_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["invited_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "user_id", name="uq_project_member"),
    )
    op.create_index(
        op.f("ix_project_members_project_id"), "project_members", ["project_id"], unique=False
    )
    op.create_index(
        op.f("ix_project_members_user_id"), "project_members", ["user_id"], unique=False
    )

    op.create_table(
        "habits",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("goal_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("cadence", sa.String(length=16), nullable=False),
        sa.Column("target_per_period", sa.Integer(), nullable=False),
        sa.Column("current_streak", sa.Integer(), nullable=False),
        sa.Column("longest_streak", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["goal_id"], ["goals.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_habits_goal_id"), "habits", ["goal_id"], unique=False)
    op.create_index(op.f("ix_habits_user_id"), "habits", ["user_id"], unique=False)

    op.create_table(
        "habit_checkins",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("habit_id", sa.Uuid(), nullable=False),
        sa.Column("checkin_date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["habit_id"], ["habits.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("habit_id", "checkin_date", name="uq_habit_checkin_date"),
    )
    op.create_index(
        op.f("ix_habit_checkins_habit_id"), "habit_checkins", ["habit_id"], unique=False
    )

    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    op.create_table(
        "weekly_retrospectives",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("week_end", sa.Date(), nullable=False),
        sa.Column("summary_markdown", sa.Text(), nullable=False),
        sa.Column("highlights_json", json_type, nullable=False),
        sa.Column("metrics_json", json_type, nullable=False),
        sa.Column("generated_by", sa.String(length=24), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "week_start", name="uq_retro_user_week"),
    )
    op.create_index(
        op.f("ix_weekly_retrospectives_user_id"),
        "weekly_retrospectives",
        ["user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_weekly_retrospectives_user_id"), table_name="weekly_retrospectives")
    op.drop_table("weekly_retrospectives")

    op.drop_index(op.f("ix_habit_checkins_habit_id"), table_name="habit_checkins")
    op.drop_table("habit_checkins")

    op.drop_index(op.f("ix_habits_user_id"), table_name="habits")
    op.drop_index(op.f("ix_habits_goal_id"), table_name="habits")
    op.drop_table("habits")

    op.drop_index(op.f("ix_project_members_user_id"), table_name="project_members")
    op.drop_index(op.f("ix_project_members_project_id"), table_name="project_members")
    op.drop_table("project_members")

    op.drop_index(op.f("ix_pull_request_events_project_repo_id"), table_name="pull_request_events")
    op.drop_table("pull_request_events")

    with op.batch_alter_table("project_tasks") as batch_op:
        batch_op.drop_constraint("fk_project_tasks_assignee_id", type_="foreignkey")
        batch_op.drop_index(op.f("ix_project_tasks_assignee_id"))
        batch_op.drop_column("external_issue_number")
        batch_op.drop_column("assignee_id")
