"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

type DashboardData = components["schemas"]["DashboardResponse"]

const PREVIEW_DASHBOARD: DashboardData = {
  kpis: {
    active_projects: 4,
    tasks_completed_this_week: 18,
    commits_matched: 26,
    pending_verifications: 2,
  },
  projects: [
    {
      id: "00000000-0000-0000-0000-000000000101",
      user_id: "00000000-0000-0000-0000-000000000001",
      name: "Workspace Core",
      key_prefix: "CORE",
      description: "FastAPI backend, Neon Postgres schema, and GitHub webhook sync.",
      accent_color: "#84cc16",
      status: "active",
      is_public: true,
      public_slug: "core-roadmap",
      created_at: "2026-12-01T10:00:00Z",
      total_tasks: 12,
      completed_tasks: 8,
      progress_percent: 66.7,
      repos: [
        {
          id: "00000000-0000-0000-0000-000000000201",
          project_id: "00000000-0000-0000-0000-000000000101",
          github_repo_id: 1001,
          full_name: "you/workspace",
          default_branch: "main",
          last_synced_at: "2026-12-08T09:45:00Z",
        },
      ],
    },
    {
      id: "00000000-0000-0000-0000-000000000102",
      user_id: "00000000-0000-0000-0000-000000000001",
      name: "Gemini Matcher",
      key_prefix: "AI",
      description: "Tier 2 semantic commit-to-task verification using Gemini Flash.",
      accent_color: "#f59e0b",
      status: "active",
      is_public: false,
      public_slug: null,
      created_at: "2026-12-02T10:00:00Z",
      total_tasks: 8,
      completed_tasks: 6,
      progress_percent: 75.0,
      repos: [
        {
          id: "00000000-0000-0000-0000-000000000202",
          project_id: "00000000-0000-0000-0000-000000000102",
          github_repo_id: 1002,
          full_name: "you/commit-ai",
          default_branch: "main",
          last_synced_at: "2026-12-08T09:20:00Z",
        },
      ],
    },
    {
      id: "00000000-0000-0000-0000-000000000103",
      user_id: "00000000-0000-0000-0000-000000000001",
      name: "Public Roadmaps",
      key_prefix: "PUB",
      description: "Shareable /p/[slug] progress pages for build-in-public makers.",
      accent_color: "#38bdf8",
      status: "paused",
      is_public: true,
      public_slug: "public-roadmaps",
      created_at: "2026-12-03T10:00:00Z",
      total_tasks: 6,
      completed_tasks: 2,
      progress_percent: 33.3,
      repos: [],
    },
  ],
  pending_verifications: [
    {
      link_id: "00000000-0000-0000-0000-000000000301",
      task_id: "00000000-0000-0000-0000-000000000401",
      task_key: "CORE-9",
      task_title: "Normalize Neon sslmode query params for asyncpg",
      project_id: "00000000-0000-0000-0000-000000000101",
      project_name: "Workspace Core",
      commit_sha: "a91f4c2d88e1b0",
      commit_message: "fix(db): strip sslmode & channel_binding before asyncpg connect",
      commit_url: "https://github.com",
      confidence: 0.94,
      ai_reasoning:
        "Commit updates database URL normalization to strip sslmode and enable SSL in connect_args.",
      created_at: "2026-12-08T09:42:00Z",
    },
    {
      link_id: "00000000-0000-0000-0000-000000000302",
      task_id: "00000000-0000-0000-0000-000000000402",
      task_key: "AI-4",
      task_title: "Skip merge and dependabot commits before calling Gemini",
      project_id: "00000000-0000-0000-0000-000000000102",
      project_name: "Gemini Matcher",
      commit_sha: "7c31b0e112f4a9",
      commit_message: "perf(matcher): add noise commit guard for bots and merges",
      commit_url: "https://github.com",
      confidence: 0.89,
      ai_reasoning:
        "Adds is_noise_commit filter to bypass AI evaluation on bot authors and merge commits.",
      created_at: "2026-12-08T09:15:00Z",
    },
  ],
  today_tasks: [
    {
      id: "00000000-0000-0000-0000-000000000501",
      source: "project",
      title: "Configure GitHub App webhook endpoint in repo settings",
      subtitle: "CORE-11 · Workspace Core",
      status: "in_progress",
      priority: "urgent",
      due_date: "2026-12-08",
      scheduled_start: null,
      scheduled_end: null,
      task_key: "CORE-11",
      project_id: "00000000-0000-0000-0000-000000000101",
      goal_id: null,
    },
    {
      id: "00000000-0000-0000-0000-000000000502",
      source: "goal",
      title: "Ship 2 focused commits toward Q4 SaaS Launch",
      subtitle: "Daily Goal · 2026 Yearly Goal",
      status: "todo",
      priority: "high",
      due_date: "2026-12-08",
      scheduled_start: null,
      scheduled_end: null,
      task_key: null,
      project_id: null,
      goal_id: "00000000-0000-0000-0000-000000000601",
    },
    {
      id: "00000000-0000-0000-0000-000000000503",
      source: "project",
      title: "Add confidence threshold slider to user preferences",
      subtitle: "AI-7 · Gemini Matcher",
      status: "todo",
      priority: "medium",
      due_date: "2026-12-08",
      scheduled_start: null,
      scheduled_end: null,
      task_key: "AI-7",
      project_id: "00000000-0000-0000-0000-000000000102",
      goal_id: null,
    },
    {
      id: "00000000-0000-0000-0000-000000000504",
      source: "goal",
      title: "30 min system design reading + notes",
      subtitle: "Daily Goal · Weekly Learning",
      status: "todo",
      priority: "low",
      due_date: "2026-12-08",
      scheduled_start: null,
      scheduled_end: null,
      task_key: null,
      project_id: null,
      goal_id: "00000000-0000-0000-0000-000000000602",
    },
  ],
}

