"use client"

import * as React from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Controller, useForm, useWatch } from "react-hook-form"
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
import { Field, FieldError, FieldGroup, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Switch } from "@workspace/ui/components/switch"
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"

import { DatePicker } from "@/components/date-picker"
import { GoalsCanvas } from "@/components/goals-canvas"
import { GoalsRoadmapView } from "@/components/goals-roadmap-view"
import { HabitsPanel } from "@/components/habits-panel"
import { EditIcon, PlusIcon, RefreshIcon } from "@/components/icons"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"
import { toLocalIsoDate } from "@/lib/dates"
import { goalFormSchema, type GoalFormValues } from "@/lib/schemas"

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

function defaultPeriodForHorizon(horizon: GoalHorizon): { start: string; end: string } {
  const now = new Date()
  if (horizon === "yearly") {
    const year = now.getFullYear()
    return { start: `${year}-01-01`, end: `${year}-12-31` }
  }
  if (horizon === "monthly") {
    const first = new Date(now.getFullYear(), now.getMonth(), 1)
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0)
    return { start: toLocalIsoDate(first), end: toLocalIsoDate(last) }
  }
  if (horizon === "weekly") {
    const dayOfWeek = now.getDay()
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
    const monday = new Date(now)
    monday.setDate(now.getDate() + diffToMonday)
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    return { start: toLocalIsoDate(monday), end: toLocalIsoDate(sunday) }
  }
  const today = toLocalIsoDate(now)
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
  const [surface, setSurface] = React.useState<"canvas" | "roadmap" | "habits">("canvas")
  const initialRange = React.useMemo(() => defaultPeriodForHorizon("yearly"), [])
  const [banner, setBanner] = React.useState<string | null>(null)
  const [goalDialogOpen, setGoalDialogOpen] = React.useState(false)
  const [editingGoal, setEditingGoal] = React.useState<GoalTreeNode | null>(null)
  const [steppingGoalIds, setSteppingGoalIds] = React.useState<Set<string>>(() => new Set())
  const pendingValueByGoalRef = React.useRef<Map<string, number>>(new Map())
  const stepChainByGoalRef = React.useRef<Map<string, Promise<void>>>(new Map())

  const getDefaultGoalValues = React.useCallback(
    (): GoalFormValues => ({
      title: "",
      description: "",
      horizon: "yearly",
      parent_id: "none",
      metric_type: "rollup",
      target_value: "12",
      priority: "medium",
      period_start: initialRange.start,
      period_end: initialRange.end,
      is_public: false,
    }),
    [initialRange]
  )

  const form = useForm<GoalFormValues>({
    resolver: zodResolver(goalFormSchema),
    defaultValues: getDefaultGoalValues(),
  })

  const watchedMetricType = useWatch({ control: form.control, name: "metric_type" })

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
    const flat = flattenAllGoals(treeNodes).filter(
      (g) => g.horizon !== "daily" && g.id !== editingGoal?.id
    )
    const items: Record<string, string> = { none: "No parent (Root)" }
    for (const g of flat) {
      items[g.id] = `[${g.horizon.toUpperCase()}] ${g.title}`
    }
    return { list: flat, items }
  }, [treeNodes, editingGoal?.id])

  const openCreateGoalDialog = React.useCallback(() => {
    setEditingGoal(null)
    form.reset(getDefaultGoalValues())
    setGoalDialogOpen(true)
  }, [form, getDefaultGoalValues])

  const openEditGoalDialog = React.useCallback(
    (goal: GoalTreeNode) => {
      setEditingGoal(goal)
      form.reset({
        title: goal.title,
        description: goal.description ?? "",
        horizon: goal.horizon,
        parent_id: goal.parent_id ?? "none",
        metric_type: goal.metric_type,
        target_value: goal.target_value != null ? String(goal.target_value) : "12",
        priority: goal.priority,
        period_start: goal.period_start,
        period_end: goal.period_end,
        is_public: goal.is_public,
      })
      setGoalDialogOpen(true)
    },
    [form]
  )

  const closeGoalDialog = React.useCallback(() => {
    setGoalDialogOpen(false)
    setEditingGoal(null)
    form.reset(getDefaultGoalValues())
  }, [form, getDefaultGoalValues])

  function handleHorizonChange(next: GoalHorizon) {
    form.setValue("horizon", next, { shouldValidate: true })
    if (next === "yearly") {
      form.setValue("parent_id", "none", { shouldValidate: true })
    }
    const range = defaultPeriodForHorizon(next)
    form.setValue("period_start", range.start, { shouldValidate: true })
    form.setValue("period_end", range.end, { shouldValidate: true })
    form.setValue("metric_type", next === "daily" ? "boolean" : "rollup", {
      shouldValidate: true,
    })
  }

  async function refreshGoals() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["goals-tree"] }),
      queryClient.invalidateQueries({ queryKey: ["goals-list"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ])
  }

  async function handleSaveGoal(values: GoalFormValues) {
    if (!isAuthenticated) return
    if (editingGoal) {
      const { error } = await apiClient.PATCH("/api/v1/goals/{goal_id}", {
        params: { path: { goal_id: editingGoal.id } },
        body: {
          parent_id: values.parent_id === "none" ? null : values.parent_id,
          horizon: values.horizon,
          period_start: values.period_start,
          period_end: values.period_end,
          title: values.title.trim(),
          description: values.description.trim() || null,
          metric_type: values.metric_type,
          target_value:
            values.metric_type === "numeric" ? Number(values.target_value) || 1 : null,
          priority: values.priority,
          is_public: values.is_public,
        },
      })
      if (error) {
        form.setError("root", { message: "Could not update goal. Check parent or date range." })
        return
      }
      setBanner(`Updated goal "${values.title.trim()}".`)
      closeGoalDialog()
      await refreshGoals()
      return
    }

    const { error } = await apiClient.POST("/api/v1/goals", {
      body: {
        parent_id: values.parent_id === "none" ? null : values.parent_id,
        horizon: values.horizon,
        period_start: values.period_start,
        period_end: values.period_end,
        title: values.title.trim(),
        description: values.description.trim() || null,
        metric_type: values.metric_type,
        target_value:
          values.metric_type === "numeric" ? Number(values.target_value) || 1 : null,
        current_value: 0,
        status: "todo",
        priority: values.priority,
        is_public: values.is_public,
        sort_order: 0,
      },
    })
    if (error) {
      form.setError("root", { message: "Could not create goal. Please check your inputs." })
      return
    }
    closeGoalDialog()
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
    const baseValue = pendingValueByGoalRef.current.get(goal.id) ?? goal.current_value
    const nextValue = Math.max(0, baseValue + delta)
    pendingValueByGoalRef.current.set(goal.id, nextValue)
    setSteppingGoalIds((prev) => {
      const next = new Set(prev)
      next.add(goal.id)
      return next
    })

    const prevChain = stepChainByGoalRef.current.get(goal.id) ?? Promise.resolve()
    const currentStep = prevChain
      .catch(() => undefined)
      .then(async () => {
        await apiClient.PATCH("/api/v1/goals/{goal_id}", {
          params: { path: { goal_id: goal.id } },
          body: { current_value: nextValue },
        })
      })

    stepChainByGoalRef.current.set(goal.id, currentStep)

    try {
      await currentStep
    } finally {
      if (stepChainByGoalRef.current.get(goal.id) === currentStep) {
        stepChainByGoalRef.current.delete(goal.id)
        pendingValueByGoalRef.current.delete(goal.id)
        await refreshGoals()
        setSteppingGoalIds((prev) => {
          const next = new Set(prev)
          next.delete(goal.id)
          return next
        })
      }
    }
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
        from_date: toLocalIsoDate(yesterdayDate),
        to_date: toLocalIsoDate(todayDate),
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
                  onClick={openCreateGoalDialog}
                >
                  <PlusIcon />
                  Add Goal
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  className="rounded-full"
                  onClick={handleRolloverYesterday}
                >
                  <RefreshIcon />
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

        {/* Surface Switcher using shadcn Tabs (Node Canvas | Roadmap | Habits) */}
        <Tabs
          value={surface}
          onValueChange={(val) => {
            if (val === "canvas" || val === "roadmap" || val === "habits") setSurface(val)
          }}
        >
          <TabsList className="rounded-full">
            <TabsTrigger value="canvas" className="rounded-full px-3.5">
              Node Canvas
            </TabsTrigger>
            <TabsTrigger value="roadmap" className="rounded-full px-3.5">
              Roadmap
            </TabsTrigger>
            <TabsTrigger value="habits" className="rounded-full px-3.5">
              Habits &amp; Streaks
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {banner && (
          <Card className="bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30">
            <p className="text-xs font-medium">{banner}</p>
          </Card>
        )}

        {isAuthenticated && (
          <Dialog
            open={goalDialogOpen}
            onOpenChange={(open) => {
              if (open) setGoalDialogOpen(true)
              else closeGoalDialog()
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>{editingGoal ? "Edit Goal" : "Add Goal"}</DialogTitle>
                <DialogDescription>
                  {editingGoal
                    ? "Update this goal's horizon, target dates, parent link, or public visibility."
                    : "Create a yearly, monthly, weekly, or daily goal and optionally nest it under a parent milestone."}
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={form.handleSubmit(handleSaveGoal)} noValidate className="space-y-4">
                <FieldGroup className="gap-3">
                  <Controller
                    control={form.control}
                    name="title"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="goal-title">Goal title</FieldLabel>
                        <Input
                          {...field}
                          id="goal-title"
                          autoFocus
                          aria-invalid={fieldState.invalid}
                          placeholder="e.g. Ship v1.0 public launch"
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />

                  <Controller
                    control={form.control}
                    name="description"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="goal-description">Notes (optional)</FieldLabel>
                        <Input
                          {...field}
                          id="goal-description"
                          aria-invalid={fieldState.invalid}
                          placeholder="Success criteria or motivation"
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Controller
                      control={form.control}
                      name="horizon"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="goal-horizon">Horizon</FieldLabel>
                          <Select
                            value={field.value}
                            items={HORIZON_ITEMS}
                            onValueChange={(val) => {
                              if (val) handleHorizonChange(val as GoalHorizon)
                            }}
                          >
                            <SelectTrigger
                              id="goal-horizon"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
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
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />

                    <Controller
                      control={form.control}
                      name="parent_id"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="goal-parent">Parent goal</FieldLabel>
                          <Select
                            value={field.value}
                            items={parentCandidates.items}
                            onValueChange={(val) => {
                              if (val) field.onChange(val)
                            }}
                          >
                            <SelectTrigger
                              id="goal-parent"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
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
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Controller
                      control={form.control}
                      name="metric_type"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="goal-metric">Tracking</FieldLabel>
                          <Select
                            value={field.value}
                            items={METRIC_ITEMS}
                            onValueChange={(val) => {
                              if (val) field.onChange(val as GoalMetricType)
                            }}
                          >
                            <SelectTrigger
                              id="goal-metric"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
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
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />

                    {watchedMetricType === "numeric" ? (
                      <Controller
                        control={form.control}
                        name="target_value"
                        render={({ field, fieldState }) => (
                          <Field data-invalid={fieldState.invalid}>
                            <FieldLabel htmlFor="goal-target">Target</FieldLabel>
                            <Input
                              {...field}
                              id="goal-target"
                              type="number"
                              min="1"
                              step="1"
                              aria-invalid={fieldState.invalid}
                              placeholder="Target"
                              className="h-9 rounded-xl"
                            />
                            <FieldError errors={[fieldState.error]} />
                          </Field>
                        )}
                      />
                    ) : (
                      <Controller
                        control={form.control}
                        name="priority"
                        render={({ field, fieldState }) => (
                          <Field data-invalid={fieldState.invalid}>
                            <FieldLabel htmlFor="goal-priority">Priority</FieldLabel>
                            <Select
                              value={field.value}
                              items={PRIORITY_ITEMS}
                              onValueChange={(val) => {
                                if (val) field.onChange(val as PriorityLevel)
                              }}
                            >
                              <SelectTrigger
                                id="goal-priority"
                                aria-invalid={fieldState.invalid}
                                className="w-full rounded-xl data-[size=default]:h-9"
                              >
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
                            <FieldError errors={[fieldState.error]} />
                          </Field>
                        )}
                      />
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Controller
                      control={form.control}
                      name="period_start"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="goal-period-start">Period start</FieldLabel>
                          <DatePicker
                            id="goal-period-start"
                            value={field.value}
                            onChange={field.onChange}
                            placeholder="Start"
                            ariaInvalid={fieldState.invalid}
                            className="h-9 text-xs"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />

                    <Controller
                      control={form.control}
                      name="period_end"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="goal-period-end">Period end</FieldLabel>
                          <DatePicker
                            id="goal-period-end"
                            value={field.value}
                            onChange={field.onChange}
                            placeholder="End"
                            ariaInvalid={fieldState.invalid}
                            className="h-9 text-xs"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />
                  </div>

                  <Controller
                    control={form.control}
                    name="is_public"
                    render={({ field }) => (
                      <label className="border-border bg-background flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs">
                        <span>Share publicly on /p/[slug]</span>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </label>
                    )}
                  />
                </FieldGroup>

                {form.formState.errors.root && (
                  <FieldError errors={[form.formState.errors.root]} />
                )}

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    className="rounded-xl"
                    onClick={closeGoalDialog}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="lg"
                    disabled={form.formState.isSubmitting}
                    className="rounded-xl"
                  >
                    {editingGoal ? <EditIcon /> : <PlusIcon />}
                    {form.formState.isSubmitting
                      ? "Saving..."
                      : editingGoal
                        ? "Save Changes"
                        : "Add Goal"}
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
            steppingGoalIds={steppingGoalIds}
            onToggleDone={handleToggleDone}
            onNumericStep={handleNumericStep}
            onEditGoal={openEditGoalDialog}
            onDeleteGoal={handleDeleteGoal}
            onFocusCreateForm={openCreateGoalDialog}
            onRefresh={refreshGoals}
          />
        ) : surface === "roadmap" ? (
          <GoalsRoadmapView
            treeNodes={treeNodes}
            isAuthenticated={isAuthenticated}
            onToggleDone={handleToggleDone}
            onEditGoal={openEditGoalDialog}
            onDeleteGoal={handleDeleteGoal}
          />
        ) : (
          <HabitsPanel isAuthenticated={isAuthenticated} />
        )}
      </div>
    </WorkspaceShell>
  )
}
