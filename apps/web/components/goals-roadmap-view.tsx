"use client"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { cn } from "@workspace/ui/lib/utils"

import { CheckIcon } from "@/components/icons"
import { apiClient } from "@/lib/api"

type GoalTreeNode = components["schemas"]["GoalTreeNode"]

function flattenNodes(nodes: GoalTreeNode[]): GoalTreeNode[] {
  const result: GoalTreeNode[] = []
  function walk(list: GoalTreeNode[]) {
    for (const item of list) {
      result.push(item)
      if (item.children.length > 0) walk(item.children)
    }
  }
  walk(nodes)
  return result
}

const CARD_PASTELS = [
  "border-sky-400/25 bg-sky-500/10",
  "border-violet-400/25 bg-violet-500/10",
  "border-amber-400/25 bg-amber-500/10",
  "border-emerald-400/25 bg-emerald-500/10",
]

export function GoalsRoadmapView({
  treeNodes,
  isAuthenticated,
  onToggleDone,
}: {
  treeNodes: GoalTreeNode[]
  isAuthenticated: boolean
  onToggleDone: (goal: GoalTreeNode) => void
}) {
  const flat = React.useMemo(() => flattenNodes(treeNodes), [treeNodes])
  const completedCount = flat.filter((g) => g.status === "done").length
  const upcomingCount = flat.length - completedCount

  const dashboardQuery = useQuery({
    queryKey: ["dashboard"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/dashboard")
      if (error) throw error
      return data
    },
  })

  const dailyAndEvents = React.useMemo(() => {
    if (isAuthenticated && dashboardQuery.data) {
      return dashboardQuery.data.today_tasks.slice(0, 5).map((t) => ({
        id: t.id,
        kind: t.source === "project" ? "Project" : "Daily",
        title: t.title,
        subtitle: t.subtitle,
        date: t.due_date ?? "Today",
      }))
    }
    return flat
      .filter((g) => g.horizon === "daily" || g.horizon === "weekly")
      .slice(0, 4)
      .map((g) => ({
        id: g.id,
        kind: g.horizon,
        title: g.title,
        subtitle: `${g.progress_percent}% complete`,
        date: g.period_end,
      }))
  }, [isAuthenticated, dashboardQuery.data, flat])

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Roadmap Progression (Image 4) */}
      <div className="space-y-5 lg:col-span-8">
        {/* Top Tinted Stat Pills (Total / Completed / Upcoming) */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-sky-400/25 bg-sky-500/10 p-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{flat.length}</p>
            <p className="text-muted-foreground text-xs font-medium">Total</p>
          </div>
          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{completedCount}</p>
            <p className="text-muted-foreground text-xs font-medium">Completed</p>
          </div>
          <div className="border-border bg-card rounded-2xl border p-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{upcomingCount}</p>
            <p className="text-muted-foreground text-xs font-medium">Upcoming</p>
          </div>
        </div>

        {/* Connected Milestone Cards */}
        <div className="border-border bg-card/60 relative space-y-4 rounded-[26px] border p-5">
          {flat.map((goal, idx) => {
            const done = goal.status === "done"
            return (
              <div key={goal.id} className="relative flex items-stretch gap-3">
                {/* Dashed connector column */}
                <div className="flex flex-col items-center pt-4">
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px]",
                      done
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                        : "border-border bg-background text-muted-foreground"
                    )}
                  >
                    {done ? <CheckIcon className="size-3" /> : idx + 1}
                  </span>
                  {idx < flat.length - 1 && (
                    <div className="border-border mt-1.5 w-px flex-1 border-l border-dashed" />
                  )}
                </div>

                <div className="border-border bg-card flex flex-1 flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="bg-primary/15 text-primary rounded-full px-2 py-0.5 font-mono uppercase">
                        {goal.horizon}
                      </span>
                      <span className="text-muted-foreground font-mono">
                        {goal.period_start} → {goal.period_end}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold">{goal.title}</h3>
                    <div className="flex items-center gap-2 pt-0.5">
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                          done
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {done ? "Completed" : "Upcoming"}
                      </span>
                      <span className="text-muted-foreground font-mono text-[11px]">
                        {goal.progress_percent}%
                      </span>
                    </div>
                  </div>

                  {goal.metric_type !== "numeric" && (
                    <button
                      type="button"
                      disabled={!isAuthenticated}
                      onClick={() => onToggleDone(goal)}
                      className={cn(
                        "flex size-8 items-center justify-center rounded-full border transition-colors disabled:opacity-50",
                        done
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-background hover:bg-muted"
                      )}
                      aria-label={done ? "Mark incomplete" : "Mark complete"}
                    >
                      <CheckIcon className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Right Events / Daily Focus Rail (Image 4) */}
      <aside className="border-border bg-card/70 space-y-3 rounded-[26px] border p-5 lg:col-span-4">
        <div>
          <h2 className="font-heading text-lg font-bold">My Daily Focus</h2>
          <p className="text-muted-foreground text-xs">Today&apos;s goals &amp; scheduled work</p>
        </div>

        <div className="space-y-3">
          {dailyAndEvents.length === 0 ? (
            <p className="text-muted-foreground text-xs">No daily tasks scheduled yet.</p>
          ) : (
            dailyAndEvents.map((item, idx) => (
              <div
                key={item.id}
                className={cn(
                  "rounded-2xl border p-3.5",
                  CARD_PASTELS[idx % CARD_PASTELS.length]
                )}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-semibold uppercase">{item.kind}</span>
                  <span className="text-muted-foreground font-mono">{item.date}</span>
                </div>
                <p className="mt-1.5 text-sm font-semibold">{item.title}</p>
                <p className="text-muted-foreground mt-0.5 text-xs">{item.subtitle}</p>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  )
}