export function WorkspaceDashboard() {
  const queryClient = useQueryClient()
  const [projectFilter, setProjectFilter] = React.useState<"all" | "active" | "synced" | "public">(
    "all"
  )
  const [priorityFilter, setPriorityFilter] = React.useState<
    "all" | "urgent" | "high" | "medium" | "low"
  >("all")
  const [dismissedPreviewIds, setDismissedPreviewIds] = React.useState<string[]>([])
  const [showQuickTask, setShowQuickTask] = React.useState(false)
  const [quickTitle, setQuickTitle] = React.useState("")
  const [quickPriority, setQuickPriority] = React.useState<"low" | "medium" | "high" | "urgent">(
    "medium"
  )

  const authQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/me")
      if (error) throw error
      return data
    },
  })

  const isAuthenticated = Boolean(authQuery.data?.authenticated)

  const dashboardQuery = useQuery({
    queryKey: ["dashboard"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/dashboard")
      if (error) throw error
      return data
    },
  })

  const activeData = isAuthenticated && dashboardQuery.data ? dashboardQuery.data : PREVIEW_DASHBOARD

  const visibleVerifications = activeData.pending_verifications.filter(
    (item) => !dismissedPreviewIds.includes(item.link_id)
  )

  const filteredProjects = activeData.projects.filter((project) => {
    if (projectFilter === "active") return project.status === "active"
    if (projectFilter === "synced") return project.repos.length > 0
    if (projectFilter === "public") return project.is_public
    return true
  })

  const filteredTasks = activeData.today_tasks.filter((task) => {
    if (priorityFilter === "all") return true
    return task.priority === priorityFilter
  })

  async function handleReview(linkId: string, decision: "approve" | "dismiss") {
    if (!isAuthenticated) {
      setDismissedPreviewIds((prev) => [...prev, linkId])
      return
    }
    await apiClient.POST("/api/v1/tasks/verifications/{link_id}/review", {
      params: { path: { link_id: linkId } },
      body: { decision },
    })
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  async function handleQuickGoalCreate(event: React.FormEvent) {
    event.preventDefault()
    if (!quickTitle.trim()) return
    if (!isAuthenticated) {
      setShowQuickTask(false)
      setQuickTitle("")
      return
    }
    const today = new Date().toISOString().slice(0, 10)
    await apiClient.POST("/api/v1/goals", {
      body: {
        horizon: "daily",
        period_start: today,
        period_end: today,
        title: quickTitle.trim(),
        metric_type: "boolean",
        current_value: 0,
        status: "todo",
        priority: quickPriority,
        is_public: false,
        sort_order: 0,
      },
    })
    setQuickTitle("")
    setShowQuickTask(false)
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  return (
    <WorkspaceShell onNewTask={() => setShowQuickTask((prev) => !prev)}>
      <div className="flex flex-col gap-6">
        {/* Top title + KPI strip */}
        <section className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="font-heading text-2xl font-bold tracking-tight md:text-3xl">
                WORKSPACE
              </h1>
              {!isAuthenticated && (
                <span className="border-border bg-card text-muted-foreground rounded-full border px-2.5 py-0.5 text-[11px]">
                  Interactive Preview · Sign in with GitHub to sync live repos
                </span>
              )}
            </div>
            <p className="text-muted-foreground text-xs md:text-sm">
              Track software projects with GitHub commit verification alongside your Yearly → Daily
              personal goals.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-5">
            <div className="border-border bg-card rounded-2xl border px-3.5 py-2.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tabular-nums">
                  {activeData.kpis.active_projects}
                </span>
                <span className="text-primary text-[11px] font-medium">active</span>
              </div>
              <p className="text-muted-foreground text-[11px]">Projects</p>
            </div>
            <div className="border-border bg-card rounded-2xl border px-3.5 py-2.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tabular-nums">
                  {activeData.kpis.tasks_completed_this_week}
                </span>
                <span className="text-emerald-400 text-[11px] font-medium">7d</span>
              </div>
              <p className="text-muted-foreground text-[11px]">Tasks Done</p>
            </div>
            <div className="border-border bg-card rounded-2xl border px-3.5 py-2.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tabular-nums">
                  {activeData.kpis.commits_matched}
                </span>
                <span className="text-amber-400 text-[11px] font-medium">git</span>
              </div>
              <p className="text-muted-foreground text-[11px]">Commits Matched</p>
            </div>
          </div>
        </section>

        {showQuickTask && (
          <form
            onSubmit={handleQuickGoalCreate}
            className="border-primary/30 bg-card flex flex-wrap items-center gap-2 rounded-2xl border p-3"
          >
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={
                isAuthenticated
                  ? "Add a daily goal task for today..."
                  : "Sign in with GitHub to save tasks — type to preview..."
              }
              className="border-border bg-background min-w-60 flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
            />
            <select
              value={quickPriority}
              onChange={(e) =>
                setQuickPriority(e.target.value as "low" | "medium" | "high" | "urgent")
              }
              className="border-border bg-background rounded-xl border px-2.5 py-1.5 text-xs"
            >
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <Button type="submit" size="sm">
              Save Daily Task
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowQuickTask(false)}>
              Cancel
            </Button>
          </form>
        )}

        {/* Verify from Commits Strip (Tier 2 Gemini AI) */}
        {visibleVerifications.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="border-amber-500/40 bg-amber-500/10 text-amber-300 rounded-full border px-3 py-1 text-xs font-medium">
                  Verify from Commits ({visibleVerifications.length})
                </span>
                <span className="text-muted-foreground hidden text-xs sm:inline">
                  Gemini matched recent GitHub commits to open tasks
                </span>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {visibleVerifications.map((item) => (
                <div
                  key={item.link_id}
                  className="border-amber-500/30 bg-card flex flex-col justify-between gap-3 rounded-2xl border p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-amber-300">
                        {item.task_key} · {item.project_name}
                      </span>
                      <span className="bg-amber-500/15 text-amber-300 rounded-full px-2 py-0.5 font-mono text-[11px]">
                        {Math.round(item.confidence * 100)}% match
                      </span>
                    </div>
                    <p className="text-sm font-semibold">{item.task_title}</p>
                    <p className="text-muted-foreground font-mono text-[11px]">
                      {item.commit_sha.slice(0, 7)} — {item.commit_message}
                    </p>
                    {item.ai_reasoning && (
                      <p className="text-muted-foreground text-xs">{item.ai_reasoning}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" onClick={() => handleReview(item.link_id, "approve")}>
                      Approve &amp; Complete
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleReview(item.link_id, "dismiss")}
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Active Projects Grid */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="border-border bg-card rounded-full border px-3 py-1 text-xs font-medium">
                Active Projects ({filteredProjects.length})
              </span>
              <Link href="/projects" className="text-primary text-xs hover:underline">
                Manage all →
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "active", "synced", "public"] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setProjectFilter(filter)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs capitalize transition-colors",
                    projectFilter === filter
                      ? "border-foreground bg-foreground text-background font-medium"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {filter}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {filteredProjects.map((project) => (
              <Link
                key={project.id}
                href={isAuthenticated ? `/projects/${project.id}` : "/projects"}
                className="border-border bg-card flex flex-col justify-between gap-4 rounded-2xl border p-4 transition-colors hover:border-white/20"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="bg-muted text-foreground rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold">
                      {project.key_prefix}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {project.is_public && (
                        <span className="border-sky-500/30 bg-sky-500/10 text-sky-300 rounded-full border px-2 py-0.5">
                          Public
                        </span>
                      )}
                      <span className="text-muted-foreground capitalize">{project.status}</span>
                    </div>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold">{project.name}</h3>
                    {project.description && (
                      <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">
                        {project.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">
                      {project.completed_tasks}/{project.total_tasks} tasks
                    </span>
                    <span className="font-mono font-medium">{project.progress_percent}%</span>
                  </div>
                  <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full">
                    <div
                      className="bg-primary h-full rounded-full transition-all"
                      style={{ width: `${Math.min(100, project.progress_percent)}%` }}
                    />
                  </div>
                  <div className="text-muted-foreground flex items-center justify-between pt-1 text-[11px]">
                    <span>
                      {project.repos.length > 0
                        ? project.repos.map((r) => r.full_name).join(", ")
                        : "No GitHub repo linked"}
                    </span>
                    <span className="text-primary font-medium">Open →</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Today's Tasks Unified Feed */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="border-border bg-card rounded-full border px-3 py-1 text-xs font-medium">
                Today&apos;s Tasks ({filteredTasks.length})
              </span>
              <Link href="/goals" className="text-primary text-xs hover:underline">
                View Yearly → Daily Goals →
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "urgent", "high", "medium", "low"] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setPriorityFilter(level)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs capitalize transition-colors",
                    priorityFilter === level
                      ? "border-foreground bg-foreground text-background font-medium"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {filteredTasks.map((task, idx) => {
              const highlight = idx === 0 && task.priority === "urgent"
              return (
                <div
                  key={task.id}
                  className={cn(
                    "flex flex-col justify-between gap-3 rounded-2xl border p-4",
                    highlight
                      ? "border-primary/40 bg-primary text-primary-foreground"
                      : "border-border bg-card text-card-foreground"
                  )}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 font-medium uppercase",
                          highlight
                            ? "bg-black/15 text-primary-foreground"
                            : task.source === "project"
                              ? "bg-muted text-foreground"
                              : "bg-emerald-500/15 text-emerald-300"
                        )}
                      >
                        {task.source === "project" ? "Project" : "Daily Goal"}
                      </span>
                      <span className="font-mono capitalize">{task.priority}</span>
                    </div>
                    <h4 className="text-sm leading-snug font-semibold">{task.title}</h4>
                    <p
                      className={cn(
                        "text-xs",
                        highlight ? "text-primary-foreground/80" : "text-muted-foreground"
                      )}
                    >
                      {task.subtitle}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 capitalize",
                        highlight ? "border-black/20 bg-black/10" : "border-border bg-background/50"
                      )}
                    >
                      {task.status.replace("_", " ")}
                    </span>
                    {task.due_date && <span className="font-mono">{task.due_date}</span>}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </WorkspaceShell>
  )
}
