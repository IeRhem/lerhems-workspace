from typing import Literal

ProjectStatus = Literal["active", "paused", "completed", "archived"]
TaskStatus = Literal["todo", "in_progress", "needs_review", "done"]
PriorityLevel = Literal["low", "medium", "high", "urgent"]
CompletionSource = Literal["manual", "commit_rule", "commit_ai", "commit_import"]
MatchType = Literal["explicit_id", "pr_merge", "ai_suggested", "commit_import"]
CommitLinkStatus = Literal["auto_approved", "pending_review", "approved", "dismissed"]
GoalHorizon = Literal["yearly", "monthly", "weekly", "daily"]
GoalMetricType = Literal["boolean", "numeric", "rollup"]
GoalStatus = Literal["todo", "in_progress", "done", "rolled_over"]
