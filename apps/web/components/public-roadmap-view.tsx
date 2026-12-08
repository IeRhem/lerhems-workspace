"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Button } from "@workspace/ui/components/button"

import { apiClient } from "@/lib/api"

type PublicProjectRoadmap = components["schemas"]["PublicProjectRoadmap"]
type PublicGoalRoadmap = components["schemas"]["PublicGoalRoadmap"]
type PublicGoalNode = components["schemas"]["PublicGoalNode"]

type RoadmapResult =
  | { kind: "project"; data: PublicProjectRoadmap }
  | { kind: "goal"; data: PublicGoalRoadmap }

function PublicGoalTreeItem({ node, depth = 0 }: { node: PublicGoalNode; depth?: number }) {
  return (
    <div className="space-y-2" style={{ marginLeft: depth > 0 ? 18 : 0 }}>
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

        <div className="w-28 space-y-1 text-right">
          <span className="font-mono text-xs font-medium">{node.progress_percent}%</span>
          <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full">
            <div
              className="bg-primary h-full rounded-full"
              style={{ width: `${Math.min(100, node.progress_percent)}%` }}
            />
          </div>
        </div>
      </div>

      {node.children.map((child) => (
        <PublicGoalTreeItem key={child.id} node={child} depth={depth + 1} />
      ))}
    </div>
  )
}

export function PublicRoadmapView({ slug }: { slug: string }) {
  const roadmapQuery = useQuery<RoadmapResult>({
    queryKey: ["public-roadmap", slug],
    retry: false,
    queryFn: async () => {
      const projRes = await apiClient.GET("/api/v1/public/projects/{slug}", {
        params: { path: { slug } },
      })
      if (projRes.data) {
        return { kind: "project", data: projRes.data }
      }
      const goalRes = await apiClient.GET("/api/v1/public/goals/{slug}", {
        params: { path: { slug } },
      })
      if (goalRes.data) {
        return { kind: "goal", data: goalRes.data }
      }
      throw new Error("Roadmap not found")
    },
  })

  return (
    <div className="bg-background text-foreground min-h-svh">
      <header className="border-border border-b">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
            <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-lg font-bold">
              W
            </span>
            <span className="font-heading tracking-wide uppercase">Workspace</span>
          </Link>
          <Link href="/">
            <Button size="sm" variant="outline">
              Build Your Own Workspace →
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        {roadmapQuery.isLoading ? (
          <div className="border-border bg-card rounded-2xl border p-6 text-xs">
            Loading public roadmap...
          </div>
        ) : roadmapQuery.isError || !roadmapQuery.data ? (
          <div className="border-border bg-card rounded-2xl border p-6 text-sm">
            <p className="font-semibold">Public roadmap not found</p>
            <p className="text-muted-foreground mt-1 text-xs">
              This roadmap may be private or the share link is no longer active.
            </p>
          </div>
        ) : roadmapQuery.data.kind === "project" ? (
          <div className="space-y-6">
            <div className="border-border bg-card space-y-4 rounded-2xl border p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="bg-muted rounded px-2 py-0.5 font-mono font-semibold">
                    {roadmapQuery.data.data.key_prefix}
                  </span>
                  <span className="text-muted-foreground">
                    by @{roadmapQuery.data.data.owner_username}
                  </span>
                </div>
                <span className="border-sky-500/30 bg-sky-500/10 text-sky-300 rounded-full border px-2.5 py-0.5 capitalize">
                  {roadmapQuery.data.data.status}
                </span>
              </div>

              <div>
                <h1 className="font-heading text-2xl font-bold">{roadmapQuery.data.data.name}</h1>
                {roadmapQuery.data.data.description && (
                  <p className="text-muted-foreground mt-1 text-sm">
                    {roadmapQuery.data.data.description}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    {roadmapQuery.data.data.completed_tasks} of{" "}
                    {roadmapQuery.data.data.total_tasks} milestones completed
                  </span>
                  <span className="font-mono font-semibold">
                    {roadmapQuery.data.data.progress_percent}%
                  </span>
                </div>
                <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
                  <div
                    className="bg-primary h-full rounded-full"
                    style={{
                      width: `${Math.min(100, roadmapQuery.data.data.progress_percent)}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {roadmapQuery.data.data.tasks.map((task) => (
                <div
                  key={task.task_key}
                  className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="bg-muted rounded px-2 py-0.5 font-mono font-semibold">
                        {task.task_key}
                      </span>
                      {task.completion_source && (
                        <span className="border-emerald-500/30 bg-emerald-500/10 text-emerald-300 rounded-full border px-2 py-0.5 font-mono">
                          verified: {task.completion_source}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium">{task.title}</p>
                  </div>
                  <span className="border-border rounded-full border px-2.5 py-0.5 text-xs capitalize">
                    {task.status.replace("_", " ")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="border-border bg-card rounded-2xl border p-5">
              <p className="text-muted-foreground text-xs">
                Public Goal Roadmap by @{roadmapQuery.data.data.owner_username}
              </p>
              <h1 className="font-heading mt-1 text-2xl font-bold">
                {roadmapQuery.data.data.goal.title}
              </h1>
            </div>
            <PublicGoalTreeItem node={roadmapQuery.data.data.goal} />
          </div>
        )}
      </main>
    </div>
  )
}
