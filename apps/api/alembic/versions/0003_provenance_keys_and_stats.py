"""Preserve import provenance, enforce unique project task keys, nullable commit stats

Revision ID: 0003_provenance_keys_and_stats
Revises: 0002_commit_milestones
Create Date: 2026-12-09 18:00:00.000000
"""

from collections import defaultdict
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003_provenance_keys_and_stats"
down_revision: str | Sequence[str] | None = "0002_commit_milestones"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _parse_suffix(task_key: str, prefix: str) -> int:
    head = f"{prefix.upper()}-"
    if task_key.upper().startswith(head):
        tail = task_key[len(head) :]
        if tail.isdigit():
            return int(tail)
    return 0


def upgrade() -> None:
    with op.batch_alter_table("projects") as batch_op:
        batch_op.add_column(
            sa.Column("next_task_number", sa.Integer(), server_default="1", nullable=False)
        )

    with op.batch_alter_table("project_milestones") as batch_op:
        batch_op.add_column(
            sa.Column("source_repo_full_name", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(sa.Column("source_commit_sha", sa.String(length=40), nullable=True))
        batch_op.create_index(
            op.f("ix_project_milestones_source_commit_sha"),
            ["source_commit_sha"],
            unique=False,
        )

    conn = op.get_bind()

    # Backfill milestone provenance from currently linked commit_events + project_repos.
    ms_rows = conn.execute(
        sa.text(
            """
            SELECT pm.id, ce.sha, pr.full_name
            FROM project_milestones pm
            JOIN commit_events ce ON ce.id = pm.commit_event_id
            JOIN project_repos pr ON pr.id = ce.project_repo_id
            """
        )
    ).fetchall()
    for ms_id, sha, full_name in ms_rows:
        conn.execute(
            sa.text(
                """
                UPDATE project_milestones
                SET source_commit_sha = :sha, source_repo_full_name = :full_name
                WHERE id = :ms_id
                """
            ),
            {"sha": sha, "full_name": full_name, "ms_id": ms_id},
        )

    # Deduplicate any duplicate (project_id, task_key) rows and backfill next_task_number.
    proj_rows = conn.execute(sa.text("SELECT id, key_prefix FROM projects")).fetchall()
    prefix_by_project = {row[0]: str(row[1]) for row in proj_rows}

    task_rows = conn.execute(
        sa.text(
            "SELECT id, project_id, task_key FROM project_tasks ORDER BY created_at ASC, id ASC"
        )
    ).fetchall()

    tasks_by_project: dict[object, list[tuple[object, str]]] = defaultdict(list)
    for task_id, proj_id, task_key in task_rows:
        tasks_by_project[proj_id].append((task_id, str(task_key)))

    for proj_id, prefix in prefix_by_project.items():
        items = tasks_by_project.get(proj_id, [])
        highest = 0
        for _, key in items:
            highest = max(highest, _parse_suffix(key, prefix))

        seen_keys: set[str] = set()
        for task_id, key in items:
            upper_key = key.upper()
            if upper_key in seen_keys:
                highest += 1
                new_key = f"{prefix.upper()}-{highest}"
                conn.execute(
                    sa.text("UPDATE project_tasks SET task_key = :new_key WHERE id = :task_id"),
                    {"new_key": new_key, "task_id": task_id},
                )
                seen_keys.add(new_key)
            else:
                seen_keys.add(upper_key)

        conn.execute(
            sa.text("UPDATE projects SET next_task_number = :next_num WHERE id = :proj_id"),
            {"next_num": highest + 1, "proj_id": proj_id},
        )

    with op.batch_alter_table("project_tasks") as batch_op:
        batch_op.add_column(
            sa.Column("source_repo_full_name", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(sa.Column("source_commit_sha", sa.String(length=40), nullable=True))
        batch_op.create_index(
            op.f("ix_project_tasks_source_commit_sha"),
            ["source_commit_sha"],
            unique=False,
        )
        batch_op.create_unique_constraint("uq_project_task_key", ["project_id", "task_key"])

    # Backfill imported task provenance from commit_import evidence links.
    imported_rows = conn.execute(
        sa.text(
            """
            SELECT pt.id, ce.sha, pr.full_name
            FROM project_tasks pt
            JOIN task_commit_links tcl ON tcl.task_id = pt.id
            JOIN commit_events ce ON ce.id = tcl.commit_event_id
            JOIN project_repos pr ON pr.id = ce.project_repo_id
            WHERE pt.completion_source = 'commit_import'
            """
        )
    ).fetchall()
    for task_id, sha, full_name in imported_rows:
        conn.execute(
            sa.text(
                """
                UPDATE project_tasks
                SET source_commit_sha = :sha, source_repo_full_name = :full_name
                WHERE id = :task_id
                """
            ),
            {"sha": sha, "full_name": full_name, "task_id": task_id},
        )

    with op.batch_alter_table("commit_events") as batch_op:
        batch_op.alter_column("additions", existing_type=sa.Integer(), nullable=True)
        batch_op.alter_column("deletions", existing_type=sa.Integer(), nullable=True)


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("UPDATE commit_events SET additions = 0 WHERE additions IS NULL"))
    conn.execute(sa.text("UPDATE commit_events SET deletions = 0 WHERE deletions IS NULL"))

    with op.batch_alter_table("commit_events") as batch_op:
        batch_op.alter_column("deletions", existing_type=sa.Integer(), nullable=False)
        batch_op.alter_column("additions", existing_type=sa.Integer(), nullable=False)

    with op.batch_alter_table("project_tasks") as batch_op:
        batch_op.drop_constraint("uq_project_task_key", type_="unique")
        batch_op.drop_index(op.f("ix_project_tasks_source_commit_sha"))
        batch_op.drop_column("source_commit_sha")
        batch_op.drop_column("source_repo_full_name")

    with op.batch_alter_table("project_milestones") as batch_op:
        batch_op.drop_index(op.f("ix_project_milestones_source_commit_sha"))
        batch_op.drop_column("source_commit_sha")
        batch_op.drop_column("source_repo_full_name")

    with op.batch_alter_table("projects") as batch_op:
        batch_op.drop_column("next_task_number")
