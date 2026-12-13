"use client"

import * as React from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Controller, useForm } from "react-hook-form"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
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
import { cn } from "@workspace/ui/lib/utils"

import { CheckIcon, FlameIcon, PlusIcon, TrashIcon } from "@/components/icons"
import { apiClient } from "@/lib/api"
import { toLocalIsoDate } from "@/lib/dates"
import { habitFormSchema, type HabitFormValues } from "@/lib/schemas"

type HabitRead = components["schemas"]["HabitRead"]

const CADENCE_LABELS: Record<"daily" | "weekly", string> = {
  daily: "Daily",
  weekly: "Weekly",
}

function getLast7Days(): string[] {
  const days: string[] = []
  const now = new Date()
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now)
    d.setDate(now.getDate() - offset)
    days.push(toLocalIsoDate(d))
  }
  return days
}

export function HabitsPanel({ isAuthenticated }: { isAuthenticated: boolean }) {
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [togglingId, setTogglingId] = React.useState<string | null>(null)
  const last7Days = React.useMemo(() => getLast7Days(), [])
  const todayIso = last7Days[last7Days.length - 1] ?? toLocalIsoDate()

  const habitForm = useForm<HabitFormValues>({
    resolver: zodResolver(habitFormSchema),
    defaultValues: {
      title: "",
      cadence: "daily",
      target_per_period: "1",
    },
  })

  const habitsQuery = useQuery({
    queryKey: ["habits"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/habits")
      if (error) throw error
      return data
    },
  })

  async function refreshHabits() {
    await queryClient.invalidateQueries({ queryKey: ["habits"] })
  }

  async function handleCreateHabit(values: HabitFormValues) {
    if (!isAuthenticated) return
    const { error } = await apiClient.POST("/api/v1/habits", {
      body: {
        title: values.title.trim(),
        cadence: values.cadence,
        target_per_period: Number(values.target_per_period) || 1,
      },
    })
    if (error) {
      habitForm.setError("root", { message: "Could not create habit. Please retry." })
      return
    }
    habitForm.reset({ title: "", cadence: "daily", target_per_period: "1" })
    setDialogOpen(false)
    await refreshHabits()
  }

  async function handleToggleCheckin(habit: HabitRead, day: string) {
    if (!isAuthenticated) return
    setTogglingId(`${habit.id}:${day}`)
    try {
      await apiClient.POST("/api/v1/habits/{habit_id}/check-in", {
        params: { path: { habit_id: habit.id } },
        body: { checkin_date: day },
      })
      await refreshHabits()
    } finally {
      setTogglingId(null)
    }
  }

  async function handleDeleteHabit(habitId: string) {
    if (!isAuthenticated) return
    await apiClient.DELETE("/api/v1/habits/{habit_id}", {
      params: { path: { habit_id: habitId } },
    })
    await refreshHabits()
  }

  const habits = habitsQuery.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold tracking-tight">
            Recurring Habits &amp; Streaks
          </h2>
          <p className="text-muted-foreground text-xs">
            Build daily and weekly engineering or personal momentum alongside your goal cascade.
          </p>
        </div>

        {isAuthenticated && (
          <Button
            type="button"
            size="lg"
            className="rounded-full"
            onClick={() => setDialogOpen(true)}
          >
            <PlusIcon />
            New Habit
          </Button>
        )}
      </div>

      {!isAuthenticated ? (
        <Card className="rounded-2xl p-6 text-xs">
          Sign in with GitHub to create recurring habits and track streaks.
        </Card>
      ) : habitsQuery.isLoading ? (
        <Card className="text-muted-foreground rounded-2xl p-6 text-xs">Loading habits...</Card>
      ) : habits.length === 0 ? (
        <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
          No recurring habits yet. Click &ldquo;New Habit&rdquo; to start a daily or weekly streak.
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {habits.map((habit) => {
            const recentSet = new Set(habit.recent_dates ?? [])
            const checkedToday = recentSet.has(todayIso)
            return (
              <Card key={habit.id} className="gap-3 rounded-2xl py-4 [--card-spacing:--spacing(4)]">
                <CardHeader className="flex-row items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <Badge variant="secondary" className="font-mono uppercase">
                        {habit.cadence}
                      </Badge>
                      <Badge
                        variant="outline"
                        className="border-[#ff9c38]/40 bg-[#ff9c38]/10 font-mono text-[#ff9c38]"
                      >
                        <FlameIcon className="size-3" />
                        {habit.current_streak} streak · best {habit.longest_streak}
                      </Badge>
                    </div>
                    <CardTitle className="text-sm font-semibold">{habit.title}</CardTitle>
                    <CardDescription className="text-[11px]">
                      Target: {habit.target_per_period}x per{" "}
                      {habit.cadence === "daily" ? "day" : "week"}
                    </CardDescription>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      size="lg"
                      variant={checkedToday ? "default" : "outline"}
                      disabled={togglingId === `${habit.id}:${todayIso}`}
                      onClick={() => handleToggleCheckin(habit, todayIso)}
                      className="rounded-full"
                    >
                      <CheckIcon />
                      {checkedToday ? "Done Today" : "Check In"}
                    </Button>
                    <Button
                      type="button"
                      size="icon-lg"
                      variant="ghost"
                      aria-label={`Delete habit ${habit.title}`}
                      onClick={() => handleDeleteHabit(habit.id)}
                      className="rounded-full"
                    >
                      <TrashIcon />
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="flex items-center justify-between gap-2 pt-0">
                  <span className="text-muted-foreground text-[11px]">Last 7 days</span>
                  <div className="flex items-center gap-1.5">
                    {last7Days.map((day) => {
                      const active = recentSet.has(day)
                      const shortLabel = day.slice(5)
                      return (
                        <Button
                          key={day}
                          type="button"
                          size="icon-lg"
                          variant={active ? "default" : "outline"}
                          disabled={togglingId === `${habit.id}:${day}`}
                          onClick={() => handleToggleCheckin(habit, day)}
                          title={`${day}${active ? " (completed)" : ""}`}
                          aria-label={`Toggle check-in for ${day}`}
                          className={cn(
                            "rounded-full font-mono text-[10px]",
                            active && "bg-emerald-500 text-neutral-950 hover:bg-emerald-400"
                          )}
                        >
                          {shortLabel.slice(3)}
                        </Button>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) habitForm.reset({ title: "", cadence: "daily", target_per_period: "1" })
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Habit</DialogTitle>
            <DialogDescription>
              Create a recurring daily or weekly check-in with automatic streak tracking.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={habitForm.handleSubmit(handleCreateHabit)} noValidate className="space-y-4">
            <FieldGroup className="gap-3">
              <Controller
                control={habitForm.control}
                name="title"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="habit-title">Habit title</FieldLabel>
                    <Input
                      {...field}
                      id="habit-title"
                      autoFocus
                      aria-invalid={fieldState.invalid}
                      placeholder="e.g. Push 1 clean commit every day"
                      className="h-9 rounded-xl"
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <Controller
                  control={habitForm.control}
                  name="cadence"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="habit-cadence">Cadence</FieldLabel>
                      <Select
                        value={field.value}
                        items={CADENCE_LABELS}
                        onValueChange={(val) => {
                          if (val === "daily" || val === "weekly") field.onChange(val)
                        }}
                      >
                        <SelectTrigger
                          id="habit-cadence"
                          aria-invalid={fieldState.invalid}
                          className="w-full rounded-xl data-[size=default]:h-9"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                          <SelectGroup>
                            <SelectItem value="daily">Daily</SelectItem>
                            <SelectItem value="weekly">Weekly</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />

                <Controller
                  control={habitForm.control}
                  name="target_per_period"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="habit-target">Target per period</FieldLabel>
                      <Input
                        {...field}
                        id="habit-target"
                        type="number"
                        min="1"
                        max="21"
                        aria-invalid={fieldState.invalid}
                        className="h-9 rounded-xl"
                      />
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />
              </div>
            </FieldGroup>

            {habitForm.formState.errors.root && (
              <FieldError errors={[habitForm.formState.errors.root]} />
            )}

            <DialogFooter>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="rounded-xl"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="lg"
                disabled={habitForm.formState.isSubmitting}
                className="rounded-xl"
              >
                <PlusIcon />
                {habitForm.formState.isSubmitting ? "Saving..." : "Add Habit"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
