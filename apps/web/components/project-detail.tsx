"use client"

import * as React from "react"
import Link from "next/link"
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
import { Progress } from "@workspace/ui/components/progress"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Switch } from "@workspace/ui/components/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs"
import { cn } from "@workspace/ui/lib/utils"

import { DatePicker } from "@/components/date-picker"
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  CancelIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  EditIcon,
  GitCommitIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  LinkIcon,
  MilestoneIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  UsersIcon,
  WebhookIcon,
} from "@/components/icons"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"
import { toLocalIsoDate } from "@/lib/dates"
import {
  milestoneFormSchema,
  projectEditFormSchema,
  projectMemberFormSchema,
  projectTaskFormSchema,
  type MilestoneFormValues,
  type ProjectEditFormValues,
  type ProjectMemberFormValues,
  type ProjectTaskFormValues,
} from "@/lib/schemas"

type ProjectStatus = components["schemas"]["ProjectRead"]["status"]
type TaskStatus = components["schemas"]["TaskRead"]["status"]
type PriorityLevel = components["schemas"]["TaskRead"]["priority"]
type TaskRead = components["schemas"]["TaskRead"]
type MilestoneRead = components["schemas"]["ProjectMilestoneRead"]
type RepoWebhookSetupResponse = components["schemas"]["RepoWebhookSetupResponse"]
type ProjectTab = "tasks" | "milestones" | "commits" | "pull_requests"

const PROJECT_TABS: readonly ProjectTab[] = ["tasks", "milestones", "commits", "pull_requests"]
const ACCENT_SWATCHES = ["#e2ff54", "#ff9c38", "#38bdf8", "#a855f7", "#10b981", "#f43f5e"] as const

function isProjectTab(value: unknown): value is ProjectTab {
  return typeof value === "string" && (PROJECT_TABS as readonly string[]).includes(value)
}

function createHttpError(message: string, status: number): Error & { status: number } {
  return Object.assign(new Error(message), { status })
}

function isoToLocalHHMM(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

function buildIsoDateTime(baseDate: string, timeHHMM: string): string | null {
  if (!timeHHMM.trim()) return null
  const datePart = baseDate.trim() || toLocalIsoDate()
  const dt = new Date(`${datePart}T${timeHHMM}:00`)
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString()
}

const DEFAULT_TASK_FORM_VALUES: ProjectTaskFormValues = {
  title: "",
  description: "",
  priority: "medium",
  due_date: "",
  scheduled_start_time: "",
  scheduled_end_time: "",
  linked_goal_id: "none",
  milestone_id: "none",
  assignee_id: "none",
  estimate_minutes: "",
  labels: "",
  blocked_by_ids: "",
  parent_task_id: "none",
}

const MEMBER_ROLE_LABELS: Record<"editor" | "viewer", string> = {
  editor: "Editor (manage tasks & sync)",
  viewer: "Viewer (read-only)",
}

const DEFAULT_MILESTONE_FORM_VALUES: MilestoneFormValues = {
  title: "",
  description: "",
  reached_at: "",
}

const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  archived: "Archived",
}

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "Todo",
  in_progress: "In Progress",
  needs_review: "Needs Review",
  done: "Done",
}

const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
}

