"use client"

import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Button } from "@workspace/ui/components/button"

import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

type GoalTreeNode = components["schemas"]["GoalTreeNode"]

const PREVIEW_TREE: GoalTreeNode[] = [
  {
    id: "g-year",
    user_id: "u-1",
    parent_id: null,
    horizon: "yearly",
    period_start: "2026-01-01",
    period_end: "2026-12-31",
    title: "2026: Ship 2 Public Developer Products",
    description: "Top-level yearly goal rolling up from monthly, weekly, and daily tasks.",
    metric_type: "rollup",
    target_value: null,
    current_value: 0,
    status: "in_progress",
    priority: "high",
    is_public: true,
    public_slug: "2026-ship-dev-products",
    canvas_x: null,
    canvas_y: null,
    sort_order: 0,
    created_at: "2026-01-01T00:00:00Z",
    progress_percent: 50,
    children: [
      {
        id: "g-month",
        user_id: "u-1",
        parent_id: "g-year",
        horizon: "monthly",
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        title: "December: Launch Workspace MVP Public Beta",
        description: null,
        metric_type: "rollup",
        target_value: null,
        current_value: 0,
        status: "in_progress",
        priority: "high",
        is_public: false,
        public_slug: null,
        canvas_x: null,
        canvas_y: null,
        sort_order: 0,
        created_at: "2026-12-01T00:00:00Z",
        progress_percent: 50,
        children: [
          {
            id: "g-week",
            user_id: "u-1",
            parent_id: "g-month",
            horizon: "weekly",
            period_start: "2026-12-07",
            period_end: "2026-12-13",
            title: "Week 50: Complete GitHub Sync & Dashboard",
            description: null,
            metric_type: "rollup",
            target_value: null,
            current_value: 0,
            status: "in_progress",
            priority: "high",
            is_public: false,
            public_slug: null,
            canvas_x: null,
            canvas_y: null,
            sort_order: 0,
            created_at: "2026-12-07T00:00:00Z",
            progress_percent: 50,
            children: [
              {
                id: "g-day-1",
                user_id: "u-1",
                parent_id: "g-week",
                horizon: "daily",
                period_start: "2026-12-08",
                period_end: "2026-12-08",
                title: "Scaffold FastAPI + Next.js Turborepo",
                description: null,
                metric_type: "boolean",
                target_value: null,
                current_value: 1,
                status: "done",
                priority: "high",
                is_public: false,
                public_slug: null,
                canvas_x: null,
                canvas_y: null,
                sort_order: 0,
                created_at: "2026-12-08T00:00:00Z",
                progress_percent: 100,
                children: [],
              },
              {
                id: "g-day-2",
                user_id: "u-1",
                parent_id: "g-week",
                horizon: "daily",
                period_start: "2026-12-08",
                period_end: "2026-12-08",
                title: "Connect Neon Postgres & GitHub OAuth keys",
                description: null,
                metric_type: "boolean",
                target_value: null,
                current_value: 0,
                status: "todo",
                priority: "medium",
                is_public: false,
                public_slug: null,
                canvas_x: null,
                canvas_y: null,
                sort_order: 1,
                created_at: "2026-12-08T00:00:00Z",
                progress_percent: 0,
                children: [],
              },
            ],
          },
        ],
      },
    ],
  },
]

