"use client"

import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Progress } from "@workspace/ui/components/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"

import { DatePicker } from "@/components/date-picker"
import { GoalsCanvas } from "@/components/goals-canvas"
import { GoalsRoadmapView } from "@/components/goals-roadmap-view"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

type GoalTreeNode = components["schemas"]["GoalTreeNode"]
type GoalHorizon = components["schemas"]["GoalCreate"]["horizon"]
type GoalMetricType = components["schemas"]["GoalCreate"]["metric_type"]
type PriorityLevel = components["schemas"]["GoalCreate"]["priority"]

const HORIZON_LABELS: Record<GoalHorizon, string> = {
  yearly: "Yearly",
  monthly: "Monthly",
  weekly: "Weekly",
  daily: "Daily",
}

const METRIC_LABELS: Record<GoalMetricType, string> = {
  rollup: "Rollup from children",
  boolean: "Checkbox",
  numeric: "Numeric target",
}

const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function defaultPeriodForHorizon(horizon: GoalHorizon): { start: string; end: string } {
  const now = new Date()
  if (horizon === "yearly") {
    const year = now.getFullYear()
    return { start: `${year}-01-01`, end: `${year}-12-31` }
  }
  if (horizon === "monthly") {
    const first = new Date(now.getFullYear(), now.getMonth(), 1)
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0)
    return { start: toIsoDate(first), end: toIsoDate(last) }
  }
  if (horizon === "weekly") {
    const dayOfWeek = now.getDay()
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
    const monday = new Date(now)
    monday.setDate(now.getDate() + diffToMonday)
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    return { start: toIsoDate(monday), end: toIsoDate(sunday) }
  }
  const today = toIsoDate(now)
  return { start: today, end: today }
}

function nextChildHorizon(horizon: GoalHorizon): GoalHorizon | null {
  if (horizon === "yearly") return "monthly"
  if (horizon === "monthly") return "weekly"
  if (horizon === "weekly") return "daily"
  return null
}

