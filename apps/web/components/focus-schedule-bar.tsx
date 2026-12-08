"use client"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"

import { apiClient } from "@/lib/api"

const FOCUS_DURATION_SECONDS = 25 * 60

export function FocusScheduleBar({ isAuthenticated }: { isAuthenticated: boolean }) {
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

  const todayLabel = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
  }).format(new Date())

  const focusTask = React.useMemo(() => {
    const tasks = dashboardQuery.data?.today_tasks ?? []
    if (tasks.length === 0) return "Deep Work · Commit Sync"
    const urgent = tasks.find((t) => t.priority === "urgent" || t.priority === "high")
    const picked = urgent ?? tasks[0]
    return picked ? picked.title : "Deep Work · Commit Sync"
  }, [dashboardQuery.data])

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0")
  const secs = String(secondsLeft % 60).padStart(2, "0")

  return (
    <div className="border-border bg-card hidden max-w-xl flex-1 items-center justify-between gap-2.5 rounded-full border px-3 py-1.5 lg:flex">
      <div className="flex shrink-0 items-center gap-2 text-xs">
        <span className="text-foreground font-medium">Schedule</span>
        <span className="border-border bg-muted/60 text-muted-foreground rounded-full border px-2 py-0.5 text-[11px]">
          {todayLabel}
        </span>
      </div>

      <div className="bg-primary/15 border-primary/30 flex min-w-0 flex-1 items-center justify-between gap-2 rounded-full border px-3 py-1 text-[11px]">
        <span className="text-primary truncate font-medium" title={focusTask}>
          {focusTask}
        </span>
        <span className="text-foreground shrink-0 font-mono font-semibold">
          {mins}:{secs}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setRunning((prev) => !prev)}
          className="border-border bg-background hover:bg-muted rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
        >
          {running ? "Pause" : secondsLeft === FOCUS_DURATION_SECONDS ? "Focus" : "Resume"}
        </button>
        {secondsLeft !== FOCUS_DURATION_SECONDS && (
          <button
            type="button"
            onClick={() => {
              setRunning(false)
              setSecondsLeft(FOCUS_DURATION_SECONDS)
            }}
            className="text-muted-foreground hover:text-foreground px-1.5 text-[11px]"
          >
            Reset
          </button>
        )}
      </div>
    </div>
  )
}
