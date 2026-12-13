from app.models.goal import Goal
from app.schemas.goal import GoalRead, GoalTreeNode


def _compute_node(goal: Goal, children_by_parent: dict) -> GoalTreeNode:
    raw_children = sorted(
        children_by_parent.get(goal.id, []),
        key=lambda g: (g.sort_order, g.period_start, g.created_at),
    )
    child_nodes = [_compute_node(child, children_by_parent) for child in raw_children]

    if goal.metric_type == "numeric":
        if goal.target_value and goal.target_value > 0:
            current_val = goal.current_value or 0.0
            progress = min(100.0, round((current_val / goal.target_value) * 100.0, 2))
        else:
            progress = 100.0 if goal.status == "done" else 0.0
    elif goal.metric_type == "rollup" and child_nodes:
        progress = round(
            sum(child.progress_percent for child in child_nodes) / len(child_nodes),
            2,
        )
    else:
        progress = 100.0 if goal.status == "done" else 0.0

    # Validate against GoalRead first so Pydantic never triggers lazy loading on goal.children
    base = GoalRead.model_validate(goal)
    return GoalTreeNode(
        **base.model_dump(),
        progress_percent=progress,
        children=child_nodes,
    )


def compute_goal_tree(goals: list[Goal]) -> list[GoalTreeNode]:
    """Build a nested goal hierarchy and compute bottom-up progress percentages."""
    by_id = {goal.id: goal for goal in goals}
    children_by_parent: dict = {}
    roots: list[Goal] = []

    for goal in goals:
        if goal.parent_id and goal.parent_id in by_id:
            children_by_parent.setdefault(goal.parent_id, []).append(goal)
        else:
            roots.append(goal)

    roots.sort(key=lambda g: (g.sort_order, g.period_start, g.created_at))
    return [_compute_node(root, children_by_parent) for root in roots]
