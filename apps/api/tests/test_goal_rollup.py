import uuid
from datetime import UTC, date, datetime

from app.models.goal import Goal
from app.services.goal_rollup import compute_goal_tree


def test_goal_tree_rollup_percentages() -> None:
    user_id = uuid.uuid4()
    now = datetime.now(UTC)

    yearly = Goal(
        id=uuid.uuid4(),
        user_id=user_id,
        parent_id=None,
        horizon="yearly",
        period_start=date(2026, 1, 1),
        period_end=date(2026, 12, 31),
        title="2026 Mastery",
        metric_type="rollup",
        current_value=0.0,
        status="in_progress",
        priority="high",
        is_public=False,
        sort_order=0,
        created_at=now,
    )
    monthly = Goal(
        id=uuid.uuid4(),
        user_id=user_id,
        parent_id=yearly.id,
        horizon="monthly",
        period_start=date(2026, 12, 1),
        period_end=date(2026, 12, 31),
        title="December Books & Habits",
        metric_type="rollup",
        current_value=0.0,
        status="in_progress",
        priority="high",
        is_public=False,
        sort_order=0,
        created_at=now,
    )
    numeric_weekly = Goal(
        id=uuid.uuid4(),
        user_id=user_id,
        parent_id=monthly.id,
        horizon="weekly",
        period_start=date(2026, 12, 7),
        period_end=date(2026, 12, 13),
        title="Write 4 Deep Dives",
        metric_type="numeric",
        target_value=4.0,
        current_value=2.0,
        status="in_progress",
        priority="medium",
        is_public=False,
        sort_order=0,
        created_at=now,
    )
    boolean_daily = Goal(
        id=uuid.uuid4(),
        user_id=user_id,
        parent_id=monthly.id,
        horizon="daily",
        period_start=date(2026, 12, 8),
        period_end=date(2026, 12, 8),
        title="Morning Planning",
        metric_type="boolean",
        current_value=1.0,
        status="done",
        priority="low",
        is_public=False,
        sort_order=1,
        created_at=now,
    )

    tree = compute_goal_tree([yearly, monthly, numeric_weekly, boolean_daily])
    assert len(tree) == 1
    assert tree[0].progress_percent == 75.0
    assert tree[0].children[0].progress_percent == 75.0
    assert tree[0].children[0].children[0].progress_percent == 50.0
    assert tree[0].children[0].children[1].progress_percent == 100.0
