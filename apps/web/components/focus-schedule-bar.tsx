"use client"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"

import { ArrowUpRightIcon, CalendarIcon } from "@/components/icons"
import { apiClient } from "@/lib/api"

const FOCUS_DURATION_SECONDS = 25 * 60

export function FocusScheduleBar({
  isAuthenticated,
  onOpenPalette,
}: {
  isAuthenticated: boolean
  onOpenPalette: () => void
}) {
  const [secondsLeft, setSecondsLeft] = React.useState(FOCUS_DURATION_SECONDS)
  const [running, setRunning] = React.useState(false)

  const dashboardQuery = useQuery({
    queryKey: ["dashboard"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/dashboard")
      if (error) throw error
      return data
    },
  })

  React.useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [running])

  const todayLabel = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
  }).format(new Date())

  const focusTask = React.useMemo(() => {
    const tasks = dashboardQuery.data?.today_tasks ?? []
    if (tasks.length === 0) return "Deep Work · Commit Sync"
    const urgent = tasks.find((t) => t.priority === "urgent" || t.priority === "high")
    return (urgent ?? tasks[0])?.title ?? "Deep Work · Commit Sync"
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

      {/* Warm orange focus track matching Image 1 */}
      <div className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-full bg-gradient-to-r from-[#ff9830] to-[#ffb24c] px-2.5 py-1 text-[11px] text-neutral-950">
        <span className="truncate font-semibold" title={focusTask}>
          {focusTask}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRunning((prev) => !prev)}
            className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] font-bold text-neutral-950 shadow-xs transition-transform hover:scale-105"
            title={running ? "Pause focus timer" : "Start 25m focus sprint"}
          >
            {mins}:{secs} · {running ? "Pause" : "Focus"}
          </button>
          {secondsLeft !== FOCUS_DURATION_SECONDS && (
            <button
              type="button"
              onClick={() => {
                setRunning(false)
                setSecondsLeft(FOCUS_DURATION_SECONDS)
              }}
              className="rounded-full bg-black/15 px-2 py-0.5 text-[10px] font-semibold hover:bg-black/25"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenPalette}
        title="Open Command Palette (⌘K)"
        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-black/15 bg-neutral-50 text-neutral-900 transition-colors hover:bg-neutral-200"
      >
        <ArrowUpRightIcon className="size-3.5" />
      </button>
    </div>
  )
}
