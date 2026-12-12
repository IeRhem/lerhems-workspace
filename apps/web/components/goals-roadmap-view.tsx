"use client"

import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { cn } from "@workspace/ui/lib/utils"

import { CheckIcon, EditIcon, TrashIcon } from "@/components/icons"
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
  "ring-sky-400/25 bg-sky-500/10",
  "ring-violet-400/25 bg-violet-500/10",
  "ring-amber-400/25 bg-amber-500/10",
  "ring-emerald-400/25 bg-emerald-500/10",
]

export function GoalsRoadmapView({
  treeNodes,
  isAuthenticated,
  onToggleDone,
  onEditGoal,
  onDeleteGoal,
}: {
  treeNodes: GoalTreeNode[]
  isAuthenticated: boolean
  onToggleDone: (goal: GoalTreeNode) => void
  onEditGoal: (goal: GoalTreeNode) => void
  onDeleteGoal: (goalId: string) => void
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
        <div className="grid grid-cols-3 gap-3">
          <Card className="bg-sky-500/10 p-4 text-center ring-sky-400/25">
            <p className="text-2xl font-bold tabular-nums">{flat.length}</p>
            <p className="text-muted-foreground text-xs font-medium">Total</p>
          </Card>
          <Card className="bg-emerald-500/10 p-4 text-center ring-emerald-400/25">
            <p className="text-2xl font-bold tabular-nums">{completedCount}</p>
            <p className="text-muted-foreground text-xs font-medium">Completed</p>
          </Card>
          <Card className="p-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{upcomingCount}</p>
            <p className="text-muted-foreground text-xs font-medium">Upcoming</p>
          </Card>
        </div>

        <Card className="bg-card/60 space-y-4 rounded-[26px] p-5">
          {flat.length === 0 ? (
            <p className="text-muted-foreground py-4 text-center text-xs">
              {isAuthenticated
                ? "No goals yet. Create your first goal above to see your roadmap."
                : "Sign in with GitHub to view your goal roadmap."}
            </p>
          ) : (
            flat.map((goal, idx) => {
              const done = goal.status === "done"
              return (
                <div key={goal.id} className="relative flex items-stretch gap-3">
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

                  <Card className="flex-1 flex-wrap items-center justify-between gap-3 rounded-2xl p-4 sm:flex-row">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-[11px]">
                        <Badge
                          variant="secondary"
                          className="bg-primary/15 text-primary font-mono uppercase"
                        >
                          {goal.horizon}
                        </Badge>
                        <span className="text-muted-foreground font-mono">
                          {goal.period_start} → {goal.period_end}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold">{goal.title}</h3>
                      <div className="flex items-center gap-2 pt-0.5">
                        <Badge
                          variant="secondary"
                          className={cn(
                            done
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {done ? "Completed" : "Upcoming"}
                        </Badge>
                        <span className="text-muted-foreground font-mono text-[11px]">
                          {goal.progress_percent}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {goal.metric_type !== "numeric" && (
                        <Button
                          type="button"
                          size="icon-lg"
                          variant={done ? "default" : "outline"}
                          disabled={!isAuthenticated}
                          onClick={() => onToggleDone(goal)}
                          className={cn(
                            "rounded-full",
                            done && "bg-foreground text-background hover:bg-foreground/90"
                          )}
                          aria-label={done ? "Mark incomplete" : "Mark complete"}
                        >
                          <CheckIcon className="size-3.5" />
                        </Button>
                      )}
                      {isAuthenticated && (
                        <>
                          <Button
                            type="button"
                            size="lg"
                            variant="outline"
                            onClick={() => onEditGoal(goal)}
                            className="rounded-xl"
                          >
                            <EditIcon />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="lg"
                            variant="ghost"
                            onClick={() => onDeleteGoal(goal.id)}
                          >
                            <TrashIcon />
                            Delete
                          </Button>
                        </>
                      )}
                    </div>
                  </Card>
                </div>
              )
            })
          )}
        </Card>
      </div>

      {/* Right Events / Daily Focus Rail (Image 4) */}
      <Card className="bg-card/70 h-fit rounded-[26px] py-5 lg:col-span-4 [--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle className="text-lg font-bold">My Daily Focus</CardTitle>
          <CardDescription>Today&apos;s goals &amp; scheduled work</CardDescription>
        </CardHeader>

        <CardContent className="space-y-3">
          {dailyAndEvents.length === 0 ? (
            <p className="text-muted-foreground text-xs">No daily tasks scheduled yet.</p>
          ) : (
            dailyAndEvents.map((item, idx) => (
              <Card
                key={item.id}
                className={cn("gap-1 rounded-2xl p-3.5", CARD_PASTELS[idx % CARD_PASTELS.length])}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-semibold uppercase">{item.kind}</span>
                  <span className="text-muted-foreground font-mono">{item.date}</span>
                </div>
                <p className="mt-1 text-sm font-semibold">{item.title}</p>
                <p className="text-muted-foreground text-xs">{item.subtitle}</p>
              </Card>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
