"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Progress } from "@workspace/ui/components/progress"

import { ArrowRightIcon, MilestoneIcon } from "@/components/icons"
import { WorkspaceLogo } from "@/components/workspace-logo"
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
      <Card className="flex-wrap items-center justify-between gap-3 rounded-2xl p-4 sm:flex-row">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px]">
            <Badge variant="secondary" className="bg-primary/15 text-primary font-mono uppercase">
              {node.horizon}
            </Badge>
            <span className="text-muted-foreground font-mono">
              {node.period_start} → {node.period_end}
            </span>
          </div>
          <p className="text-sm font-semibold">{node.title}</p>
        </div>

        <div className="w-28 space-y-1 text-right">
          <span className="font-mono text-xs font-medium">{node.progress_percent}%</span>
          <Progress value={node.progress_percent} />
        </div>
      </Card>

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
            <WorkspaceLogo size="sm" showWordmark />
          </Link>
          <Link href="/">
            <Button size="lg" variant="outline" className="rounded-full">
              Build Your Own Workspace
              <ArrowRightIcon />
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        {roadmapQuery.isLoading ? (
          <Card className="rounded-2xl p-6 text-xs">Loading public roadmap...</Card>
        ) : roadmapQuery.isError || !roadmapQuery.data ? (
          <Card className="rounded-2xl p-6">
            <CardTitle>Public roadmap not found</CardTitle>
            <CardDescription className="mt-1">
              This roadmap may be private or the share link is no longer active.
            </CardDescription>
          </Card>
        ) : roadmapQuery.data.kind === "project" ? (
          <div className="space-y-6">
            <Card className="rounded-2xl py-6 [--card-spacing:--spacing(6)]">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="font-mono font-semibold">
                      {roadmapQuery.data.data.key_prefix}
                    </Badge>
                    <span className="text-muted-foreground">
                      by @{roadmapQuery.data.data.owner_username}
                    </span>
                  </div>
                  <Badge
                    variant="outline"
                    className="border-sky-500/30 bg-sky-500/10 text-sky-400 capitalize"
                  >
                    {roadmapQuery.data.data.status}
                  </Badge>
                </div>
                <CardTitle className="mt-2 text-2xl font-bold">
                  {roadmapQuery.data.data.name}
                </CardTitle>
                {roadmapQuery.data.data.description && (
                  <CardDescription className="text-sm">
                    {roadmapQuery.data.data.description}
                  </CardDescription>
                )}
              </CardHeader>

              <CardContent className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    {roadmapQuery.data.data.completed_tasks} of{" "}
                    {roadmapQuery.data.data.total_tasks} milestones completed
                  </span>
                  <span className="font-mono font-semibold">
                    {roadmapQuery.data.data.progress_percent}%
                  </span>
                </div>
                <Progress
                  value={roadmapQuery.data.data.progress_percent}
                  className="[&_[data-slot=progress-track]]:h-2"
                />
              </CardContent>
            </Card>

            <div className="space-y-2.5">
              {roadmapQuery.data.data.tasks.map((task) => (
                <Card
                  key={task.task_key}
                  className="flex-wrap items-center justify-between gap-3 rounded-2xl p-4 sm:flex-row"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[11px]">
                      <Badge variant="secondary" className="font-mono font-semibold">
                        {task.task_key}
                      </Badge>
                      {task.completion_source && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/30 bg-emerald-500/10 font-mono text-emerald-400"
                        >
                          verified: {task.completion_source}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium">{task.title}</p>
                  </div>
                  <Badge variant="outline" className="capitalize">
                    {task.status.replace("_", " ")}
                  </Badge>
                </Card>
              ))}
            </div>

            {roadmapQuery.data.data.milestones && roadmapQuery.data.data.milestones.length > 0 && (
              <div className="space-y-3 pt-2">
                <h2 className="font-heading text-lg font-bold tracking-tight">
                  Milestones &amp; Releases
                </h2>
                <div className="space-y-2.5">
                  {roadmapQuery.data.data.milestones.map((ms, idx) => (
                    <Card
                      key={`${ms.title}-${idx}`}
                      className="flex-wrap items-center justify-between gap-3 rounded-2xl p-4 sm:flex-row"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-[11px]">
                          <Badge
                            variant="outline"
                            className="border-amber-500/30 bg-amber-500/10 text-amber-400"
                          >
                            <MilestoneIcon className="size-3" />
                            {ms.source}
                          </Badge>
                          {ms.reached_at && (
                            <span className="text-muted-foreground font-mono">
                              {new Date(ms.reached_at).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold">{ms.title}</p>
                        {ms.description && ms.description !== ms.title && (
                          <p className="text-muted-foreground text-xs">{ms.description}</p>
                        )}
                      </div>
                      <Badge variant="secondary" className="font-mono">
                        {ms.completed_task_count}/{ms.task_count} tasks
                      </Badge>
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <Card className="rounded-2xl p-5">
              <CardDescription>
                Public Goal Roadmap by @{roadmapQuery.data.data.owner_username}
              </CardDescription>
              <CardTitle className="mt-1 text-2xl font-bold">
                {roadmapQuery.data.data.goal.title}
              </CardTitle>
            </Card>
            <PublicGoalTreeItem node={roadmapQuery.data.data.goal} />
          </div>
        )}
      </main>
    </div>
  )
}
