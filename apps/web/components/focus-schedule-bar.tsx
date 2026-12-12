"use client"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { Button } from "@workspace/ui/components/button"

import { FOCUS_DURATION_SECONDS, useFocusTimer } from "@/components/focus-timer-context"
import { ArrowUpRightIcon, CalendarIcon, ClockIcon } from "@/components/icons"
import { apiClient } from "@/lib/api"
import { toLocalIsoDate } from "@/lib/dates"

function formatTimeRange(startIso: string, endIso: string | null | undefined): string {
  const fmt = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
  const startLabel = fmt.format(new Date(startIso))
  if (!endIso) return startLabel
  return `${startLabel}–${fmt.format(new Date(endIso))}`
}

export function FocusScheduleBar({
  isAuthenticated,
  onOpenPalette,
}: {
  isAuthenticated: boolean
  onOpenPalette: () => void
}) {
  const { secondsLeft, running, toggleRunning, resetTimer } = useFocusTimer()
  const localToday = toLocalIsoDate()

  const dashboardQuery = useQuery({
    queryKey: ["dashboard", localToday],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/dashboard", {
        params: { query: { local_date: localToday } },
      })
      if (error) throw error
      return data
    },
  })

  const todayLabel = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
  }).format(new Date())

  const focusEntry = React.useMemo(() => {
    const tasks = dashboardQuery.data?.today_tasks ?? []
    if (tasks.length === 0) {
      return { label: "Deep Work · Commit Sync", timeSlot: null as string | null }
    }

    const nowMs = Date.now()
    const scheduled = tasks
      .filter((t) => Boolean(t.scheduled_start))
      .sort(
        (a, b) =>
          new Date(a.scheduled_start ?? 0).getTime() - new Date(b.scheduled_start ?? 0).getTime()
      )

    const activeSlot = scheduled.find((t) => {
      const start = new Date(t.scheduled_start ?? 0).getTime()
      const end = t.scheduled_end ? new Date(t.scheduled_end).getTime() : start + 60 * 60 * 1000
      return start <= nowMs && nowMs <= end
    })
    const nextSlot = scheduled.find((t) => new Date(t.scheduled_start ?? 0).getTime() >= nowMs)
    const picked = activeSlot ?? nextSlot ?? scheduled[0]
    if (picked && picked.scheduled_start) {
      return {
        label: picked.title,
        timeSlot: formatTimeRange(picked.scheduled_start, picked.scheduled_end),
      }
    }

    const urgent = tasks.find((t) => t.priority === "urgent" || t.priority === "high")
    return {
      label: (urgent ?? tasks[0])?.title ?? "Deep Work · Commit Sync",
      timeSlot: null as string | null,
    }
  }, [dashboardQuery.data])

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0")
  const secs = String(secondsLeft % 60).padStart(2, "0")

  return (
    <div className="hidden max-w-2xl flex-1 items-center justify-between gap-2 rounded-full border border-black/10 bg-white py-1.5 pr-1.5 pl-4 text-neutral-950 shadow-sm lg:flex">
      <div className="flex shrink-0 items-center gap-2.5 text-xs">
        <span className="font-semibold tracking-tight">Your Schedule</span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-black/15 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700">
          <CalendarIcon className="size-3" />
          {todayLabel}
        </span>
      </div>

      {/* Warm orange focus track */}
      <div className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-full bg-gradient-to-r from-[#ff9830] to-[#ffb24c] px-2.5 py-1 text-[11px] text-neutral-950">
        <div className="flex min-w-0 items-center gap-1.5">
          {focusEntry.timeSlot && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/15 px-2 py-0.5 font-mono text-[10px] font-bold">
              <ClockIcon className="size-3" />
              {focusEntry.timeSlot}
            </span>
          )}
          <span className="truncate font-semibold" title={focusEntry.label}>
            {focusEntry.label}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="lg"
            onClick={toggleRunning}
            title={running ? "Pause focus timer" : "Start 25m focus sprint"}
            className="rounded-full bg-white px-3 font-mono text-[11px] font-bold text-neutral-950 shadow-xs hover:bg-white/90"
          >
            {mins}:{secs} · {running ? "Pause" : "Focus"}
          </Button>
          {secondsLeft !== FOCUS_DURATION_SECONDS && (
            <Button
              type="button"
              size="lg"
              variant="ghost"
              onClick={resetTimer}
              className="rounded-full bg-black/15 px-2.5 text-[11px] font-semibold text-neutral-950 hover:bg-black/25 hover:text-neutral-950"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      <Button
        type="button"
        size="icon-lg"
        variant="outline"
        onClick={onOpenPalette}
        title="Open Command Palette (⌘K)"
        aria-label="Open Command Palette"
        className="shrink-0 rounded-full border-black/15 bg-neutral-50 text-neutral-900 hover:bg-neutral-200 hover:text-neutral-950"
      >
        <ArrowUpRightIcon className="size-3.5" />
      </Button>
    </div>
  )
}