export function ProjectDetailView({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = React.useState<ProjectTab>("tasks")
  const [statusFilter, setStatusFilter] = React.useState<"all" | TaskStatus>("all")
  const [showRepoPicker, setShowRepoPicker] = React.useState(false)
  const [repoAttachError, setRepoAttachError] = React.useState<string | null>(null)
  const [confirmUnlinkRepo, setConfirmUnlinkRepo] = React.useState<{
    id: string
    fullName: string
  } | null>(null)
  const [unlinking, setUnlinking] = React.useState(false)
  const [unlinkError, setUnlinkError] = React.useState<string | null>(null)
  const [taskDialogOpen, setTaskDialogOpen] = React.useState(false)
  const [editingTask, setEditingTask] = React.useState<TaskRead | null>(null)
  const [editProjectOpen, setEditProjectOpen] = React.useState(false)
  const [milestoneDialogOpen, setMilestoneDialogOpen] = React.useState(false)
  const [editingMilestone, setEditingMilestone] = React.useState<MilestoneRead | null>(null)
  const [webhookDialogRepo, setWebhookDialogRepo] = React.useState<{
    id: string
    fullName: string
  } | null>(null)
  const [webhookSetup, setWebhookSetup] = React.useState<RepoWebhookSetupResponse | null>(null)
  const [webhookLoading, setWebhookLoading] = React.useState(false)
  const [webhookError, setWebhookError] = React.useState<string | null>(null)
  const [copiedWebhookSecret, setCopiedWebhookSecret] = React.useState(false)
  const [taskSearch, setTaskSearch] = React.useState("")
  const [taskLimit, setTaskLimit] = React.useState(100)
  const [commitSearch, setCommitSearch] = React.useState("")
  const [commitLimit, setCommitLimit] = React.useState(50)
  const [teamDialogOpen, setTeamDialogOpen] = React.useState(false)
  const [importingIssues, setImportingIssues] = React.useState(false)
  const [repoSearch, setRepoSearch] = React.useState("")
  const [syncing, setSyncing] = React.useState(false)
  const [banner, setBanner] = React.useState<{ tone: "info" | "error"; text: string } | null>(null)

  const taskForm = useForm<ProjectTaskFormValues>({
    resolver: zodResolver(projectTaskFormSchema),
    defaultValues: DEFAULT_TASK_FORM_VALUES,
  })

  const projectEditForm = useForm<ProjectEditFormValues>({
    resolver: zodResolver(projectEditFormSchema),
    defaultValues: {
      name: "",
      description: "",
      accent_color: "#e2ff54",
      status: "active",
      is_public: false,
    },
  })

  const milestoneForm = useForm<MilestoneFormValues>({
    resolver: zodResolver(milestoneFormSchema),
    defaultValues: DEFAULT_MILESTONE_FORM_VALUES,
  })

  const memberForm = useForm<ProjectMemberFormValues>({
    resolver: zodResolver(projectMemberFormSchema),
    defaultValues: { username: "", role: "editor" },
  })

  const closeTaskDialog = React.useCallback(() => {
    setTaskDialogOpen(false)
    setEditingTask(null)
    taskForm.reset(DEFAULT_TASK_FORM_VALUES)
  }, [taskForm])

  const openCreateTaskDialog = React.useCallback(() => {
    setEditingTask(null)
    taskForm.reset(DEFAULT_TASK_FORM_VALUES)
    setTaskDialogOpen(true)
  }, [taskForm])

  const openEditTaskDialog = React.useCallback(
    (task: TaskRead) => {
      setEditingTask(task)
      taskForm.reset({
        title: task.title,
        description: task.description ?? "",
        priority: task.priority,
        due_date: task.due_date ?? "",
        scheduled_start_time: isoToLocalHHMM(task.scheduled_start),
        scheduled_end_time: isoToLocalHHMM(task.scheduled_end),
        linked_goal_id: task.linked_goal_id ?? "none",
        milestone_id: task.milestone_id ?? "none",
        assignee_id: task.assignee_id ?? "none",
        estimate_minutes: task.estimate_minutes ? String(task.estimate_minutes) : "",
        labels: (task.labels ?? []).join(", "),
        blocked_by_ids: (task.blocked_by_ids ?? []).join(", "),
        parent_task_id: task.parent_task_id ?? "none",
      })
      setTaskDialogOpen(true)
    },
    [taskForm]
  )

  const closeMilestoneDialog = React.useCallback(() => {
    setMilestoneDialogOpen(false)
    setEditingMilestone(null)
    milestoneForm.reset(DEFAULT_MILESTONE_FORM_VALUES)
  }, [milestoneForm])

  const openCreateMilestoneDialog = React.useCallback(() => {
    setEditingMilestone(null)
    milestoneForm.reset(DEFAULT_MILESTONE_FORM_VALUES)
    setMilestoneDialogOpen(true)
  }, [milestoneForm])

  const openEditMilestoneDialog = React.useCallback(
    (milestone: MilestoneRead) => {
      setEditingMilestone(milestone)
      milestoneForm.reset({
        title: milestone.title,
        description: milestone.description ?? "",
        reached_at: milestone.reached_at ? milestone.reached_at.slice(0, 10) : "",
      })
      setMilestoneDialogOpen(true)
    },
    [milestoneForm]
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

  const projectQuery = useQuery({
    queryKey: ["project", projectId],
    enabled: isAuthenticated,
    retry: (failureCount, err) => {
      const status = (err as { status?: number })?.status
      if (status === 404 || status === 401) return false
      return failureCount < 2
    },
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET("/api/v1/projects/{project_id}", {
        params: { path: { project_id: projectId } },
      })
      if (error || !response.ok) {
        throw createHttpError("Failed to fetch project", response.status)
      }
      return data
    },
  })

  const tasksQuery = useQuery({
    queryKey: ["project-tasks", projectId, taskLimit, taskSearch],
    enabled: isAuthenticated && Boolean(projectQuery.data),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET("/api/v1/projects/{project_id}/tasks", {
        params: {
          path: { project_id: projectId },
          query: {
            limit: taskLimit,
            offset: 0,
            q: taskSearch.trim() || undefined,
          },
        },
      })
      if (error || !response.ok) {
        throw createHttpError("Failed to fetch tasks", response.status)
      }
      return data
    },
  })

  const commitsQuery = useQuery({
    queryKey: ["project-commits", projectId, commitLimit, commitSearch],
    enabled: isAuthenticated && Boolean(projectQuery.data),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        "/api/v1/projects/{project_id}/commits",
        {
          params: {
            path: { project_id: projectId },
            query: {
              limit: commitLimit,
              offset: 0,
              q: commitSearch.trim() || undefined,
            },
          },
        }
      )
      if (error || !response.ok) {
        throw createHttpError("Failed to fetch commits", response.status)
      }
      return data
    },
  })

  const milestonesQuery = useQuery({
    queryKey: ["project-milestones", projectId],
    enabled: isAuthenticated && Boolean(projectQuery.data),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        "/api/v1/projects/{project_id}/milestones",
        {
          params: { path: { project_id: projectId } },
        }
      )
      if (error || !response.ok) {
        throw createHttpError("Failed to fetch milestones", response.status)
      }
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

  const availableReposQuery = useQuery({
    queryKey: ["github-available-repos"],
    enabled: isAuthenticated && showRepoPicker,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/github/available-repos")
      if (error) throw error
      return data
    },
  })

  const pullRequestsQuery = useQuery({
    queryKey: ["project-prs", projectId],
    enabled: isAuthenticated && Boolean(projectQuery.data),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        "/api/v1/projects/{project_id}/pull-requests",
        {
          params: { path: { project_id: projectId } },
        }
      )
      if (error || !response.ok) {
        throw createHttpError("Failed to fetch pull requests", response.status)
      }
      return data
    },
  })

  const membersQuery = useQuery({
    queryKey: ["project-members", projectId],
    enabled: isAuthenticated && Boolean(projectQuery.data),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        "/api/v1/projects/{project_id}/members",
        {
          params: { path: { project_id: projectId } },
        }
      )
      if (error || !response.ok) {
        throw createHttpError("Failed to fetch members", response.status)
      }
      return data
    },
  })

  async function refreshProjectData() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["project", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-commits", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-milestones", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-prs", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-members", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ])
  }

  async function handleProjectPatch(patch: { status?: ProjectStatus; is_public?: boolean }) {
    const { error, response } = await apiClient.PATCH("/api/v1/projects/{project_id}", {
      params: { path: { project_id: projectId } },
      body: patch,
    })
    if (error || !response.ok) {
      setBanner({
        tone: "error",
        text:
          response.status === 401
            ? "Could not update project settings — your session expired. Please sign in with GitHub and retry."
            : "Could not update project settings. Please retry.",
      })
      await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
      await queryClient.invalidateQueries({ queryKey: ["project", projectId] })
      return
    }
    setBanner(null)
    await refreshProjectData()
  }

  async function handleAttachRepo(repo: components["schemas"]["GitHubRepoOption"]) {
    setRepoAttachError(null)
    const { error, response } = await apiClient.POST("/api/v1/projects/{project_id}/repos", {
      params: { path: { project_id: projectId } },
      body: {
        github_repo_id: repo.github_repo_id,
        full_name: repo.full_name,
        default_branch: repo.default_branch,
      },
    })
    if (error || !response.ok) {
      setRepoAttachError(
        response.status === 401
          ? "Session expired — please sign in or reconnect GitHub and retry."
          : `Could not attach ${repo.full_name}. Please retry.`
      )
      return
    }
    setBanner({
      tone: "info",
      text: `Linked repository ${repo.full_name}. Click "Sync Commits" to import its history.`,
    })
    await refreshProjectData()
  }

  async function handleConfirmUnlinkRepo() {
    if (!confirmUnlinkRepo) return
    setUnlinking(true)
    setUnlinkError(null)
    try {
      const { error, response } = await apiClient.DELETE(
        "/api/v1/projects/{project_id}/repos/{repo_id}",
        {
          params: { path: { project_id: projectId, repo_id: confirmUnlinkRepo.id } },
        }
      )
      if (error || !response.ok) {
        setUnlinkError(
          response.status === 401
            ? "Session expired — please sign in with GitHub and retry unlinking."
            : `Could not unlink ${confirmUnlinkRepo.fullName}. Please retry.`
        )
        return
      }
      const unlinkedName = confirmUnlinkRepo.fullName
      setConfirmUnlinkRepo(null)
      setBanner({
        tone: "info",
        text: `Unlinked repository ${unlinkedName}.`,
      })
      await refreshProjectData()
    } finally {
      setUnlinking(false)
    }
  }

  async function handleSaveProjectDetails(values: ProjectEditFormValues) {
    const { error, response } = await apiClient.PATCH("/api/v1/projects/{project_id}", {
      params: { path: { project_id: projectId } },
      body: {
        name: values.name.trim(),
        description: values.description.trim() || null,
        accent_color: values.accent_color,
        status: values.status,
        is_public: values.is_public,
      },
    })
    if (error || !response.ok) {
      projectEditForm.setError("root", { message: "Could not save project details. Please retry." })
      return
    }
    setEditProjectOpen(false)
    setBanner({ tone: "info", text: `Updated project "${values.name.trim()}".` })
    await refreshProjectData()
  }

  async function handleConfigureRepoWebhook(repo: { id: string; fullName: string }) {
    setWebhookDialogRepo(repo)
    setWebhookSetup(null)
    setWebhookError(null)
    setCopiedWebhookSecret(false)
    setWebhookLoading(true)
    try {
      const { data, error, response } = await apiClient.POST(
        "/api/v1/projects/{project_id}/repos/{repo_id}/webhook",
        {
          params: { path: { project_id: projectId, repo_id: repo.id } },
        }
      )
      if (error || !response.ok || !data) {
        setWebhookError("Could not generate webhook secret. Please retry.")
        return
      }
      setWebhookSetup(data)
      await refreshProjectData()
    } finally {
      setWebhookLoading(false)
    }
  }

  async function handleSyncCommits() {
    setSyncing(true)
    setBanner(null)
    try {
      const { data, error, response } = await apiClient.POST("/api/v1/projects/{project_id}/sync", {
        params: {
          path: { project_id: projectId },
          query: { background: true, full: false },
        },
      })
      if (error || !response.ok || !data) {
        setBanner({
          tone: "error",
          text: "Sync failed — check your GitHub connection or repository permissions.",
        })
        return
      }

      if (data.status === "queued" && data.job_id) {
        for (let attempt = 0; attempt < 60; attempt++) {
          await new Promise((resolve) => window.setTimeout(resolve, 1200))
          const jobRes = await apiClient.GET("/api/v1/projects/{project_id}/sync-jobs/{job_id}", {
            params: { path: { project_id: projectId, job_id: data.job_id } },
          })
          if (jobRes.data?.status === "completed") {
            const job = jobRes.data
            setBanner({
              tone: "info",
              text: `Synced ${job.commits_ingested} new commits · ${job.tasks_imported} done tasks imported · ${job.milestones_created} milestones from merges · ${job.tasks_auto_completed} tasks auto-completed · ${job.suggestions_created} AI suggestions.`,
            })
            await refreshProjectData()
            return
          }
          if (jobRes.data?.status === "failed") {
            setBanner({
              tone: "error",
              text: jobRes.data.error_message || "Background sync failed. Please retry.",
            })
            return
          }
        }
        setBanner({
          tone: "info",
          text: "Sync is still running in the background. Refresh shortly for updated commits.",
        })
        return
      }

      setBanner({
        tone: "info",
        text: `Synced ${data.commits_ingested} new commits · ${data.tasks_imported} done tasks imported · ${data.milestones_created} milestones from merges · ${data.tasks_auto_completed} tasks auto-completed · ${data.suggestions_created} AI suggestions.`,
      })
      await refreshProjectData()
    } finally {
      setSyncing(false)
    }
  }

  async function handleSaveTask(values: ProjectTaskFormValues) {
    const baseDate = values.due_date || (editingTask?.due_date ?? toLocalIsoDate())
    const scheduledStart = values.scheduled_start_time
      ? buildIsoDateTime(baseDate, values.scheduled_start_time)
      : null
    const scheduledEnd =
      values.scheduled_start_time && values.scheduled_end_time
        ? buildIsoDateTime(baseDate, values.scheduled_end_time)
        : null

    if (editingTask) {
      const { error, response } = await apiClient.PATCH("/api/v1/tasks/{task_id}", {
        params: { path: { task_id: editingTask.id } },
        body: {
          title: values.title.trim(),
          description: values.description.trim() || null,
          priority: values.priority,
          due_date: values.due_date || null,
          scheduled_start: scheduledStart,
          scheduled_end: scheduledEnd,
          linked_goal_id: values.linked_goal_id === "none" ? null : values.linked_goal_id,
          milestone_id: values.milestone_id === "none" ? null : values.milestone_id,
          assignee_id: values.assignee_id === "none" ? null : values.assignee_id,
          estimate_minutes: values.estimate_minutes ? Number(values.estimate_minutes) : null,
          labels: (values.labels ?? "")
            .split(",")
            .map((label) => label.trim())
            .filter(Boolean),
          blocked_by_ids: (values.blocked_by_ids ?? "")
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean),
          parent_task_id: values.parent_task_id === "none" ? null : values.parent_task_id,
        },
      })
      if (error || !response.ok) {
        taskForm.setError("root", { message: "Could not update task. Please try again." })
        return
      }
      closeTaskDialog()
      await refreshProjectData()
      return
    }

    const { error, response } = await apiClient.POST("/api/v1/projects/{project_id}/tasks", {
      params: { path: { project_id: projectId } },
      body: {
        title: values.title.trim(),
        description: values.description.trim() || null,
        status: "todo",
        priority: values.priority,
        due_date: values.due_date || null,
        scheduled_start: scheduledStart,
        scheduled_end: scheduledEnd,
        linked_goal_id: values.linked_goal_id === "none" ? null : values.linked_goal_id,
        milestone_id: values.milestone_id === "none" ? null : values.milestone_id,
        assignee_id: values.assignee_id === "none" ? null : values.assignee_id,
        estimate_minutes: values.estimate_minutes ? Number(values.estimate_minutes) : null,
        labels: (values.labels ?? "")
          .split(",")
          .map((label) => label.trim())
          .filter(Boolean),
        blocked_by_ids: (values.blocked_by_ids ?? "")
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean),
        parent_task_id: values.parent_task_id === "none" ? null : values.parent_task_id,
      },
    })
    if (error || !response.ok) {
      taskForm.setError("root", { message: "Could not create task. Please try again." })
      return
    }
    closeTaskDialog()
    await refreshProjectData()
  }

  async function handleSaveMilestone(values: MilestoneFormValues) {
    const reachedIso = values.reached_at ? `${values.reached_at}T12:00:00Z` : null
    if (editingMilestone) {
      const { error, response } = await apiClient.PATCH(
        "/api/v1/projects/{project_id}/milestones/{milestone_id}",
        {
          params: { path: { project_id: projectId, milestone_id: editingMilestone.id } },
          body: {
            title: values.title.trim(),
            description: values.description.trim() || null,
            reached_at: reachedIso,
          },
        }
      )
      if (error || !response.ok) {
        milestoneForm.setError("root", { message: "Could not update milestone." })
        return
      }
      closeMilestoneDialog()
      await refreshProjectData()
      return
    }

    const { error, response } = await apiClient.POST("/api/v1/projects/{project_id}/milestones", {
      params: { path: { project_id: projectId } },
      body: {
        title: values.title.trim(),
        description: values.description.trim() || null,
        reached_at: reachedIso,
      },
    })
    if (error || !response.ok) {
      milestoneForm.setError("root", { message: "Could not create milestone." })
      return
    }
    closeMilestoneDialog()
    await refreshProjectData()
  }

  async function handleDeleteMilestone(milestoneId: string) {
    await apiClient.DELETE("/api/v1/projects/{project_id}/milestones/{milestone_id}", {
      params: { path: { project_id: projectId, milestone_id: milestoneId } },
    })
    await refreshProjectData()
  }

  async function handleImportIssues() {
    setImportingIssues(true)
    setBanner(null)
    try {
      const { data, error, response } = await apiClient.POST(
        "/api/v1/projects/{project_id}/import-issues",
        {
          params: { path: { project_id: projectId } },
        }
      )
      if (error || !response.ok || !data) {
        setBanner({
          tone: "error",
          text: "Could not import GitHub issues. Check repository access.",
        })
        return
      }
      setBanner({
        tone: "info",
        text: `Imported ${data.issues_imported} open GitHub issue(s) (${data.skipped} already linked).`,
      })
      await refreshProjectData()
    } finally {
      setImportingIssues(false)
    }
  }

  async function handleInviteMember(values: ProjectMemberFormValues) {
    const { error, response } = await apiClient.POST(
      "/api/v1/projects/{project_id}/members",
      {
        params: { path: { project_id: projectId } },
        body: {
          username: values.username.trim().replace(/^@/, ""),
          role: values.role,
        },
      }
    )
    if (error || !response.ok) {
      memberForm.setError("username", {
        message:
          response.status === 404
            ? "User not found — ask them to sign into Workspace once first."
            : "Could not invite collaborator.",
      })
      return
    }
    memberForm.reset({ username: "", role: "editor" })
    await refreshProjectData()
  }

  async function handleRemoveMember(memberId: string) {
    await apiClient.DELETE("/api/v1/projects/{project_id}/members/{member_id}", {
      params: { path: { project_id: projectId, member_id: memberId } },
    })
    await refreshProjectData()
  }

  async function handleTaskStatusChange(taskId: string, nextStatus: TaskStatus) {
    await apiClient.PATCH("/api/v1/tasks/{task_id}", {
      params: { path: { task_id: taskId } },
      body: { status: nextStatus },
    })
    await refreshProjectData()
  }

  async function handleDeleteTask(taskId: string) {
    await apiClient.DELETE("/api/v1/tasks/{task_id}", {
      params: { path: { task_id: taskId } },
    })
    await refreshProjectData()
  }

  async function handleReviewLink(linkId: string, decision: "approve" | "dismiss") {
    await apiClient.POST("/api/v1/tasks/verifications/{link_id}/review", {
      params: { path: { link_id: linkId } },
      body: { decision },
    })
    await refreshProjectData()
  }

  const project = projectQuery.data
  const tasks = tasksQuery.data ?? []
  const commits = commitsQuery.data ?? []
  const milestones = React.useMemo(() => milestonesQuery.data ?? [], [milestonesQuery.data])

  const milestoneById = React.useMemo(
    () => new Map(milestones.map((milestone) => [milestone.id, milestone])),
    [milestones]
  )

  const milestoneByCommitEventId = React.useMemo(() => {
    const map = new Map<string, MilestoneRead>()
    for (const milestone of milestones) {
      if (milestone.commit_event_id) {
        map.set(milestone.commit_event_id, milestone)
      }
    }
    return map
  }, [milestones])

  const milestoneByFallbackSha = React.useMemo(() => {
    const map = new Map<string, MilestoneRead>()
    for (const milestone of milestones) {
      if (!milestone.commit_event_id && milestone.commit_sha) {
        map.set(milestone.commit_sha, milestone)
      }
    }
    return map
  }, [milestones])

  const tasksByMilestone = new Map<string, TaskRead[]>()
  const taskKeysByCommitId = new Map<string, string[]>()
  for (const task of tasks) {
    if (task.milestone_id) {
      const bucket = tasksByMilestone.get(task.milestone_id) ?? []
      bucket.push(task)
      tasksByMilestone.set(task.milestone_id, bucket)
    }
    for (const link of task.commit_links) {
      if (link.status === "dismissed") continue
      const keys = taskKeysByCommitId.get(link.commit_event_id) ?? []
      keys.push(task.task_key)
      taskKeysByCommitId.set(link.commit_event_id, keys)
    }
  }

  const unreleasedDoneTasks = tasks.filter((t) => t.status === "done" && !t.milestone_id)
  const attachedRepoIds = new Set((project?.repos ?? []).map((r) => r.github_repo_id))

  const filteredTasks = tasks.filter((t) =>
    statusFilter === "all" ? true : t.status === statusFilter
  )

  const filteredAvailableRepos = (availableReposQuery.data ?? []).filter((repo) =>
    repo.full_name.toLowerCase().includes(repoSearch.trim().toLowerCase())
  )

  const linkedGoalItems = React.useMemo(() => {
    const map: Record<string, string> = { none: "No goal" }
    for (const goal of goalsQuery.data ?? []) {
      map[goal.id] = goal.title
    }
    return map
  }, [goalsQuery.data])

  const linkedMilestoneItems = React.useMemo(() => {
    const map: Record<string, string> = { none: "No milestone" }
    for (const ms of milestones) {
      map[ms.id] = ms.title
    }
    return map
  }, [milestones])

  const projectMembers = React.useMemo(() => membersQuery.data ?? [], [membersQuery.data])
  const pullRequests = pullRequestsQuery.data ?? []

  const linkedAssigneeItems = React.useMemo(() => {
    const map: Record<string, string> = { none: "Unassigned" }
    for (const m of projectMembers) {
      map[m.user_id] = `@${m.username}`
    }
    return map
  }, [projectMembers])

  const isOwner = project?.my_role === "owner"
  const canEdit = project?.my_role === "owner" || project?.my_role === "editor"

  if (!isAuthenticated) {
    return (
      <WorkspaceShell>
        <Card className="rounded-2xl p-6">
          <CardTitle>Sign in with GitHub to view project details</CardTitle>
          <CardDescription className="mt-1">
            Project repositories, task commit links, and sync controls require your authenticated
            session.
          </CardDescription>
          <div className="mt-4 flex gap-2">
            <Button
              size="lg"
              nativeButton={false}
              render={<a href="/api/v1/auth/github/login" />}
              className="rounded-full"
            >
              Login with GitHub
            </Button>
            <Button
              size="lg"
              variant="outline"
              nativeButton={false}
              render={<Link href="/projects" />}
              className="rounded-full"
            >
              Back to Projects
            </Button>
          </div>
        </Card>
      </WorkspaceShell>
    )
  }

  if (projectQuery.isLoading) {
    return (
      <WorkspaceShell>
        <Card className="rounded-2xl p-6 text-xs">Loading project...</Card>
      </WorkspaceShell>
    )
  }

  if (projectQuery.isError) {
    const status = (projectQuery.error as { status?: number })?.status
    if (status === 404) {
      return (
        <WorkspaceShell>
          <Card className="rounded-2xl p-6">
            <CardTitle>Project not found</CardTitle>
            <Link
              href="/projects"
              className="text-primary mt-2 inline-flex items-center gap-1 text-xs hover:underline"
            >
              <ArrowLeftIcon className="size-3.5" />
              Return to Projects
            </Link>
          </Card>
        </WorkspaceShell>
      )
    }
    return (
      <WorkspaceShell>
        <Card className="border-destructive/30 bg-destructive/5 flex-wrap items-center justify-between gap-3 rounded-2xl p-6 sm:flex-row">
          <div>
            <CardTitle className="text-destructive text-sm">Could not load project</CardTitle>
            <CardDescription className="mt-1">
              A network or server error prevented loading this project.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="lg"
              variant="outline"
              className="rounded-full"
              onClick={() => projectQuery.refetch()}
            >
              <RefreshIcon />
              Retry
            </Button>
            <Button
              size="lg"
              variant="ghost"
              nativeButton={false}
              render={<Link href="/projects" />}
              className="rounded-full"
            >
              <ArrowLeftIcon className="size-3.5" />
              Projects
            </Button>
          </div>
        </Card>
      </WorkspaceShell>
    )
  }

  if (!project) {
    return (
      <WorkspaceShell>
        <Card className="rounded-2xl p-6">
          <CardTitle>Project not found</CardTitle>
          <Link
            href="/projects"
            className="text-primary mt-2 inline-flex items-center gap-1 text-xs hover:underline"
          >
            <ArrowLeftIcon className="size-3.5" />
            Return to Projects
          </Link>
        </Card>
      </WorkspaceShell>
    )
  }

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-6">
        {/* Header Bar */}
        <Card className="rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Link href="/projects" className="text-muted-foreground hover:text-foreground">
                  Projects
                </Link>
                <span className="text-muted-foreground">/</span>
                <Badge variant="secondary" className="font-mono font-semibold">
                  {project.key_prefix}
                </Badge>
                {project.is_public && project.public_slug && (
                  <Badge
                    variant="outline"
                    className="border-sky-500/30 bg-sky-500/10 text-sky-400"
                    render={<Link href={`/p/${project.public_slug}`} />}
                  >
                    Public Roadmap /p/{project.public_slug}
                    <ArrowUpRightIcon className="size-3.5" />
                  </Badge>
                )}
              </div>
              <h1 className="font-heading text-2xl font-bold tracking-tight">{project.name}</h1>
              {project.description && (
                <p className="text-muted-foreground text-xs">{project.description}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {!isOwner && (
                <Badge variant="outline" className="capitalize">
                  Role: {project.my_role}
                </Badge>
              )}

              {isOwner && (
                <>
                  <Select
                    value={project.status}
                    items={PROJECT_STATUS_LABELS}
                    onValueChange={(val) => {
                      if (val) void handleProjectPatch({ status: val as ProjectStatus })
                    }}
                  >
                    <SelectTrigger className="w-32 rounded-xl data-[size=default]:h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      <SelectGroup>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="paused">Paused</SelectItem>
                        <SelectItem value="completed">Completed</SelectItem>
                        <SelectItem value="archived">Archived</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>

                  <label className="border-border bg-background flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs">
                    <span>Public</span>
                    <Switch
                      checked={project.is_public}
                      onCheckedChange={(checked) => handleProjectPatch({ is_public: checked })}
                    />
                  </label>

                  <Button
                    size="lg"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => {
                      projectEditForm.reset({
                        name: project.name,
                        description: project.description ?? "",
                        accent_color: ACCENT_SWATCHES.includes(
                          project.accent_color as (typeof ACCENT_SWATCHES)[number]
                        )
                          ? project.accent_color
                          : "#e2ff54",
                        status: project.status,
                        is_public: project.is_public,
                      })
                      setEditProjectOpen(true)
                    }}
                  >
                    <EditIcon />
                    Edit
                  </Button>
                </>
              )}

              <Button
                size="lg"
                variant="outline"
                className="rounded-xl"
                onClick={() => setTeamDialogOpen(true)}
              >
                <UsersIcon />
                Team ({projectMembers.length})
              </Button>

              {canEdit && (
                <>
                  <Button
                    size="lg"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => {
                      setRepoAttachError(null)
                      setShowRepoPicker(true)
                    }}
                  >
                    <LinkIcon />
                    Link GitHub Repo ({project.repos.length})
                  </Button>

                  {project.repos.length > 0 && (
                    <Button
                      size="lg"
                      variant="outline"
                      className="rounded-xl"
                      disabled={importingIssues}
                      onClick={handleImportIssues}
                    >
                      <PlusIcon />
                      {importingIssues ? "Importing..." : "Import Issues"}
                    </Button>
                  )}

                  <Button
                    size="lg"
                    className="rounded-xl"
                    disabled={syncing}
                    onClick={handleSyncCommits}
                  >
                    <RefreshIcon />
                    {syncing ? "Syncing..." : "Sync Commits"}
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                {project.completed_tasks} of {project.total_tasks} tasks completed
              </span>
              <span className="font-mono font-medium">{project.progress_percent}%</span>
            </div>
            <Progress
              value={project.progress_percent}
              className="[&_[data-slot=progress-track]]:h-2"
            />
          </div>

          {project.repos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-muted-foreground text-[11px]">Linked Repos:</span>
              {project.repos.map((repo) => (
                <div
                  key={repo.id}
                  className="border-border bg-background inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-3 font-mono text-[11px]"
                >
                  <span>
                    {repo.full_name} ({repo.default_branch})
                  </span>
                  {isOwner && (
                    <>
                      <Button
                        type="button"
                        size="icon-lg"
                        variant="ghost"
                        className={cn(
                          "rounded-full",
                          repo.webhook_configured
                            ? "text-emerald-400 hover:text-emerald-300"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                        title={
                          repo.webhook_configured
                            ? "Webhook configured (click to rotate)"
                            : "Configure per-repo webhook"
                        }
                        aria-label={`Configure webhook for ${repo.full_name}`}
                        onClick={() =>
                          handleConfigureRepoWebhook({ id: repo.id, fullName: repo.full_name })
                        }
                      >
                        <WebhookIcon className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-lg"
                        variant="ghost"
                        className="text-muted-foreground hover:text-destructive rounded-full"
                        title="Unlink repository"
                        aria-label={`Unlink ${repo.full_name}`}
                        onClick={() => {
                          setUnlinkError(null)
                          setConfirmUnlinkRepo({ id: repo.id, fullName: repo.full_name })
                        }}
                      >
                        <CancelIcon className="size-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        {banner && (
          <Card
            className={
              banner.tone === "error"
                ? "border-destructive/30 bg-destructive/10 text-destructive rounded-xl px-4 py-2.5"
                : "bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30"
            }
          >
            <p className="text-xs font-medium">{banner.text}</p>
          </Card>
        )}

        {/* Edit Project Dialog */}
        <Dialog open={editProjectOpen} onOpenChange={setEditProjectOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Edit Project</DialogTitle>
              <DialogDescription>
                Update project details, accent theme, status, or public roadmap visibility.
              </DialogDescription>
            </DialogHeader>

            <form
              onSubmit={projectEditForm.handleSubmit(handleSaveProjectDetails)}
              noValidate
              className="space-y-4"
            >
              <FieldGroup className="gap-3">
                <Controller
                  control={projectEditForm.control}
                  name="name"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="edit-proj-name">Project name</FieldLabel>
                      <Input
                        {...field}
                        id="edit-proj-name"
                        autoFocus
                        aria-invalid={fieldState.invalid}
                        className="h-9 rounded-xl"
                      />
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />

                <Controller
                  control={projectEditForm.control}
                  name="description"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="edit-proj-desc">Description (optional)</FieldLabel>
                      <Input
                        {...field}
                        id="edit-proj-desc"
                        aria-invalid={fieldState.invalid}
                        className="h-9 rounded-xl"
                      />
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />

                <div className="grid gap-3 sm:grid-cols-2">
                  <Controller
                    control={projectEditForm.control}
                    name="status"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="edit-proj-status">Status</FieldLabel>
                        <Select
                          value={field.value}
                          items={PROJECT_STATUS_LABELS}
                          onValueChange={(val) => {
                            if (val) field.onChange(val as ProjectStatus)
                          }}
                        >
                          <SelectTrigger
                            id="edit-proj-status"
                            aria-invalid={fieldState.invalid}
                            className="w-full rounded-xl data-[size=default]:h-9"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent alignItemWithTrigger={false}>
                            <SelectGroup>
                              <SelectItem value="active">Active</SelectItem>
                              <SelectItem value="paused">Paused</SelectItem>
                              <SelectItem value="completed">Completed</SelectItem>
                              <SelectItem value="archived">Archived</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />

                  <Controller
                    control={projectEditForm.control}
                    name="accent_color"
                    render={({ field }) => (
                      <Field>
                        <FieldLabel>Accent color</FieldLabel>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {ACCENT_SWATCHES.map((hex) => (
                            <Button
                              key={hex}
                              type="button"
                              size="icon-lg"
                              variant="outline"
                              aria-label={`Select accent color ${hex}`}
                              onClick={() => field.onChange(hex)}
                              className={cn(
                                "rounded-full",
                                field.value === hex && "ring-foreground ring-2 ring-offset-2"
                              )}
                              style={{ backgroundColor: hex }}
                            >
                              {field.value === hex ? (
                                <CheckIcon className="size-3.5 text-neutral-950" />
                              ) : null}
                            </Button>
                          ))}
                        </div>
                      </Field>
                    )}
                  />
                </div>

                <Controller
                  control={projectEditForm.control}
                  name="is_public"
                  render={({ field }) => (
                    <label className="border-border bg-background flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs">
                      <span>Public Roadmap (/p/[slug])</span>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </label>
                  )}
                />
              </FieldGroup>

              {projectEditForm.formState.errors.root && (
                <FieldError errors={[projectEditForm.formState.errors.root]} />
              )}

              <DialogFooter>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => setEditProjectOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="lg"
                  disabled={projectEditForm.formState.isSubmitting}
                  className="rounded-xl"
                >
                  <EditIcon />
                  {projectEditForm.formState.isSubmitting ? "Saving..." : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Per-Repo Webhook Setup Dialog */}
        <Dialog
          open={Boolean(webhookDialogRepo)}
          onOpenChange={(open) => {
            if (!open) {
              setWebhookDialogRepo(null)
              setWebhookSetup(null)
              setWebhookError(null)
            }
          }}
        >
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Repository Webhook Configuration</DialogTitle>
              <DialogDescription>
                Real-time GitHub push, pull request, and issue events for{" "}
                <span className="text-foreground font-mono font-semibold">
                  {webhookDialogRepo?.fullName}
                </span>
                .
              </DialogDescription>
            </DialogHeader>

            {webhookLoading ? (
              <p className="text-muted-foreground py-4 text-xs">
                Generating webhook secret &amp; checking GitHub repository permissions...
              </p>
            ) : webhookError ? (
              <p className="text-destructive text-xs font-medium">{webhookError}</p>
            ) : webhookSetup ? (
              <div className="space-y-3 text-xs">
                <Badge
                  variant={webhookSetup.auto_registered ? "default" : "secondary"}
                  className="font-medium"
                >
                  {webhookSetup.auto_registered
                    ? `Auto-registered on GitHub (Hook #${webhookSetup.github_webhook_id})`
                    : "Secret stored — paste Payload URL & Secret into GitHub Repo Webhooks"}
                </Badge>
                <div className="border-border bg-background space-y-1 rounded-xl border p-3">
                  <p className="text-muted-foreground text-[11px]">Payload URL</p>
                  <p className="font-mono break-all">{webhookSetup.webhook_url}</p>
                </div>
                <div className="border-border bg-background flex items-center justify-between gap-2 rounded-xl border p-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-muted-foreground text-[11px]">
                      Webhook Secret (shown once)
                    </p>
                    <p className="truncate font-mono">{webhookSetup.secret}</p>
                  </div>
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    className="shrink-0 rounded-xl"
                    onClick={async () => {
                      await navigator.clipboard.writeText(webhookSetup.secret)
                      setCopiedWebhookSecret(true)
                      window.setTimeout(() => setCopiedWebhookSecret(false), 1800)
                    }}
                  >
                    <CopyIcon />
                    {copiedWebhookSecret ? "Copied!" : "Copy"}
                  </Button>
                </div>
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="rounded-xl"
                onClick={() => setWebhookDialogRepo(null)}
              >
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Project Team / Collaborators Dialog */}
        <Dialog
          open={teamDialogOpen}
          onOpenChange={(open) => {
            setTeamDialogOpen(open)
            if (!open) memberForm.reset({ username: "", role: "editor" })
          }}
        >
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Project Team</DialogTitle>
              <DialogDescription>
                Collaborators who can view or manage tasks in {project.name}.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="max-h-56 space-y-2 overflow-y-auto">
                {projectMembers.map((member) => (
                  <div
                    key={member.id}
                    className="border-border bg-background flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold">@{member.username}</span>
                      <Badge variant="outline" className="capitalize">
                        {member.role}
                      </Badge>
                    </div>
                    {isOwner && member.role !== "owner" && (
                      <Button
                        type="button"
                        size="lg"
                        variant="ghost"
                        onClick={() => handleRemoveMember(member.id)}
                      >
                        <TrashIcon />
                        Remove
                      </Button>
                    )}
                  </div>
                ))}
              </div>

              {isOwner && (
                <form
                  onSubmit={memberForm.handleSubmit(handleInviteMember)}
                  noValidate
                  className="border-border space-y-3 border-t pt-3"
                >
                  <FieldGroup className="gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Controller
                        control={memberForm.control}
                        name="username"
                        render={({ field, fieldState }) => (
                          <Field data-invalid={fieldState.invalid}>
                            <FieldLabel htmlFor="invite-username">GitHub username</FieldLabel>
                            <Input
                              {...field}
                              id="invite-username"
                              aria-invalid={fieldState.invalid}
                              placeholder="e.g. octocat"
                              className="h-9 rounded-xl"
                            />
                            <FieldError errors={[fieldState.error]} />
                          </Field>
                        )}
                      />

                      <Controller
                        control={memberForm.control}
                        name="role"
                        render={({ field, fieldState }) => (
                          <Field data-invalid={fieldState.invalid}>
                            <FieldLabel htmlFor="invite-role">Role</FieldLabel>
                            <Select
                              value={field.value}
                              items={MEMBER_ROLE_LABELS}
                              onValueChange={(val) => {
                                if (val === "editor" || val === "viewer") field.onChange(val)
                              }}
                            >
                              <SelectTrigger
                                id="invite-role"
                                aria-invalid={fieldState.invalid}
                                className="w-full rounded-xl data-[size=default]:h-9"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent alignItemWithTrigger={false}>
                                <SelectGroup>
                                  <SelectItem value="editor">Editor (manage tasks &amp; sync)</SelectItem>
                                  <SelectItem value="viewer">Viewer (read-only)</SelectItem>
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                            <FieldError errors={[fieldState.error]} />
                          </Field>
                        )}
                      />
                    </div>
                  </FieldGroup>

                  <DialogFooter>
                    <Button
                      type="submit"
                      size="lg"
                      disabled={memberForm.formState.isSubmitting}
                      className="rounded-xl"
                    >
                      <PlusIcon />
                      {memberForm.formState.isSubmitting ? "Inviting..." : "Add Collaborator"}
                    </Button>
                  </DialogFooter>
                </form>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Unlink Repository Confirmation Dialog */}
        <Dialog
          open={Boolean(confirmUnlinkRepo)}
          onOpenChange={(open) => {
            if (!open && !unlinking) {
              setConfirmUnlinkRepo(null)
              setUnlinkError(null)
            }
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Unlink GitHub Repository?</DialogTitle>
              <DialogDescription>
                Unlinking{" "}
                <span className="text-foreground font-mono font-semibold">
                  {confirmUnlinkRepo?.fullName}
                </span>{" "}
                deletes cached commits and task verification links for this repository, while
                leaving existing tasks and milestones intact.
              </DialogDescription>
            </DialogHeader>

            {unlinkError && (
              <p className="text-destructive text-xs font-medium">{unlinkError}</p>
            )}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={unlinking}
                className="rounded-xl"
                onClick={() => {
                  setConfirmUnlinkRepo(null)
                  setUnlinkError(null)
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="lg"
                variant="destructive"
                disabled={unlinking}
                className="rounded-xl"
                onClick={handleConfirmUnlinkRepo}
              >
                {unlinking ? "Unlinking..." : "Unlink Repository"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* GitHub Repo Picker Dialog */}
        <Dialog
          open={showRepoPicker}
          onOpenChange={(open) => {
            setShowRepoPicker(open)
            if (!open) setRepoAttachError(null)
          }}
        >
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Attach GitHub Repository</DialogTitle>
              <DialogDescription>
                Commits mentioning <code className="font-mono">{project.key_prefix}-1</code>{" "}
                auto-complete tasks; untagged commits are evaluated by Gemini Flash.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Input
                  placeholder="Filter repositories..."
                  value={repoSearch}
                  onChange={(e) => setRepoSearch(e.target.value)}
                  className="h-9 flex-1 rounded-xl"
                />
                {availableReposQuery.isError && (
                  <Button
                    size="lg"
                    variant="outline"
                    nativeButton={false}
                    render={<a href="/api/v1/auth/github/login" />}
                    className="rounded-full"
                  >
                    Reconnect GitHub
                  </Button>
                )}
              </div>

              {repoAttachError && (
                <div className="border-destructive/30 bg-destructive/10 text-destructive rounded-xl border px-3 py-2 text-xs font-medium">
                  {repoAttachError}
                </div>
              )}

              {availableReposQuery.isLoading ? (
                <p className="text-muted-foreground py-4 text-xs">
                  Fetching your GitHub repositories...
                </p>
              ) : availableReposQuery.isError ? (
                <div className="border-destructive/30 bg-destructive/5 space-y-2 rounded-xl border p-3">
                  <p className="text-destructive text-xs">
                    Could not load GitHub repositories — your GitHub session may have expired.
                  </p>
                  <Button
                    size="lg"
                    nativeButton={false}
                    render={<a href="/api/v1/auth/github/login" />}
                    className="rounded-full"
                  >
                    Reconnect GitHub
                  </Button>
                </div>
              ) : filteredAvailableRepos.length === 0 ? (
                <p className="text-muted-foreground py-4 text-xs">
                  No repositories match your filter.
                </p>
              ) : (
                <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
                  {filteredAvailableRepos.map((repo) => {
                    const isAttached = attachedRepoIds.has(repo.github_repo_id)
                    return (
                      <div
                        key={repo.github_repo_id}
                        className="border-border bg-background flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-xs font-medium">{repo.full_name}</p>
                          <p className="text-muted-foreground text-[11px]">
                            {repo.default_branch} · {repo.private ? "Private" : "Public"}
                          </p>
                        </div>
                        {isAttached ? (
                          <Badge
                            variant="outline"
                            className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          >
                            Linked
                          </Badge>
                        ) : (
                          <Button size="lg" onClick={() => handleAttachRepo(repo)}>
                            Attach
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="rounded-xl"
                onClick={() => {
                  setShowRepoPicker(false)
                  setRepoAttachError(null)
                }}
              >
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={(val) => {
            if (isProjectTab(val)) setActiveTab(val)
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList className="rounded-full">
              <TabsTrigger value="tasks" className="rounded-full px-4">
                Tasks ({tasks.length})
              </TabsTrigger>
              <TabsTrigger value="milestones" className="rounded-full px-4">
                Milestones ({milestones.length})
              </TabsTrigger>
              <TabsTrigger value="commits" className="rounded-full px-4">
                Recent Commits ({commits.length})
              </TabsTrigger>
              <TabsTrigger value="pull_requests" className="rounded-full px-4">
                Pull Requests ({pullRequests.length})
              </TabsTrigger>
            </TabsList>

            {activeTab === "tasks" && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Input
                    value={taskSearch}
                    onChange={(e) => setTaskSearch(e.target.value)}
                    placeholder="Filter tasks..."
                    aria-label="Filter tasks"
                    className="h-9 w-44 rounded-full pl-8 text-xs"
                  />
                  <span className="text-muted-foreground pointer-events-none absolute top-2.5 left-3">
                    <SearchIcon className="size-3.5" />
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["all", "todo", "in_progress", "needs_review", "done"] as const).map(
                    (status) => (
                      <Button
                        key={status}
                        type="button"
                        size="lg"
                        variant={statusFilter === status ? "default" : "outline"}
                        onClick={() => setStatusFilter(status)}
                        className="rounded-full px-3 capitalize"
                      >
                        {status.replace("_", " ")}
                      </Button>
                    )
                  )}
                </div>
                {canEdit && (
                  <Button
                    type="button"
                    size="lg"
                    className="rounded-full"
                    onClick={openCreateTaskDialog}
                  >
                    <PlusIcon />
                    Add Task
                  </Button>
                )}
              </div>
            )}

            {activeTab === "milestones" && canEdit && (
              <Button
                type="button"
                size="lg"
                className="rounded-full"
                onClick={openCreateMilestoneDialog}
              >
                <PlusIcon />
                New Milestone
              </Button>
            )}

            {activeTab === "commits" && (
              <div className="relative">
                <Input
                  value={commitSearch}
                  onChange={(e) => setCommitSearch(e.target.value)}
                  placeholder="Search commits by message, author, SHA..."
                  aria-label="Search commits"
                  className="h-9 w-72 rounded-full pl-8 text-xs"
                />
                <span className="text-muted-foreground pointer-events-none absolute top-2.5 left-3">
                  <SearchIcon className="size-3.5" />
                </span>
              </div>
            )}
          </div>

          <Dialog
            open={taskDialogOpen}
            onOpenChange={(open) => {
              if (open) setTaskDialogOpen(true)
              else closeTaskDialog()
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>
                  {editingTask ? `Edit ${editingTask.task_key}` : "Add Task"}
                </DialogTitle>
                <DialogDescription>
                  {editingTask
                    ? "Update task metadata, schedule time-block, goal link, or milestone."
                    : `Auto-assigned key ${project.key_prefix}-# so commits referencing it can verify completion.`}
                </DialogDescription>
              </DialogHeader>

              <form
                onSubmit={taskForm.handleSubmit(handleSaveTask)}
                noValidate
                className="space-y-4"
              >
                <FieldGroup className="gap-3">
                  <Controller
                    control={taskForm.control}
                    name="title"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="project-task-title">Task title</FieldLabel>
                        <Input
                          {...field}
                          id="project-task-title"
                          autoFocus
                          aria-invalid={fieldState.invalid}
                          placeholder={`New task title (auto-assigned ${project.key_prefix}-#)`}
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />

                  <Controller
                    control={taskForm.control}
                    name="description"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="project-task-description">
                          Description (optional)
                        </FieldLabel>
                        <Input
                          {...field}
                          id="project-task-description"
                          aria-invalid={fieldState.invalid}
                          placeholder="Acceptance criteria or notes"
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Controller
                      control={taskForm.control}
                      name="priority"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-priority">Priority</FieldLabel>
                          <Select
                            value={field.value}
                            items={PRIORITY_LABELS}
                            onValueChange={(val) => {
                              if (val) field.onChange(val as PriorityLevel)
                            }}
                          >
                            <SelectTrigger
                              id="project-task-priority"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent alignItemWithTrigger={false}>
                              <SelectGroup>
                                <SelectItem value="low">Low</SelectItem>
                                <SelectItem value="medium">Medium</SelectItem>
                                <SelectItem value="high">High</SelectItem>
                                <SelectItem value="urgent">Urgent</SelectItem>
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />

                    <Controller
                      control={taskForm.control}
                      name="due_date"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-due-date">Due date</FieldLabel>
                          <DatePicker
                            id="project-task-due-date"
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
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Controller
                      control={taskForm.control}
                      name="scheduled_start_time"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-sched-start">
                            Time block start (optional)
                          </FieldLabel>
                          <Input
                            {...field}
                            id="project-task-sched-start"
                            type="time"
                            aria-invalid={fieldState.invalid}
                            className="h-9 rounded-xl"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />

                    <Controller
                      control={taskForm.control}
                      name="scheduled_end_time"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-sched-end">
                            Time block end (optional)
                          </FieldLabel>
                          <Input
                            {...field}
                            id="project-task-sched-end"
                            type="time"
                            aria-invalid={fieldState.invalid}
                            className="h-9 rounded-xl"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Controller
                      control={taskForm.control}
                      name="estimate_minutes"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-estimate">
                            Estimate (minutes)
                          </FieldLabel>
                          <Input
                            {...field}
                            id="project-task-estimate"
                            type="number"
                            min={1}
                            placeholder="60"
                            aria-invalid={fieldState.invalid}
                            className="h-9 rounded-xl"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />
                    <Controller
                      control={taskForm.control}
                      name="labels"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-labels">
                            Labels (comma separated)
                          </FieldLabel>
                          <Input
                            {...field}
                            id="project-task-labels"
                            placeholder="frontend, bug"
                            aria-invalid={fieldState.invalid}
                            className="h-9 rounded-xl"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />
                  </div>

                  <Controller
                    control={taskForm.control}
                    name="blocked_by_ids"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="project-task-blockers">
                          Blocked by task IDs (comma separated)
                        </FieldLabel>
                        <Input
                          {...field}
                          id="project-task-blockers"
                          placeholder="uuid, uuid"
                          aria-invalid={fieldState.invalid}
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />

                  {milestones.length > 0 && (
                    <Controller
                      control={taskForm.control}
                      name="milestone_id"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-milestone">
                            Milestone (optional)
                          </FieldLabel>
                          <Select
                            value={field.value}
                            items={linkedMilestoneItems}
                            onValueChange={(val) => {
                              if (val) field.onChange(val)
                            }}
                          >
                            <SelectTrigger
                              id="project-task-milestone"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent alignItemWithTrigger={false}>
                              <SelectGroup>
                                <SelectItem value="none">No milestone</SelectItem>
                                {milestones.map((ms) => (
                                  <SelectItem key={ms.id} value={ms.id}>
                                    {ms.title}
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

                  {projectMembers.length > 0 && (
                    <Controller
                      control={taskForm.control}
                      name="assignee_id"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-assignee">
                            Assignee (optional)
                          </FieldLabel>
                          <Select
                            value={field.value}
                            items={linkedAssigneeItems}
                            onValueChange={(val) => {
                              if (val) field.onChange(val)
                            }}
                          >
                            <SelectTrigger
                              id="project-task-assignee"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent alignItemWithTrigger={false}>
                              <SelectGroup>
                                <SelectItem value="none">Unassigned</SelectItem>
                                {projectMembers.map((member) => (
                                  <SelectItem key={member.user_id} value={member.user_id}>
                                    @{member.username}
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

                  {(goalsQuery.data ?? []).length > 0 && (
                    <Controller
                      control={taskForm.control}
                      name="linked_goal_id"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-task-goal">
                            Linked goal (optional)
                          </FieldLabel>
                          <Select
                            value={field.value}
                            items={linkedGoalItems}
                            onValueChange={(val) => {
                              if (val) field.onChange(val)
                            }}
                          >
                            <SelectTrigger
                              id="project-task-goal"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent alignItemWithTrigger={false}>
                              <SelectGroup>
                                <SelectItem value="none">No goal</SelectItem>
                                {(goalsQuery.data ?? []).map((goal) => (
                                  <SelectItem key={goal.id} value={goal.id}>
                                    {goal.title}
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
                </FieldGroup>

                {taskForm.formState.errors.root && (
                  <FieldError errors={[taskForm.formState.errors.root]} />
                )}

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    className="rounded-xl"
                    onClick={closeTaskDialog}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="lg"
                    disabled={taskForm.formState.isSubmitting}
                    className="rounded-xl"
                  >
                    {editingTask ? <EditIcon /> : <PlusIcon />}
                    {taskForm.formState.isSubmitting
                      ? "Saving..."
                      : editingTask
                        ? "Save Changes"
                        : "Add Task"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          {/* Create / Edit Milestone Dialog */}
          <Dialog
            open={milestoneDialogOpen}
            onOpenChange={(open) => {
              if (open) setMilestoneDialogOpen(true)
              else closeMilestoneDialog()
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>
                  {editingMilestone ? "Edit Milestone" : "New Milestone"}
                </DialogTitle>
                <DialogDescription>
                  Group shipped tasks into release milestones or roadmap checkpoints.
                </DialogDescription>
              </DialogHeader>

              <form
                onSubmit={milestoneForm.handleSubmit(handleSaveMilestone)}
                noValidate
                className="space-y-4"
              >
                <FieldGroup className="gap-3">
                  <Controller
                    control={milestoneForm.control}
                    name="title"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="ms-title">Milestone title</FieldLabel>
                        <Input
                          {...field}
                          id="ms-title"
                          autoFocus
                          aria-invalid={fieldState.invalid}
                          placeholder="e.g. v1.0 Public Launch"
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />
                  <Controller
                    control={milestoneForm.control}
                    name="description"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="ms-desc">Description (optional)</FieldLabel>
                        <Input
                          {...field}
                          id="ms-desc"
                          aria-invalid={fieldState.invalid}
                          placeholder="Key deliverables included in this milestone"
                          className="h-9 rounded-xl"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />
                  <Controller
                    control={milestoneForm.control}
                    name="reached_at"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="ms-date">Target / Reached date</FieldLabel>
                        <DatePicker
                          id="ms-date"
                          value={field.value}
                          onChange={field.onChange}
                          placeholder="Select date"
                          allowClear
                          ariaInvalid={fieldState.invalid}
                          className="h-9 text-xs"
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />
                </FieldGroup>

                {milestoneForm.formState.errors.root && (
                  <FieldError errors={[milestoneForm.formState.errors.root]} />
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    className="rounded-xl"
                    onClick={closeMilestoneDialog}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="lg"
                    disabled={milestoneForm.formState.isSubmitting}
                    className="rounded-xl"
                  >
                    {editingMilestone ? <EditIcon /> : <PlusIcon />}
                    {milestoneForm.formState.isSubmitting
                      ? "Saving..."
                      : editingMilestone
                        ? "Save Changes"
                        : "Create Milestone"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <TabsContent value="tasks" className="mt-4 space-y-4">
            {tasksQuery.isLoading ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                Loading tasks...
              </Card>
            ) : tasksQuery.isError ? (
              <Card className="border-destructive/30 bg-destructive/5 flex-wrap items-center justify-between gap-3 rounded-2xl p-6 sm:flex-row">
                <p className="text-destructive text-xs font-medium">Could not load tasks.</p>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => tasksQuery.refetch()}
                >
                  <RefreshIcon />
                  Retry
                </Button>
              </Card>
            ) : filteredTasks.length === 0 ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                No tasks match this filter.
              </Card>
            ) : (
              <div className="space-y-2.5">
                {filteredTasks.map((task) => (
                  <Card
                    key={task.id}
                    className="flex-col justify-between gap-3 rounded-2xl p-4 md:flex-row md:items-center"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <Badge variant="secondary" className="font-mono font-semibold">
                          {task.task_key}
                        </Badge>
                        <Badge variant="outline" className="capitalize">
                          {task.priority}
                        </Badge>
                        {task.completion_source && (
                          <Badge
                            variant="outline"
                            className="border-emerald-500/30 bg-emerald-500/10 font-mono text-emerald-400"
                          >
                            {task.completion_source}
                          </Badge>
                        )}
                        {task.milestone_id && milestoneById.has(task.milestone_id) && (
                          <Badge
                            variant="outline"
                            className="border-amber-500/30 bg-amber-500/10 text-amber-400"
                          >
                            <MilestoneIcon className="size-3" />
                            {milestoneById.get(task.milestone_id)?.title}
                          </Badge>
                        )}
                        {task.due_date && (
                          <span className="text-muted-foreground font-mono">
                            due {task.due_date}
                          </span>
                        )}
                        {task.scheduled_start && (
                          <Badge
                            variant="outline"
                            className="border-sky-500/30 bg-sky-500/10 font-mono text-sky-400"
                          >
                            <ClockIcon className="size-3" />
                            {isoToLocalHHMM(task.scheduled_start)}
                            {task.scheduled_end ? `–${isoToLocalHHMM(task.scheduled_end)}` : ""}
                          </Badge>
                        )}
                        {task.assignee_username && (
                          <Badge variant="outline" className="font-mono">
                            @{task.assignee_username}
                          </Badge>
                        )}
                        {task.external_issue_number != null && (
                          <Badge variant="outline" className="font-mono">
                            Issue #{task.external_issue_number}
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm font-semibold">{task.title}</p>
                      {task.description && (
                        <p className="text-muted-foreground text-xs">{task.description}</p>
                      )}

                      {task.commit_links.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {task.commit_links.map((link) => (
                            <div
                              key={link.id}
                              className="border-border bg-background inline-flex items-center gap-2 rounded-xl border px-2.5 py-1 text-[11px]"
                            >
                              {link.commit_event ? (
                                <a
                                  href={link.commit_event.html_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-primary font-mono hover:underline"
                                >
                                  {link.commit_event.sha.slice(0, 7)}
                                </a>
                              ) : (
                                <span className="font-mono">{link.match_type}</span>
                              )}
                              <span className="text-muted-foreground">
                                {link.status.replace("_", " ")} ({Math.round(link.confidence * 100)}
                                %)
                              </span>
                              {link.status === "pending_review" && (
                                <span className="flex items-center gap-1">
                                  <Button
                                    size="lg"
                                    onClick={() => handleReviewLink(link.id, "approve")}
                                  >
                                    Approve
                                  </Button>
                                  <Button
                                    size="lg"
                                    variant="ghost"
                                    onClick={() => handleReviewLink(link.id, "dismiss")}
                                  >
                                    Dismiss
                                  </Button>
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {canEdit && (
                      <div className="flex shrink-0 items-center gap-2">
                        <Select
                          value={task.status}
                          items={TASK_STATUS_LABELS}
                          onValueChange={(val) => {
                            if (val) void handleTaskStatusChange(task.id, val as TaskStatus)
                          }}
                        >
                          <SelectTrigger className="w-32 rounded-xl data-[size=default]:h-8">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent alignItemWithTrigger={false}>
                            <SelectGroup>
                              <SelectItem value="todo">Todo</SelectItem>
                              <SelectItem value="in_progress">In Progress</SelectItem>
                              <SelectItem value="needs_review">Needs Review</SelectItem>
                              <SelectItem value="done">Done</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <Button
                          size="lg"
                          variant="outline"
                          className="rounded-xl"
                          onClick={() => openEditTaskDialog(task)}
                        >
                          <EditIcon />
                          Edit
                        </Button>
                        <Button size="lg" variant="ghost" onClick={() => handleDeleteTask(task.id)}>
                          <TrashIcon />
                          Delete
                        </Button>
                      </div>
                    )}
                  </Card>
                ))}
                {tasks.length >= taskLimit && (
                  <div className="flex justify-center pt-2">
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      className="rounded-full"
                      onClick={() => setTaskLimit((prev) => prev + 50)}
                    >
                      Load More Tasks
                    </Button>
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          <TabsContent value="milestones" className="mt-4 space-y-3">
            {milestonesQuery.isLoading || tasksQuery.isLoading ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                Loading milestones...
              </Card>
            ) : milestonesQuery.isError || tasksQuery.isError ? (
              <Card className="border-destructive/30 bg-destructive/5 flex-wrap items-center justify-between gap-3 rounded-2xl p-6 sm:flex-row">
                <p className="text-destructive text-xs font-medium">Could not load milestones.</p>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => {
                    void milestonesQuery.refetch()
                    void tasksQuery.refetch()
                  }}
                >
                  <RefreshIcon />
                  Retry
                </Button>
              </Card>
            ) : milestones.length === 0 && unreleasedDoneTasks.length === 0 ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                No milestones yet. Every merge commit in a linked repository becomes a milestone
                when you click &ldquo;Sync Commits&rdquo;.
              </Card>
            ) : (
              <ol className="border-border relative ml-3 space-y-4 border-l pl-6">
                {unreleasedDoneTasks.length > 0 && (
                  <li className="relative">
                    <span className="bg-background border-border text-muted-foreground absolute top-4 -left-[37px] flex size-6 items-center justify-center rounded-full border">
                      <GitCommitIcon className="size-3.5" />
                    </span>
                    <Card className="gap-3 rounded-2xl p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold">
                            Completed work without a milestone
                          </p>
                          <p className="text-muted-foreground text-xs">
                            Completed tasks not yet grouped under a merge milestone
                          </p>
                        </div>
                        <Badge variant="secondary" className="font-mono">
                          {unreleasedDoneTasks.length} done
                        </Badge>
                      </div>
                      <MilestoneTaskList tasks={unreleasedDoneTasks} />
                    </Card>
                  </li>
                )}
                {milestones.map((milestone) => {
                  const milestoneTasks = tasksByMilestone.get(milestone.id) ?? []
                  const percent =
                    milestone.task_count > 0
                      ? Math.round((milestone.completed_task_count / milestone.task_count) * 100)
                      : 100
                  return (
                    <li key={milestone.id} className="relative">
                      <span className="absolute top-4 -left-[37px] flex size-6 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-400">
                        <MilestoneIcon className="size-3.5" />
                      </span>
                      <Card className="gap-3 rounded-2xl p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-semibold">{milestone.title}</p>
                            <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-[11px]">
                              {milestone.reached_at && (
                                <span className="font-mono">
                                  {new Date(milestone.reached_at).toLocaleDateString()}
                                </span>
                              )}
                              {milestone.commit_sha && milestone.commit_url && (
                                <a
                                  href={milestone.commit_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-primary inline-flex items-center gap-1 font-mono hover:underline"
                                >
                                  <GitMergeIcon className="size-3" />
                                  {milestone.commit_sha.slice(0, 7)}
                                </a>
                              )}
                              {milestone.description &&
                                milestone.description !== milestone.title && (
                                  <span className="truncate">{milestone.description}</span>
                                )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant="outline"
                              className="border-amber-500/30 bg-amber-500/10 font-mono text-amber-400"
                            >
                              {milestone.completed_task_count}/{milestone.task_count} tasks
                            </Badge>
                            {canEdit && (
                              <>
                                <Button
                                  type="button"
                                  size="lg"
                                  variant="outline"
                                  className="rounded-xl"
                                  onClick={() => openEditMilestoneDialog(milestone)}
                                >
                                  <EditIcon />
                                  Edit
                                </Button>
                                <Button
                                  type="button"
                                  size="lg"
                                  variant="ghost"
                                  onClick={() => handleDeleteMilestone(milestone.id)}
                                >
                                  <TrashIcon />
                                  Delete
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                        <Progress value={percent} />
                        {milestoneTasks.length > 0 ? (
                          <MilestoneTaskList tasks={milestoneTasks} />
                        ) : (
                          <p className="text-muted-foreground text-xs">
                            No tasks recorded before this merge.
                          </p>
                        )}
                      </Card>
                    </li>
                  )
                })}
              </ol>
            )}
          </TabsContent>

          <TabsContent value="commits" className="mt-4 space-y-2.5">
            {commitsQuery.isLoading ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                Loading recent commits...
              </Card>
            ) : commitsQuery.isError ? (
              <Card className="border-destructive/30 bg-destructive/5 flex-wrap items-center justify-between gap-3 rounded-2xl p-6 sm:flex-row">
                <p className="text-destructive text-xs font-medium">
                  Could not load recent commits.
                </p>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => commitsQuery.refetch()}
                >
                  <RefreshIcon />
                  Retry
                </Button>
              </Card>
            ) : commits.length === 0 ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                No commits synced yet. Link a GitHub repository above and click &ldquo;Sync
                Commits&rdquo;.
              </Card>
            ) : (
              <>
                {commits.map((commit) => {
                  const milestone = commit.is_merge
                    ? (milestoneByCommitEventId.get(commit.id) ??
                      milestoneByFallbackSha.get(commit.sha))
                    : undefined
                  const linkedKeys = taskKeysByCommitId.get(commit.id) ?? []
                  const hasStats = commit.additions != null && commit.deletions != null
                  return (
                    <Card
                      key={commit.id}
                      className={
                        commit.is_merge
                          ? "gap-2 rounded-2xl border-amber-500/30 bg-amber-500/5 p-4"
                          : "gap-2 rounded-2xl p-4"
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant="secondary"
                            className="text-primary font-mono font-semibold"
                            render={<a href={commit.html_url} target="_blank" rel="noreferrer" />}
                          >
                            {commit.sha.slice(0, 7)}
                          </Badge>
                          {commit.is_merge ? (
                            <GitMergeIcon className="size-3.5 text-amber-400" />
                          ) : (
                            <GitCommitIcon className="text-muted-foreground size-3.5" />
                          )}
                          <span className="font-medium">{commit.author_name}</span>
                          {commit.branch && (
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {commit.branch}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          {hasStats && (
                            <>
                              <span className="text-emerald-400">+{commit.additions}</span>
                              <span className="text-rose-400">-{commit.deletions}</span>
                            </>
                          )}
                          <span className="text-muted-foreground">
                            {new Date(commit.committed_at).toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm font-medium">{commit.message.split("\n")[0]}</p>

                      {(milestone || linkedKeys.length > 0) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {milestone && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/30 bg-amber-500/10 text-amber-400"
                            >
                              <MilestoneIcon className="size-3" />
                              Milestone: {milestone.title}
                            </Badge>
                          )}
                          {linkedKeys.map((key) => (
                            <Badge
                              key={key}
                              variant="outline"
                              className="border-emerald-500/30 bg-emerald-500/10 font-mono text-emerald-400"
                            >
                              {key}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {commit.files_changed.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {commit.files_changed.slice(0, 6).map((file) => (
                            <Badge key={file} variant="outline" className="font-mono text-[10px]">
                              {file}
                            </Badge>
                          ))}
                          {commit.files_changed.length > 6 && (
                            <span className="text-muted-foreground text-[10px]">
                              +{commit.files_changed.length - 6} more
                            </span>
                          )}
                        </div>
                      )}
                    </Card>
                  )
                })}
                {commits.length >= commitLimit && (
                  <div className="flex justify-center pt-2">
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      className="rounded-full"
                      onClick={() => setCommitLimit((prev) => prev + 50)}
                    >
                      Load More Commits
                    </Button>
                  </div>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="pull_requests" className="mt-4 space-y-2.5">
            {pullRequestsQuery.isLoading ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                Loading pull requests...
              </Card>
            ) : pullRequests.length === 0 ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                No pull requests synced yet. Sync repositories or send pull_request webhooks to see
                PR status here.
              </Card>
            ) : (
              pullRequests.map((pr) => (
                <Card
                  key={pr.id}
                  className="flex-wrap items-center justify-between gap-3 rounded-2xl p-4 sm:flex-row"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge
                        variant="secondary"
                        className="text-primary font-mono font-semibold"
                        render={<a href={pr.html_url} target="_blank" rel="noreferrer" />}
                      >
                        <GitPullRequestIcon className="size-3.5" />#{pr.pr_number}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={cn(
                          "capitalize",
                          pr.state === "merged"
                            ? "border-violet-500/30 bg-violet-500/10 text-violet-400"
                            : pr.state === "open"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                              : "text-muted-foreground"
                        )}
                      >
                        {pr.state}
                      </Badge>
                      <span className="font-mono text-[11px]">@{pr.author_login}</span>
                      {pr.head_branch && (
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {pr.head_branch} → {pr.base_branch ?? "main"}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium">{pr.title}</p>
                  </div>
                  <span className="text-muted-foreground font-mono text-[11px]">
                    {new Date(pr.updated_at).toLocaleDateString()}
                  </span>
                </Card>
              ))
            )}
          </TabsContent>
        </Tabs>
      </div>
    </WorkspaceShell>
  )
}

function MilestoneTaskList({ tasks }: { tasks: TaskRead[] }) {
  return (
    <ul className="space-y-1.5">
      {tasks.map((task) => (
        <li key={task.id} className="flex min-w-0 items-center gap-2 text-xs">
          <Badge variant="secondary" className="shrink-0 font-mono text-[10px] font-semibold">
            {task.task_key}
          </Badge>
          {task.status === "done" && <CheckIcon className="size-3.5 shrink-0 text-emerald-400" />}
          <span className="truncate">{task.title}</span>
        </li>
      ))}
    </ul>
  )
}