function flattenByHorizon(nodes: GoalTreeNode[], horizon: GoalHorizon): GoalTreeNode[] {
  const collected: GoalTreeNode[] = []
  function walk(list: GoalTreeNode[]) {
    for (const item of list) {
      if (item.horizon === horizon) {
        collected.push({ ...item, children: [] })
      }
      if (item.children.length > 0) {
        walk(item.children)
      }
    }
  }
  walk(nodes)
  return collected
}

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
    progress_percent: 45.83,
    children: [
      {
        id: "g-month-books",
        user_id: "u-1",
        parent_id: "g-year",
        horizon: "monthly",
        period_start: "2026-12-01",
        period_end: "2026-12-31",
        title: "December: Read 4 Technical Books",
        description: null,
        metric_type: "numeric",
        target_value: 4,
        current_value: 2,
        status: "in_progress",
        priority: "medium",
        is_public: false,
        public_slug: null,
        canvas_x: null,
        canvas_y: null,
        sort_order: 0,
        created_at: "2026-12-01T00:00:00Z",
        progress_percent: 50,
        children: [],
      },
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
        sort_order: 1,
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
  onNumericStep,
  onAddChild,
  onDeleteGoal,
}: {
  node: GoalTreeNode
  depth?: number
  isAuthenticated: boolean
  onToggleDone: (goal: GoalTreeNode) => void
  onNumericStep: (goal: GoalTreeNode, delta: number) => void
  onAddChild: (input: {
    parentId: string
    horizon: GoalHorizon
    title: string
    metricType: GoalMetricType
    targetValue: number | null
    priority: PriorityLevel
  }) => Promise<void>
  onDeleteGoal: (goalId: string) => void
}) {
  const childHorizon = nextChildHorizon(node.horizon)
  const [showChildForm, setShowChildForm] = React.useState(false)
  const [childTitle, setChildTitle] = React.useState("")
  const [childMetric, setChildMetric] = React.useState<GoalMetricType>(
    childHorizon === "daily" ? "boolean" : "rollup"
  )
  const [childTarget, setChildTarget] = React.useState("10")
  const [childPriority, setChildPriority] = React.useState<PriorityLevel>("medium")

  async function submitChild(event: React.FormEvent) {
    event.preventDefault()
    if (!childHorizon || !childTitle.trim()) return
    await onAddChild({
      parentId: node.id,
      horizon: childHorizon,
      title: childTitle.trim(),
      metricType: childMetric,
      targetValue: childMetric === "numeric" ? Number(childTarget) || 1 : null,
      priority: childPriority,
    })
    setChildTitle("")
    setShowChildForm(false)
  }

  return (
    <div className="space-y-2" style={{ marginLeft: depth > 0 ? 20 : 0 }}>
      <Card className="flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Badge variant="secondary" className="bg-primary/15 text-primary font-mono uppercase">
              {node.horizon}
            </Badge>
            <span className="text-muted-foreground font-mono">
              {node.period_start} → {node.period_end}
            </span>
            <Badge variant="outline" className="capitalize">
              {node.priority}
            </Badge>
            {node.metric_type === "numeric" && node.target_value !== null && (
              <Badge
                variant="outline"
                className="border-amber-500/30 bg-amber-500/10 font-mono text-amber-400"
              >
                {node.current_value} / {node.target_value}
              </Badge>
            )}
          </div>
          <p className="text-sm font-semibold">{node.title}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-28 space-y-1 text-right">
            <span className="font-mono text-xs font-medium">{node.progress_percent}%</span>
            <Progress value={node.progress_percent} />
          </div>

          {node.metric_type === "numeric" ? (
            <div className="flex items-center gap-1">
              <Button
                size="xs"
                variant="outline"
                disabled={!isAuthenticated || node.current_value <= 0}
                onClick={() => onNumericStep(node, -1)}
              >
                -1
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={!isAuthenticated}
                onClick={() => onNumericStep(node, 1)}
              >
                +1
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant={node.status === "done" ? "secondary" : "outline"}
              disabled={!isAuthenticated}
              onClick={() => onToggleDone(node)}
            >
              {node.status === "done" ? "Done" : "Mark Done"}
            </Button>
          )}

          {isAuthenticated && childHorizon && (
            <Button size="xs" variant="ghost" onClick={() => setShowChildForm((prev) => !prev)}>
              + Add {childHorizon}
            </Button>
          )}

          {isAuthenticated && (
            <Button size="xs" variant="ghost" onClick={() => onDeleteGoal(node.id)}>
              Delete
            </Button>
          )}
        </div>
      </Card>

      {showChildForm && childHorizon && (
        <Card className="ml-5 rounded-2xl p-3 ring-primary/30">
          <form onSubmit={submitChild} className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="bg-primary/15 text-primary font-mono uppercase">
              {childHorizon}
            </Badge>
            <Input
              value={childTitle}
              onChange={(e) => setChildTitle(e.target.value)}
              placeholder={`Add ${childHorizon} milestone under "${node.title}"...`}
              className="h-8 min-w-52 flex-1 rounded-xl"
              required
            />
            <Select
              value={childMetric}
              onValueChange={(val) => {
                if (val) setChildMetric(val as GoalMetricType)
              }}
            >
              <SelectTrigger className="h-8 w-40 rounded-xl">
                <SelectValue>{METRIC_LABELS[childMetric]}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectItem value="boolean">Checkbox</SelectItem>
                <SelectItem value="numeric">Numeric target</SelectItem>
                <SelectItem value="rollup">Rollup from children</SelectItem>
              </SelectContent>
            </Select>
            {childMetric === "numeric" && (
              <Input
                type="number"
                min="1"
                step="1"
                value={childTarget}
                onChange={(e) => setChildTarget(e.target.value)}
                className="h-8 w-20 rounded-xl"
                placeholder="Target"
              />
            )}
            <Select
              value={childPriority}
              onValueChange={(val) => {
                if (val) setChildPriority(val as PriorityLevel)
              }}
            >
              <SelectTrigger className="h-8 w-28 rounded-xl">
                <SelectValue>{PRIORITY_LABELS[childPriority]}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
            <Button type="submit" size="sm">
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowChildForm(false)}>
              Cancel
            </Button>
          </form>
        </Card>
      )}

      {node.children.map((child) => (
        <GoalNodeCard
          key={child.id}
          node={child}
          depth={depth + 1}
          isAuthenticated={isAuthenticated}
          onToggleDone={onToggleDone}
          onNumericStep={onNumericStep}
          onAddChild={onAddChild}
          onDeleteGoal={onDeleteGoal}
        />
      ))}
    </div>
  )
}

