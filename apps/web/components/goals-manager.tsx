"use client"

import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectGroup,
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

const HORIZON_ITEMS: Record<GoalHorizon, string> = {
  yearly: "Yearly",
  monthly: "Monthly",
  weekly: "Weekly",
  daily: "Daily",
}

const METRIC_ITEMS: Record<GoalMetricType, string> = {
  rollup: "Rollup from children",
  boolean: "Checkbox",
  numeric: "Numeric target",
}

const PRIORITY_ITEMS: Record<PriorityLevel, string> = {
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

function flattenAllGoals(nodes: GoalTreeNode[]): GoalTreeNode[] {
  const flat: GoalTreeNode[] = []
  function walk(list: GoalTreeNode[]) {
    for (const item of list) {
      flat.push(item)
      if (item.children.length > 0) walk(item.children)
    }
  }
  walk(nodes)
  return flat
}

export function GoalsManager() {
  const queryClient = useQueryClient()
  const [surface, setSurface] = React.useState<"canvas" | "roadmap">("canvas")
  const [horizon, setHorizon] = React.useState<GoalHorizon>("yearly")
  const [parentId, setParentId] = React.useState<string>("none")
  const [title, setTitle] = React.useState("")
  const [metricType, setMetricType] = React.useState<GoalMetricType>("rollup")
  const [targetValue, setTargetValue] = React.useState("12")
  const [priority, setPriority] = React.useState<PriorityLevel>("medium")
  const initialRange = React.useMemo(() => defaultPeriodForHorizon("yearly"), [])
  const [periodStart, setPeriodStart] = React.useState(initialRange.start)
  const [periodEnd, setPeriodEnd] = React.useState(initialRange.end)
  const [banner, setBanner] = React.useState<string | null>(null)
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)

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

  const treeNodes = React.useMemo(
    () => (isAuthenticated && treeQuery.data ? treeQuery.data : []),
    [isAuthenticated, treeQuery.data]
  )

  const parentCandidates = React.useMemo(() => {
    const flat = flattenAllGoals(treeNodes).filter((g) => g.horizon !== "daily")
    const items: Record<string, string> = { none: "No parent (Root)" }
    for (const g of flat) {
      items[g.id] = `[${g.horizon.toUpperCase()}] ${g.title}`
    }
    return { list: flat, items }
  }, [treeNodes])

  function handleHorizonChange(next: GoalHorizon) {
    setHorizon(next)
    if (next === "yearly") {
      setParentId("none")
    }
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
    setSubmitting(true)
    try {
      await apiClient.POST("/api/v1/goals", {
        body: {
          parent_id: parentId === "none" ? null : parentId,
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
      setCreateDialogOpen(false)
      await refreshGoals()
    } finally {
      setSubmitting(false)
    }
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
              <>
                <Button
                  size="lg"
                  className="rounded-full"
                  onClick={() => setCreateDialogOpen(true)}
                >
                  + Add Goal
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  className="rounded-full"
                  onClick={handleRolloverYesterday}
                >
                  Roll Over Yesterday&apos;s Unfinished
                </Button>
              </>
            ) : (
              <Badge variant="outline" className="h-6 px-3 text-xs">
                Sign in with GitHub to manage goals
              </Badge>
            )}
          </div>
        </div>

        {/* Surface Switcher using shadcn Tabs (Node Canvas | Roadmap) */}
        <Tabs
          value={surface}
          onValueChange={(val) => {
            if (val === "canvas" || val === "roadmap") setSurface(val)
          }}
        >
          <TabsList className="rounded-full">
            <TabsTrigger value="canvas" className="rounded-full px-3.5">
              Node Canvas
            </TabsTrigger>
            <TabsTrigger value="roadmap" className="rounded-full px-3.5">
              Roadmap
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {banner && (
          <Card className="bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30">
            <p className="text-xs font-medium">{banner}</p>
          </Card>
        )}

        {isAuthenticated && (
          <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Add Goal</DialogTitle>
                <DialogDescription>
                  Create a yearly, monthly, weekly, or daily goal and optionally nest it under a
                  parent milestone.
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleCreateGoal} className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-muted-foreground text-xs font-medium">Goal title</label>
                  <Input
                    autoFocus
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Ship v1.0 public launch"
                    className="h-9 rounded-xl"
                    required
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-muted-foreground text-xs font-medium">Horizon</label>
                    <Select
                      value={horizon}
                      items={HORIZON_ITEMS}
                      onValueChange={(val) => {
                        if (val) handleHorizonChange(val as GoalHorizon)
                      }}
                    >
                      <SelectTrigger className="w-full rounded-xl data-[size=default]:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent alignItemWithTrigger={false}>
                        <SelectGroup>
                          <SelectItem value="yearly">Yearly</SelectItem>
                          <SelectItem value="monthly">Monthly</SelectItem>
                          <SelectItem value="weekly">Weekly</SelectItem>
                          <SelectItem value="daily">Daily</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-muted-foreground text-xs font-medium">
                      Parent goal
                    </label>
                    <Select
                      value={parentId}
                      items={parentCandidates.items}
                      onValueChange={(val) => {
                        if (val) setParentId(val)
                      }}
                    >
                      <SelectTrigger className="w-full rounded-xl data-[size=default]:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent alignItemWithTrigger={false}>
                        <SelectGroup>
                          <SelectItem value="none">No parent (Root)</SelectItem>
                          {parentCandidates.list.map((goal) => (
                            <SelectItem key={goal.id} value={goal.id}>
                              [{goal.horizon.toUpperCase()}] {goal.title}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-muted-foreground text-xs font-medium">Tracking</label>
                    <Select
                      value={metricType}
                      items={METRIC_ITEMS}
                      onValueChange={(val) => {
                        if (val) setMetricType(val as GoalMetricType)
                      }}
                    >
                      <SelectTrigger className="w-full rounded-xl data-[size=default]:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent alignItemWithTrigger={false}>
                        <SelectGroup>
                          <SelectItem value="rollup">Rollup from children</SelectItem>
                          <SelectItem value="boolean">Checkbox</SelectItem>
                          <SelectItem value="numeric">Numeric target</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  {metricType === "numeric" ? (
                    <div className="space-y-1.5">
                      <label className="text-muted-foreground text-xs font-medium">Target</label>
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        value={targetValue}
                        onChange={(e) => setTargetValue(e.target.value)}
                        placeholder="Target"
                        className="h-9 rounded-xl"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="text-muted-foreground text-xs font-medium">Priority</label>
                      <Select
                        value={priority}
                        items={PRIORITY_ITEMS}
                        onValueChange={(val) => {
                          if (val) setPriority(val as PriorityLevel)
                        }}
                      >
                        <SelectTrigger className="w-full rounded-xl data-[size=default]:h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                          <SelectGroup>
                            <SelectItem value="low">Low</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="high">High</SelectItem>
                            <SelectItem value="urgent">Urgent</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-muted-foreground text-xs font-medium">
                      Period start
                    </label>
                    <DatePicker
                      value={periodStart}
                      onChange={setPeriodStart}
                      placeholder="Start"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-muted-foreground text-xs font-medium">Period end</label>
                    <DatePicker
                      value={periodEnd}
                      onChange={setPeriodEnd}
                      placeholder="End"
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => setCreateDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={submitting} className="rounded-xl">
                    {submitting ? "Adding..." : "+ Add Goal"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}

        {surface === "canvas" ? (
          <GoalsCanvas
            treeNodes={treeNodes}
            isAuthenticated={isAuthenticated}
            onToggleDone={handleToggleDone}
            onNumericStep={handleNumericStep}
            onDeleteGoal={handleDeleteGoal}
            onFocusCreateForm={() => setCreateDialogOpen(true)}
            onRefresh={refreshGoals}
          />
        ) : (
          <GoalsRoadmapView
            treeNodes={treeNodes}
            isAuthenticated={isAuthenticated}
            onToggleDone={handleToggleDone}
            onDeleteGoal={handleDeleteGoal}
          />
        )}
      </div>
    </WorkspaceShell>
  )
}
