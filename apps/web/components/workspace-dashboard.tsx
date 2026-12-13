"use client"

import * as React from "react"
import Link from "next/link"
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
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { cn } from "@workspace/ui/lib/utils"

import {
  FeaturedLimeProjectCard,
  RoadmapGanttWidget,
  VelocitySparklineWidget,
  WeekCalendarWidget,
} from "@/components/bento-widgets"
import { DatePicker } from "@/components/date-picker"
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BellIcon,
  CancelIcon,
  CheckIcon,
  GitCommitIcon,
  PlusIcon,
  SparklesIcon,
  TargetGraphIcon,
} from "@/components/icons"
import { NotchedCard } from "@/components/notched-card"
import { RetrospectivePanel } from "@/components/retrospective-panel"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"
import { toLocalIsoDate } from "@/lib/dates"
import { quickTaskFormSchema, type QuickTaskFormValues } from "@/lib/schemas"

type DashboardData = components["schemas"]["DashboardResponse"]

const PREVIEW_DASHBOARD: DashboardData = {
  kpis: {
    active_projects: 4,
    tasks_completed_this_week: 18,
    commits_matched: 26,
    pending_verifications: 2,
    stalled_tasks: 1,
    median_cycle_time_hours: 18.5,
    throughput_7d: 18,
  },
  projects: [
    {
      id: "00000000-0000-0000-0000-000000000101",
      user_id: "00000000-0000-0000-0000-000000000001",
      name: "Workspace Core",
      key_prefix: "CORE",
      description: "FastAPI backend, Postgres schema, and GitHub webhook commit sync.",
      accent_color: "#e2ff54",
      status: "active",
      is_public: true,
      public_slug: "core-roadmap",
      created_at: "2026-12-01T10:00:00Z",
      total_tasks: 12,
      completed_tasks: 9,
      progress_percent: 75.0,
      my_role: "owner",
      repos: [
        {
          id: "00000000-0000-0000-0000-000000000201",
          project_id: "00000000-0000-0000-0000-000000000101",
          github_repo_id: 1001,
          full_name: "you/workspace",
          default_branch: "main",
          last_synced_at: "2026-12-08T09:45:00Z",
          webhook_configured: true,
        },
      ],
    },
    {
      id: "00000000-0000-0000-0000-000000000102",
      user_id: "00000000-0000-0000-0000-000000000001",
      name: "Gemini Matcher",
      key_prefix: "AI",
      description: "Tier 2 semantic commit-to-task verification using Gemini Flash.",
      accent_color: "#ff9c38",
      status: "active",
      is_public: false,
      public_slug: null,
      created_at: "2026-12-02T10:00:00Z",
      total_tasks: 8,
      completed_tasks: 5,
      progress_percent: 62.5,
      my_role: "owner",
      repos: [
        {
          id: "00000000-0000-0000-0000-000000000202",
          project_id: "00000000-0000-0000-0000-000000000102",
          github_repo_id: 1002,
          full_name: "you/commit-ai",
          default_branch: "main",
          last_synced_at: "2026-12-08T09:20:00Z",
          webhook_configured: false,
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
      my_role: "owner",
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

const PRIORITY_LABELS: Record<"low" | "medium" | "high" | "urgent", string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
}

function FiveDotMeter({ percent }: { percent: number }) {
  const lit = Math.round((Math.min(100, Math.max(0, percent)) / 100) * 5)
  const palette = ["bg-[#ff9c38]", "bg-[#ff9c38]", "bg-[#e2ff54]", "bg-emerald-400", "bg-emerald-400"]
  return (
    <div className="flex items-center gap-1" aria-label={`${percent}% complete`}>
      {Array.from({ length: 5 }, (_, idx) => (
        <span
          key={idx}
          className={cn(
            "size-2 rounded-full",
            idx < lit ? palette[idx] : "bg-muted-foreground/25"
          )}
        />
      ))}
    </div>
  )
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "GitHub sign-in was cancelled. Click Login with GitHub whenever you are ready.",
  invalid_state: "Your sign-in session expired. Please try logging in with GitHub again.",
  oauth_failed: "Could not complete GitHub authentication. Please retry in a moment.",
  oauth_not_configured: "GitHub OAuth is not configured on this server.",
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
  const [showInteractivePreview, setShowInteractivePreview] = React.useState(true)
  const [authErrorCode, setAuthErrorCode] = React.useState<string | null>(null)
  const [onboardingDismissed, setOnboardingDismissed] = React.useState(false)

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const err = params.get("auth_error")
    if (err) {
      setAuthErrorCode(err)
      params.delete("auth_error")
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`
      window.history.replaceState({}, "", nextUrl)
    }
    try {
      if (window.localStorage.getItem("workspace.onboardingDismissed") === "1") {
        setOnboardingDismissed(true)
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, [])

  const quickForm = useForm<QuickTaskFormValues>({
    resolver: zodResolver(quickTaskFormSchema),
    defaultValues: {
      mode: "daily",
      project_id: "",
      title: "",
      description: "",
      priority: "medium",
      due_date: "",
    },
  })

  const watchedQuickMode = useWatch({ control: quickForm.control, name: "mode" })

  const authQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/me")
      if (error) throw error
      return data
    },
  })

  const isAuthenticated = Boolean(authQuery.data?.authenticated)
  const githubConnected = Boolean(authQuery.data?.github_connected)
  const localToday = toLocalIsoDate()

  React.useEffect(() => {
    if (authQuery.data?.user?.onboarding_completed) {
      setOnboardingDismissed(true)
    }
  }, [authQuery.data?.user?.onboarding_completed])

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

  const goalsQuery = useQuery({
    queryKey: ["goals-list"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/goals")
      if (error) throw error
      return data
    },
  })

  const activeData = isAuthenticated && dashboardQuery.data ? dashboardQuery.data : PREVIEW_DASHBOARD
  const authProjects = React.useMemo(
    () => (isAuthenticated ? (dashboardQuery.data?.projects ?? []) : []),
    [isAuthenticated, dashboardQuery.data?.projects]
  )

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

  const featuredProject = activeData.projects[0]

  const resetQuickTaskForm = React.useCallback(() => {
    quickForm.reset({
      mode: "daily",
      project_id: authProjects[0]?.id ?? "",
      title: "",
      description: "",
      priority: "medium",
      due_date: "",
    })
  }, [authProjects, quickForm])

  React.useEffect(() => {
    const currentId = quickForm.getValues("project_id")
    if (authProjects.length === 0) {
      if (currentId !== "") {
        quickForm.setValue("project_id", "")
      }
      if (quickForm.getValues("mode") === "project") {
        quickForm.setValue("mode", "daily")
      }
      return
    }
    if (!currentId || !authProjects.some((p) => p.id === currentId)) {
      const firstAuthProject = authProjects[0]
      if (firstAuthProject) {
        quickForm.setValue("project_id", firstAuthProject.id)
      }
    }
  }, [authProjects, quickForm])

  const projectItems = React.useMemo(() => {
    const map: Record<string, string> = {}
    for (const p of authProjects) {
      map[p.id] = `[${p.key_prefix}] ${p.name}`
    }
    return map
  }, [authProjects])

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

  async function handleQuickTaskCreate(values: QuickTaskFormValues) {
    if (!isAuthenticated) {
      setShowQuickTask(false)
      resetQuickTaskForm()
      return
    }
    if (values.mode === "project") {
      const targetProjectId = values.project_id || authProjects[0]?.id
      if (!targetProjectId || !authProjects.some((p) => p.id === targetProjectId)) {
        quickForm.setError("project_id", { message: "Select a valid project" })
        return
      }
      const { error } = await apiClient.POST("/api/v1/projects/{project_id}/tasks", {
        params: { path: { project_id: targetProjectId } },
        body: {
          title: values.title.trim(),
          description: values.description.trim() || null,
          status: "todo",
          priority: values.priority,
          due_date: values.due_date || null,
        },
      })
      if (error) {
        quickForm.setError("root", { message: "Could not create project task. Please try again." })
        return
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["project", targetProjectId] }),
        queryClient.invalidateQueries({ queryKey: ["project-tasks", targetProjectId] }),
      ])
    } else {
      const today = toLocalIsoDate()
      const { error } = await apiClient.POST("/api/v1/goals", {
        body: {
          horizon: "daily",
          period_start: today,
          period_end: today,
          title: values.title.trim(),
          metric_type: "boolean",
          current_value: 0,
          status: "todo",
          priority: values.priority,
          is_public: false,
          sort_order: 0,
        },
      })
      if (error) {
        quickForm.setError("root", { message: "Could not save daily goal. Please try again." })
        return
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["goals-tree"] }),
      ])
    }
    resetQuickTaskForm()
    setShowQuickTask(false)
  }

  const needsOnboarding =
    isAuthenticated &&
    !onboardingDismissed &&
    dashboardQuery.isSuccess &&
    goalsQuery.isSuccess &&
    (authProjects.length === 0 || (goalsQuery.data ?? []).length === 0)

  const hasLinkedRepo = authProjects.some((p) => p.repos.length > 0)
  const hasGoals = (goalsQuery.data ?? []).length > 0

  async function dismissOnboarding() {
    setOnboardingDismissed(true)
    try {
      window.localStorage.setItem("workspace.onboardingDismissed", "1")
    } catch {
      // Ignore storage access restrictions
    }
    if (isAuthenticated) {
      await apiClient.PATCH("/api/v1/auth/me", {
        body: { onboarding_completed: true, clear_auto_approve: false },
      })
      await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
    }
  }

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-7">
        {authErrorCode && (
          <Card className="border-destructive/30 bg-destructive/10 text-destructive flex-row items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <p className="text-xs font-medium">
              {AUTH_ERROR_MESSAGES[authErrorCode] ?? AUTH_ERROR_MESSAGES.oauth_failed}
            </p>
            <Button
              type="button"
              size="icon-lg"
              variant="ghost"
              aria-label="Dismiss auth notice"
              onClick={() => setAuthErrorCode(null)}
              className="rounded-full"
            >
              <CancelIcon />
            </Button>
          </Card>
        )}

        {!isAuthenticated && (
          <Card className="relative overflow-hidden rounded-[28px] border-white/10 bg-gradient-to-br from-[#16181f] via-[#121318] to-[#1a1814] p-6 text-white md:p-8">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl space-y-3">
                <Badge className="bg-[#ff9c38]/20 text-[#ff9c38]">
                  <SparklesIcon className="size-3.5" />
                  Proof-of-Work Project &amp; Goal Tracker
                </Badge>
                <h1 className="font-heading text-3xl font-extrabold tracking-tight md:text-4xl">
                  Ship code on GitHub. Watch your tasks &amp; yearly goals complete themselves.
                </h1>
                <p className="text-sm text-neutral-300">
                  Link your repositories for instant commit &amp; PR verification with Gemini
                  Flash, break down Yearly goals to Daily actions, and publish live roadmaps at{" "}
                  <code className="font-mono text-[#e2ff54]">/p/[slug]</code>.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    size="lg"
                    nativeButton={false}
                    render={<a href="/api/v1/auth/github/login" />}
                    className="rounded-full bg-[#e2ff54] font-bold text-neutral-950 hover:bg-[#d5f445]"
                  >
                    Login with GitHub
                    <ArrowRightIcon />
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    onClick={() => setShowInteractivePreview((prev) => !prev)}
                    className="rounded-full border-white/20 bg-white/5 text-white hover:bg-white/15"
                  >
                    {showInteractivePreview ? "Hide Interactive Preview" : "Explore Interactive Preview"}
                  </Button>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3 lg:w-[420px] lg:grid-cols-1">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[#e2ff54]">
                    <GitCommitIcon className="size-4" />
                    Two-Tier Commit Sync
                  </div>
                  <p className="mt-1 text-neutral-300">
                    Deterministic key matching plus Gemini semantic review &amp; merge milestones.
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[#ff9c38]">
                    <TargetGraphIcon className="size-4" />
                    Yearly → Daily Cascade
                  </div>
                  <p className="mt-1 text-neutral-300">
                    Connect 12-month ambitions directly to weekly sprints and daily check-ins.
                  </p>
                </div>
              </div>
            </div>
          </Card>
        )}

        {needsOnboarding && (
          <Card className="border-primary/25 bg-primary/5 gap-4 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-base font-bold">Getting Started Checklist</h2>
                <p className="text-muted-foreground text-xs">
                  Complete these three steps to activate automated GitHub commit verification.
                </p>
              </div>
              <Button
                type="button"
                size="lg"
                variant="ghost"
                onClick={dismissOnboarding}
                className="rounded-full"
              >
                Dismiss
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="border-border bg-card flex items-center justify-between rounded-xl border p-3 text-xs">
                <span className="font-medium">1. Connect GitHub</span>
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                >
                  <CheckIcon />
                  Done
                </Badge>
              </div>
              <Link
                href="/projects"
                className="border-border bg-card hover:bg-muted flex items-center justify-between rounded-xl border p-3 text-xs transition-colors"
              >
                <span className="font-medium">2. Create project &amp; link repo</span>
                <Badge variant={hasLinkedRepo ? "default" : "secondary"}>
                  {hasLinkedRepo ? "Done" : "Open"}
                </Badge>
              </Link>
              <Link
                href="/goals"
                className="border-border bg-card hover:bg-muted flex items-center justify-between rounded-xl border p-3 text-xs transition-colors"
              >
                <span className="font-medium">3. Set your yearly goal</span>
                <Badge variant={hasGoals ? "default" : "secondary"}>
                  {hasGoals ? "Done" : "Open"}
                </Badge>
              </Link>
            </div>
          </Card>
        )}

        {(isAuthenticated || showInteractivePreview) && (
        <>
        {/* Hero Header Row matching Image 1 */}
        <section className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-4">
            {isAuthenticated ? (
              <h1 className="font-heading text-3xl font-extrabold tracking-tight uppercase md:text-4xl">
                W<span className="text-[#ff9c38]">O</span>RKSPACE
              </h1>
            ) : (
              <h2 className="font-heading text-3xl font-extrabold tracking-tight uppercase md:text-4xl">
                W<span className="text-[#ff9c38]">O</span>RKSPACE
              </h2>
            )}
            <Button
              type="button"
              size="lg"
              onClick={() => setShowQuickTask((prev) => !prev)}
              className="rounded-full bg-white px-4 text-xs font-bold text-neutral-950 shadow-xs hover:bg-white/90"
            >
              <PlusIcon />
              New Task
            </Button>
            {!isAuthenticated && (
              <Badge variant="outline" className="h-6 px-3 text-[11px]">
                Preview Mode · Sample Workspace Data
              </Badge>
            )}
            {isAuthenticated && !githubConnected && (
              <Button
                size="lg"
                variant="outline"
                nativeButton={false}
                render={<a href="/api/v1/auth/github/login" />}
                className="rounded-full"
              >
                Connect GitHub
              </Button>
            )}
          </div>

          {/* Bold KPI Counters with delta badges (Image 1) */}
          <div className="flex flex-wrap items-center gap-6 sm:gap-8">
            <div className="flex items-start gap-2">
              <span className="text-3xl font-bold tracking-tight tabular-nums">
                {activeData.kpis.active_projects}
              </span>
              <div className="flex flex-col gap-0.5">
                <Badge className="h-4 bg-[#ff9c38]/20 px-1.5 font-mono text-[10px] font-bold text-[#ff9c38]">
                  active
                </Badge>
                <span className="text-muted-foreground text-xs">Projects</span>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <span className="text-3xl font-bold tracking-tight tabular-nums">
                {activeData.kpis.tasks_completed_this_week}
              </span>
              <div className="flex flex-col gap-0.5">
                <Badge className="h-4 bg-[#e2ff54]/20 px-1.5 font-mono text-[10px] font-bold text-[#e2ff54]">
                  7d
                </Badge>
                <span className="text-muted-foreground text-xs">Tasks Done</span>
              </div>
            </div>

            <div className="flex items-start gap-2">
              <span className="text-3xl font-bold tracking-tight tabular-nums">
                {activeData.kpis.commits_matched}
              </span>
              <div className="flex flex-col gap-0.5">
                <Badge className="h-4 bg-emerald-500/20 px-1.5 font-mono text-[10px] font-bold text-emerald-400">
                  git
                </Badge>
                <span className="text-muted-foreground text-xs">Matched</span>
              </div>
            </div>
          </div>
        </section>

        <Dialog
          open={showQuickTask}
          onOpenChange={(open) => {
            setShowQuickTask(open)
            if (!open) resetQuickTaskForm()
          }}
        >
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>New Task</DialogTitle>
              <DialogDescription>
                Add a daily focus goal for today or create a tracked task inside a project.
              </DialogDescription>
            </DialogHeader>

            <Tabs
              value={watchedQuickMode}
              onValueChange={(val) => {
                if (val === "daily" || val === "project") {
                  quickForm.setValue("mode", val, { shouldValidate: true })
                }
              }}
            >
              <TabsList className="grid w-full grid-cols-2 rounded-full">
                <TabsTrigger value="daily" className="rounded-full">
                  Daily Goal
                </TabsTrigger>
                <TabsTrigger
                  value="project"
                  disabled={authProjects.length === 0}
                  className="rounded-full"
                >
                  Project Task
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <form
              onSubmit={quickForm.handleSubmit(handleQuickTaskCreate)}
              noValidate
              className="space-y-4"
            >
              <FieldGroup className="gap-3">
                {watchedQuickMode === "project" && (
                  <Controller
                    control={quickForm.control}
                    name="project_id"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="quick-task-project">Project</FieldLabel>
                        <Select
                          value={field.value || authProjects[0]?.id || ""}
                          items={projectItems}
                          onValueChange={(val) => {
                            if (val) field.onChange(val)
                          }}
                        >
                          <SelectTrigger
                            id="quick-task-project"
                            aria-invalid={fieldState.invalid}
                            className="w-full rounded-xl data-[size=default]:h-9"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent alignItemWithTrigger={false}>
                            <SelectGroup>
                              {authProjects.map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  [{p.key_prefix}] {p.name}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />
                )}

                <Controller
                  control={quickForm.control}
                  name="title"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="quick-task-title">Title</FieldLabel>
                      <Input
                        {...field}
                        id="quick-task-title"
                        autoFocus
                        aria-invalid={fieldState.invalid}
                        placeholder={
                          !isAuthenticated
                            ? "Sign in with GitHub to save tasks — type to preview..."
                            : watchedQuickMode === "project"
                              ? "e.g. Implement webhook signature check"
                              : "Add a daily goal task for today..."
                        }
                        className="h-9 rounded-xl"
                      />
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />

                {watchedQuickMode === "project" && (
                  <Controller
                    control={quickForm.control}
                    name="description"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="quick-task-description">
                          Description (optional)
                        </FieldLabel>
                        <Input
                          {...field}
                          id="quick-task-description"
                          aria-invalid={fieldState.invalid}
                          placeholder="Notes or commit hints"
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <Controller
                    control={quickForm.control}
                    name="priority"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="quick-task-priority">Priority</FieldLabel>
                        <Select
                          value={field.value}
                          items={PRIORITY_LABELS}
                          onValueChange={(val) => {
                            if (val) {
                              field.onChange(val as "low" | "medium" | "high" | "urgent")
                            }
                          }}
                        >
                          <SelectTrigger
                            id="quick-task-priority"
                            aria-invalid={fieldState.invalid}
                            className="w-full rounded-xl data-[size=default]:h-9"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent alignItemWithTrigger={false}>
                            <SelectGroup>
                              <SelectItem value="urgent">Urgent</SelectItem>
                              <SelectItem value="high">High</SelectItem>
                              <SelectItem value="medium">Medium</SelectItem>
                              <SelectItem value="low">Low</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />

                  {watchedQuickMode === "project" && (
                    <Controller
                      control={quickForm.control}
                      name="due_date"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="quick-task-due-date">
                            Due date (optional)
                          </FieldLabel>
                          <DatePicker
                            id="quick-task-due-date"
                            value={field.value}
                            onChange={field.onChange}
                            placeholder="Due date"
                            allowClear
                            ariaInvalid={fieldState.invalid}
                            className="h-9 text-xs"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />
                  )}
                </div>
              </FieldGroup>

              {quickForm.formState.errors.root && (
                <FieldError errors={[quickForm.formState.errors.root]} />
              )}

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => {
                    setShowQuickTask(false)
                    resetQuickTaskForm()
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="lg"
                  disabled={quickForm.formState.isSubmitting}
                  className="rounded-xl"
                >
                  <PlusIcon />
                  {quickForm.formState.isSubmitting
                    ? "Saving..."
                    : watchedQuickMode === "project"
                      ? "Create Project Task"
                      : "Save Daily Task"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Bento Overview Row (Image 3 aesthetic) */}
        <section className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4">
            {featuredProject ? (
              <FeaturedLimeProjectCard
                project={featuredProject}
                href={isAuthenticated ? `/projects/${featuredProject.id}` : "/projects"}
              />
            ) : (
              <Card className="h-full min-h-[210px] justify-between rounded-[26px] p-5">
                <p className="text-sm font-semibold">Create your first project</p>
                <Link href="/projects">
                  <Button size="lg" className="rounded-full">
                    Go to Projects
                    <ArrowRightIcon />
                  </Button>
                </Link>
              </Card>
            )}
          </div>

          <div className="lg:col-span-3">
            <WeekCalendarWidget todayTaskCount={activeData.today_tasks.length} />
          </div>

          <div className="lg:col-span-3">
            <RoadmapGanttWidget
              projects={activeData.projects}
              isAuthenticated={isAuthenticated}
            />
          </div>

          <div className="lg:col-span-2">
            <VelocitySparklineWidget
              commitsMatched={activeData.kpis.commits_matched}
              tasksDone={activeData.kpis.tasks_completed_this_week}
            />
          </div>
        </section>

        {/* Verify from Commits Strip (Tier 2 Gemini AI) */}
        {visibleVerifications.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2.5">
              <Badge
                variant="outline"
                className="h-7 border-[#ff9c38]/40 bg-[#ff9c38]/10 px-3.5 text-xs font-semibold text-[#ff9c38]"
              >
                Verify from Commits ({visibleVerifications.length})
              </Badge>
              <span className="text-muted-foreground hidden text-xs sm:inline">
                Gemini matched recent GitHub commits to open tasks
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {visibleVerifications.map((item) => (
                <NotchedCard
                  key={item.link_id}
                  variant="dark"
                  notchActions={
                    <Badge
                      variant="outline"
                      className="h-7 px-2.5 font-mono text-[11px] font-bold text-[#ff9c38]"
                    >
                      {Math.round(item.confidence * 100)}%
                    </Badge>
                  }
                >
                  <div className="space-y-2 pr-16">
                    <p className="font-mono text-xs text-[#ff9c38]">
                      {item.task_key} · {item.project_name}
                    </p>
                    <h3 className="text-sm font-semibold">{item.task_title}</h3>
                    <p className="text-muted-foreground font-mono text-[11px]">
                      {item.commit_sha.slice(0, 7)} — {item.commit_message}
                    </p>
                    {item.ai_reasoning && (
                      <p className="text-muted-foreground text-xs">{item.ai_reasoning}</p>
                    )}
                  </div>
                  <div className="mt-4 flex items-center gap-2">
                    <Button
                      size="lg"
                      className="rounded-full px-3.5"
                      onClick={() => handleReview(item.link_id, "approve")}
                    >
                      Approve &amp; Complete
                    </Button>
                    <Button
                      size="lg"
                      variant="ghost"
                      className="rounded-full"
                      onClick={() => handleReview(item.link_id, "dismiss")}
                    >
                      Dismiss
                    </Button>
                  </div>
                </NotchedCard>
              ))}
            </div>
          </section>
        )}

        {/* Active Projects Section (Image 1 "New leads" style) */}
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <Badge variant="outline" className="h-7 px-4 text-xs font-semibold">
                Active Projects <span className="ml-1 text-[#ff9c38]">{filteredProjects.length}</span>
              </Badge>
              <Link
                href="/projects"
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
              >
                Manage all
                <ArrowRightIcon className="size-3.5" />
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "active", "synced", "public"] as const).map((filter) => (
                <Button
                  key={filter}
                  type="button"
                  size="lg"
                  variant={projectFilter === filter ? "default" : "outline"}
                  onClick={() => setProjectFilter(filter)}
                  className={cn(
                    "rounded-full px-3.5 capitalize",
                    projectFilter === filter && "bg-foreground text-background hover:bg-foreground/90"
                  )}
                >
                  {filter}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredProjects.map((project) => {
              const targetHref = isAuthenticated ? `/projects/${project.id}` : "/projects"
              return (
                <NotchedCard
                  key={project.id}
                  variant="dark"
                  className="hover:border-foreground/25"
                  notchActions={
                    <Link
                      href={targetHref}
                      aria-label={`Open ${project.name}`}
                      className="border-border bg-card text-foreground hover:bg-muted flex size-10 items-center justify-center rounded-full border transition-colors"
                    >
                      <ArrowUpRightIcon className="size-4" />
                    </Link>
                  }
                >
                  <div className="space-y-3 pr-14">
                    <div className="flex items-center gap-2.5">
                      <span className="bg-muted text-foreground flex size-9 items-center justify-center rounded-full font-mono text-xs font-bold">
                        {project.key_prefix}
                      </span>
                      <div className="min-w-0">
                        <Link href={targetHref} className="card-link block">
                          <h3 className="truncate text-base font-semibold">{project.name}</h3>
                        </Link>
                        <p className="text-muted-foreground text-xs capitalize">
                          {project.status} · {project.completed_tasks}/{project.total_tasks} tasks
                        </p>
                      </div>
                    </div>

                    {project.description && (
                      <p className="text-muted-foreground line-clamp-2 text-xs">
                        {project.description}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex items-end justify-between gap-2 pt-2">
                    <div className="flex flex-wrap gap-1.5">
                      {project.repos.length > 0 ? (
                        project.repos.map((r) => (
                          <Badge key={r.id} variant="outline" className="font-mono text-[10px]">
                            {r.full_name}
                          </Badge>
                        ))
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground text-[10px]">
                          No Repo Linked
                        </Badge>
                      )}
                      {project.is_public && (
                        <Badge
                          variant="outline"
                          className="border-sky-500/30 bg-sky-500/10 text-[10px] text-sky-400"
                        >
                          Public
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      <span className="text-muted-foreground font-mono text-[10px]">
                        {project.progress_percent}%
                      </span>
                      <FiveDotMeter percent={project.progress_percent} />
                    </div>
                  </div>
                </NotchedCard>
              )
            })}
          </div>
        </section>

        {/* Today's Tasks Section (Image 1 "Today's Tasks" with vibrant orange lead card) */}
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <Badge variant="outline" className="h-7 px-4 text-xs font-semibold">
                Today&apos;s Tasks <span className="ml-1 text-[#ff9c38]">{filteredTasks.length}</span>
              </Badge>
              <Link
                href="/goals"
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
              >
                Open Goal Canvas
                <ArrowRightIcon className="size-3.5" />
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "urgent", "high", "medium", "low"] as const).map((level) => (
                <Button
                  key={level}
                  type="button"
                  size="lg"
                  variant={priorityFilter === level ? "default" : "outline"}
                  onClick={() => setPriorityFilter(level)}
                  className={cn(
                    "rounded-full px-3.5 capitalize",
                    priorityFilter === level && "bg-foreground text-background hover:bg-foreground/90"
                  )}
                >
                  {level}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {filteredTasks.map((task, idx) => {
              const highlight = idx === 0 && (task.priority === "urgent" || task.priority === "high")
              const taskHref =
                task.source === "project" && task.project_id && isAuthenticated
                  ? `/projects/${task.project_id}`
                  : task.source === "goal"
                    ? "/goals"
                    : "/projects"
              return (
                <NotchedCard
                  key={task.id}
                  variant={highlight ? "orange" : "dark"}
                  notchActions={
                    <>
                      <span
                        className="border-border bg-card text-foreground flex size-9 items-center justify-center rounded-full border"
                        aria-hidden="true"
                      >
                        <BellIcon className="size-3.5" />
                      </span>
                      <Link
                        href={taskHref}
                        aria-label={`Open ${task.title}`}
                        className="border-border bg-card text-foreground hover:bg-muted flex size-9 items-center justify-center rounded-full border transition-colors"
                      >
                        <ArrowUpRightIcon className="size-3.5" />
                      </Link>
                    </>
                  }
                >
                  <div className="space-y-2.5 pr-20">
                    <Badge
                      variant="secondary"
                      className={cn(
                        "text-[10px] font-bold uppercase",
                        highlight
                          ? "bg-black/15 text-neutral-950"
                          : task.source === "project"
                            ? "bg-muted text-foreground"
                            : "bg-emerald-500/15 text-emerald-400"
                      )}
                    >
                      {task.source === "project" ? "Project Task" : "Daily Goal"}
                    </Badge>

                    <Link href={taskHref} className="card-link block">
                      <h4 className="text-sm leading-snug font-bold">{task.title}</h4>
                    </Link>

                    <p
                      className={cn(
                        "text-xs",
                        highlight ? "text-neutral-900/80" : "text-muted-foreground"
                      )}
                    >
                      {task.subtitle}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 pt-2 text-[11px]">
                    <Badge
                      variant={highlight ? "secondary" : "outline"}
                      className={cn(
                        "capitalize",
                        highlight && "bg-black/15 text-neutral-950"
                      )}
                    >
                      {task.status.replace("_", " ")}
                    </Badge>
                    <span
                      className={cn(
                        "font-mono capitalize",
                        highlight ? "font-bold text-neutral-950" : "text-muted-foreground"
                      )}
                    >
                      {task.priority}
                    </span>
                  </div>
                </NotchedCard>
              )
            })}
          </div>
        </section>

        <RetrospectivePanel isAuthenticated={isAuthenticated} />
        </>
        )}

        <footer className="border-border text-muted-foreground flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs">
          <span>Workspace · Proof-of-Work Project &amp; Goal Manager</span>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-foreground hover:underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-foreground hover:underline">
              Terms of Service
            </Link>
          </div>
        </footer>
      </div>
    </WorkspaceShell>
  )
}