function GoalNodeCard({
  node,
  depth = 0,
  isAuthenticated,
  onToggleDone,
}: {
  node: GoalTreeNode
  depth?: number
  isAuthenticated: boolean
  onToggleDone: (goal: GoalTreeNode) => void
}) {
  return (
    <div className="space-y-2" style={{ marginLeft: depth > 0 ? 20 : 0 }}>
      <div className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px]">
            <span className="bg-primary/15 text-primary rounded-full px-2 py-0.5 font-mono uppercase">
              {node.horizon}
            </span>
            <span className="text-muted-foreground font-mono">
              {node.period_start} → {node.period_end}
            </span>
          </div>
          <p className="text-sm font-semibold">{node.title}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-28 space-y-1 text-right">
            <span className="font-mono text-xs font-medium">{node.progress_percent}%</span>
            <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full">
              <div
                className="bg-primary h-full rounded-full"
                style={{ width: `${Math.min(100, node.progress_percent)}%` }}
              />
            </div>
          </div>
          {node.metric_type === "boolean" && (
            <Button
              size="sm"
              variant={node.status === "done" ? "secondary" : "outline"}
              disabled={!isAuthenticated}
              onClick={() => onToggleDone(node)}
            >
              {node.status === "done" ? "Done" : "Mark Done"}
            </Button>
          )}
        </div>
      </div>

      {node.children.map((child) => (
        <GoalNodeCard
          key={child.id}
          node={child}
          depth={depth + 1}
          isAuthenticated={isAuthenticated}
          onToggleDone={onToggleDone}
        />
      ))}
    </div>
  )
}

export default function GoalsPage() {
  const queryClient = useQueryClient()
  const [title, setTitle] = React.useState("")
  const [horizon, setHorizon] = React.useState<"yearly" | "monthly" | "weekly" | "daily">("yearly")

  const authQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/me")
      if (error) throw error
      return data
    },
  })

  const isAuthenticated = Boolean(authQuery.data?.authenticated)

  const treeQuery = useQuery({
    queryKey: ["goals-tree"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/goals/tree")
      if (error) throw error
      return data
    },
  })

  const nodes = isAuthenticated && treeQuery.data ? treeQuery.data : PREVIEW_TREE

  async function handleCreateGoal(event: React.FormEvent) {
    event.preventDefault()
    if (!title.trim() || !isAuthenticated) return
    const today = new Date().toISOString().slice(0, 10)
    await apiClient.POST("/api/v1/goals", {
      body: {
        horizon,
        period_start: today,
        period_end: today,
        title: title.trim(),
        metric_type: horizon === "daily" ? "boolean" : "rollup",
        current_value: 0,
        status: "todo",
        priority: "medium",
        is_public: false,
        sort_order: 0,
      },
    })
    setTitle("")
    await queryClient.invalidateQueries({ queryKey: ["goals-tree"] })
  }

  async function handleToggleDone(goal: GoalTreeNode) {
    if (!isAuthenticated) return
    await apiClient.PATCH("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: goal.id } },
      body: { status: goal.status === "done" ? "todo" : "done" },
    })
    await queryClient.invalidateQueries({ queryKey: ["goals-tree"] })
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-bold tracking-tight">
              Yearly → Daily Goals
            </h1>
            <p className="text-muted-foreground text-xs md:text-sm">
              Break personal yearly goals into monthly milestones, weekly focus, and daily tasks
              with automatic progress rollup.
            </p>
          </div>
          {!isAuthenticated && (
            <span className="border-border bg-card text-muted-foreground rounded-full border px-3 py-1 text-xs">
              Preview Hierarchy · Sign in to customize
            </span>
          )}
        </div>

        {isAuthenticated && (
          <form
            onSubmit={handleCreateGoal}
            className="border-border bg-card flex flex-wrap items-center gap-2 rounded-2xl border p-3"
          >
            <select
              value={horizon}
              onChange={(e) =>
                setHorizon(e.target.value as "yearly" | "monthly" | "weekly" | "daily")
              }
              className="border-border bg-background rounded-xl border px-3 py-2 text-xs"
            >
              <option value="yearly">Yearly</option>
              <option value="monthly">Monthly</option>
              <option value="weekly">Weekly</option>
              <option value="daily">Daily</option>
            </select>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Add a goal title..."
              className="border-border bg-background min-w-60 flex-1 rounded-xl border px-3 py-2 text-xs outline-none"
              required
            />
            <Button type="submit">Add Goal</Button>
          </form>
        )}

        <div className="space-y-4">
          {nodes.map((root) => (
            <GoalNodeCard
              key={root.id}
              node={root}
              isAuthenticated={isAuthenticated}
              onToggleDone={handleToggleDone}
            />
          ))}
        </div>
      </div>
    </WorkspaceShell>
  )
}