export function GoalsManager() {
  const queryClient = useQueryClient()
  const [surface, setSurface] = React.useState<"canvas" | "roadmap" | "tree">("canvas")
  const [viewMode, setViewMode] = React.useState<"tree" | GoalHorizon>("tree")
  const [horizon, setHorizon] = React.useState<GoalHorizon>("yearly")
  const [title, setTitle] = React.useState("")
  const [metricType, setMetricType] = React.useState<GoalMetricType>("rollup")
  const [targetValue, setTargetValue] = React.useState("12")
  const [priority, setPriority] = React.useState<PriorityLevel>("medium")
  const initialRange = React.useMemo(() => defaultPeriodForHorizon("yearly"), [])
  const [periodStart, setPeriodStart] = React.useState(initialRange.start)
  const [periodEnd, setPeriodEnd] = React.useState(initialRange.end)
  const [banner, setBanner] = React.useState<string | null>(null)
  const titleInputRef = React.useRef<HTMLInputElement>(null)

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

  const treeNodes = isAuthenticated && treeQuery.data ? treeQuery.data : PREVIEW_TREE
  const visibleNodes = viewMode === "tree" ? treeNodes : flattenByHorizon(treeNodes, viewMode)

  function handleHorizonChange(next: GoalHorizon) {
    setHorizon(next)
    const range = defaultPeriodForHorizon(next)
    setPeriodStart(range.start)
    setPeriodEnd(range.end)
    setMetricType(next === "daily" ? "boolean" : "rollup")
  }

  async function refreshGoals() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["goals-tree"] }),
      queryClient.invalidateQueries({ queryKey: ["goals-list"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ])
  }

  async function handleCreateGoal(event: React.FormEvent) {
    event.preventDefault()
    if (!title.trim() || !isAuthenticated) return
    await apiClient.POST("/api/v1/goals", {
      body: {
        horizon,
        period_start: periodStart,
        period_end: periodEnd,
        title: title.trim(),
        metric_type: metricType,
        target_value: metricType === "numeric" ? Number(targetValue) || 1 : null,
        current_value: 0,
        status: "todo",
        priority,
        is_public: false,
        sort_order: 0,
      },
    })
    setTitle("")
    await refreshGoals()
  }

  async function handleAddChild(input: {
    parentId: string
    horizon: GoalHorizon
    title: string
    metricType: GoalMetricType
    targetValue: number | null
    priority: PriorityLevel
  }) {
    if (!isAuthenticated) return
    const range = defaultPeriodForHorizon(input.horizon)
    await apiClient.POST("/api/v1/goals", {
      body: {
        parent_id: input.parentId,
        horizon: input.horizon,
        period_start: range.start,
        period_end: range.end,
        title: input.title,
        metric_type: input.metricType,
        target_value: input.targetValue,
        current_value: 0,
        status: "todo",
        priority: input.priority,
        is_public: false,
        sort_order: 0,
      },
    })
    await refreshGoals()
  }

  async function handleToggleDone(goal: GoalTreeNode) {
    if (!isAuthenticated) return
    await apiClient.PATCH("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: goal.id } },
      body: { status: goal.status === "done" ? "todo" : "done" },
    })
    await refreshGoals()
  }

  async function handleNumericStep(goal: GoalTreeNode, delta: number) {
    if (!isAuthenticated) return
    const nextValue = Math.max(0, goal.current_value + delta)
    await apiClient.PATCH("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: goal.id } },
      body: { current_value: nextValue },
    })
    await refreshGoals()
  }

  async function handleDeleteGoal(goalId: string) {
    if (!isAuthenticated) return
    await apiClient.DELETE("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: goalId } },
    })
    await refreshGoals()
  }

  async function handleRolloverYesterday() {
    if (!isAuthenticated) return
    const todayDate = new Date()
    const yesterdayDate = new Date(todayDate)
    yesterdayDate.setDate(todayDate.getDate() - 1)
    const { data, error } = await apiClient.POST("/api/v1/goals/daily/rollover", {
      body: {
        from_date: toIsoDate(yesterdayDate),
        to_date: toIsoDate(todayDate),
      },
    })
    if (error) {
      setBanner("Unable to roll over yesterday's tasks.")
      return
    }
    if (data) {
      setBanner(
        data.rolled_over_count > 0
          ? `Rolled over ${data.rolled_over_count} unfinished daily goal(s) to today.`
          : "No unfinished daily tasks from yesterday to roll over."
      )
      await refreshGoals()
    }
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
          <div className="flex flex-wrap items-center gap-2">
            {isAuthenticated ? (
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={handleRolloverYesterday}
              >
                Roll Over Yesterday&apos;s Unfinished
              </Button>
            ) : (
              <Badge variant="outline" className="h-6 px-3 text-xs">
                Preview Hierarchy · Sign in to customize
              </Badge>
            )}
          </div>
        </div>

        {/* Surface Switcher using shadcn Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            value={surface}
            onValueChange={(val) => {
              if (val === "canvas" || val === "roadmap" || val === "tree") setSurface(val)
            }}
          >
            <TabsList className="rounded-full">
              <TabsTrigger value="canvas" className="rounded-full px-3.5">
                Node Canvas
              </TabsTrigger>
              <TabsTrigger value="roadmap" className="rounded-full px-3.5">
                Roadmap
              </TabsTrigger>
              <TabsTrigger value="tree" className="rounded-full px-3.5">
                Cascade Tree
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {surface === "tree" && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(["tree", "yearly", "monthly", "weekly", "daily"] as const).map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="xs"
                  variant={viewMode === mode ? "default" : "outline"}
                  onClick={() => setViewMode(mode)}
                  className="rounded-full px-3 capitalize"
                >
                  {mode === "tree" ? "All Levels" : mode}
                </Button>
              ))}
            </div>
          )}
        </div>

        {banner && (
          <Card className="bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30">
            <p className="text-xs font-medium">{banner}</p>
          </Card>
        )}

        {isAuthenticated && (
          <Card className="rounded-2xl p-4">
            <form onSubmit={handleCreateGoal} className="grid gap-2.5 md:grid-cols-7">
              <Select
                value={horizon}
                onValueChange={(val) => {
                  if (val) handleHorizonChange(val as GoalHorizon)
                }}
              >
                <SelectTrigger className="h-8 w-full rounded-xl">
                  <SelectValue>{HORIZON_LABELS[horizon]}</SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectItem value="yearly">Yearly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="daily">Daily</SelectItem>
                </SelectContent>
              </Select>

              <Input
                ref={titleInputRef}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Goal title..."
                className="h-8 rounded-xl md:col-span-2"
                required
              />

              <Select
                value={metricType}
                onValueChange={(val) => {
                  if (val) setMetricType(val as GoalMetricType)
                }}
              >
                <SelectTrigger className="h-8 w-full rounded-xl">
                  <SelectValue>{METRIC_LABELS[metricType]}</SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectItem value="rollup">Rollup from children</SelectItem>
                  <SelectItem value="boolean">Checkbox</SelectItem>
                  <SelectItem value="numeric">Numeric target</SelectItem>
                </SelectContent>
              </Select>

              {metricType === "numeric" ? (
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={targetValue}
                  onChange={(e) => setTargetValue(e.target.value)}
                  placeholder="Target"
                  className="h-8 rounded-xl"
                />
              ) : (
                <Select
                  value={priority}
                  onValueChange={(val) => {
                    if (val) setPriority(val as PriorityLevel)
                  }}
                >
                  <SelectTrigger className="h-8 w-full rounded-xl">
                    <SelectValue>{PRIORITY_LABELS[priority]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>
              )}

              <div className="flex gap-1.5">
                <DatePicker
                  value={periodStart}
                  onChange={setPeriodStart}
                  placeholder="Start"
                  className="text-[11px]"
                />
                <DatePicker
                  value={periodEnd}
                  onChange={setPeriodEnd}
                  placeholder="End"
                  className="text-[11px]"
                />
              </div>

              <Button type="submit" size="lg" className="rounded-xl">
                + Add Goal
              </Button>
            </form>
          </Card>
        )}

        {surface === "canvas" ? (
          <GoalsCanvas
            treeNodes={treeNodes}
            isAuthenticated={isAuthenticated}
            onToggleDone={handleToggleDone}
            onNumericStep={handleNumericStep}
            onFocusCreateForm={() => titleInputRef.current?.focus()}
            onRefresh={refreshGoals}
          />
        ) : surface === "roadmap" ? (
          <GoalsRoadmapView
            treeNodes={treeNodes}
            isAuthenticated={isAuthenticated}
            onToggleDone={handleToggleDone}
          />
        ) : (
          <div className="space-y-4">
            {visibleNodes.length === 0 ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                No goals in this horizon yet. Create one above to get started.
              </Card>
            ) : (
              visibleNodes.map((root) => (
                <GoalNodeCard
                  key={root.id}
                  node={root}
                  isAuthenticated={isAuthenticated}
                  onToggleDone={handleToggleDone}
                  onNumericStep={handleNumericStep}
                  onAddChild={handleAddChild}
                  onDeleteGoal={handleDeleteGoal}
                />
              ))
            )}
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
