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

import { DatePicker } from "@/components/date-picker"
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  CancelIcon,
  CheckIcon,
  GitCommitIcon,
  GitMergeIcon,
  LinkIcon,
  MilestoneIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from "@/components/icons"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"
import { projectTaskFormSchema, type ProjectTaskFormValues } from "@/lib/schemas"

type ProjectStatus = components["schemas"]["ProjectRead"]["status"]
type TaskStatus = components["schemas"]["TaskRead"]["status"]
type PriorityLevel = components["schemas"]["TaskRead"]["priority"]
type TaskRead = components["schemas"]["TaskRead"]
type MilestoneRead = components["schemas"]["ProjectMilestoneRead"]
type ProjectTab = "tasks" | "milestones" | "commits"

const PROJECT_TABS: readonly ProjectTab[] = ["tasks", "milestones", "commits"]

function isProjectTab(value: unknown): value is ProjectTab {
  return typeof value === "string" && (PROJECT_TABS as readonly string[]).includes(value)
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
  const [taskDialogOpen, setTaskDialogOpen] = React.useState(false)
  const [repoSearch, setRepoSearch] = React.useState("")
  const [syncing, setSyncing] = React.useState(false)
  const [banner, setBanner] = React.useState<string | null>(null)

  const taskForm = useForm<ProjectTaskFormValues>({
    resolver: zodResolver(projectTaskFormSchema),
    defaultValues: {
      title: "",
      description: "",
      priority: "medium",
      due_date: "",
      linked_goal_id: "none",
    },
  })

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
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/{project_id}", {
        params: { path: { project_id: projectId } },
      })
      if (error) throw error
      return data
    },
  })

  const tasksQuery = useQuery({
    queryKey: ["project-tasks", projectId],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/{project_id}/tasks", {
        params: { path: { project_id: projectId } },
      })
      if (error) throw error
      return data
    },
  })

  const commitsQuery = useQuery({
    queryKey: ["project-commits", projectId],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/{project_id}/commits", {
        params: { path: { project_id: projectId } },
      })
      if (error) throw error
      return data
    },
  })

  const milestonesQuery = useQuery({
    queryKey: ["project-milestones", projectId],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/{project_id}/milestones", {
        params: { path: { project_id: projectId } },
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

  const availableReposQuery = useQuery({
    queryKey: ["github-available-repos"],
    enabled: isAuthenticated && showRepoPicker,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/github/available-repos")
      if (error) throw error
      return data
    },
  })

  async function refreshProjectData() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["project", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-tasks", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-commits", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["project-milestones", projectId] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ])
  }

  async function handleProjectPatch(patch: { status?: ProjectStatus; is_public?: boolean }) {
    await apiClient.PATCH("/api/v1/projects/{project_id}", {
      params: { path: { project_id: projectId } },
      body: patch,
    })
    await refreshProjectData()
  }

  async function handleAttachRepo(repo: components["schemas"]["GitHubRepoOption"]) {
    await apiClient.POST("/api/v1/projects/{project_id}/repos", {
      params: { path: { project_id: projectId } },
      body: {
        github_repo_id: repo.github_repo_id,
        full_name: repo.full_name,
        default_branch: repo.default_branch,
      },
    })
    setBanner(`Linked repository ${repo.full_name}. Click "Sync Commits" to import its history.`)
    await refreshProjectData()
  }

  async function handleUnlinkRepo(repoId: string, fullName: string) {
    await apiClient.DELETE("/api/v1/projects/{project_id}/repos/{repo_id}", {
      params: { path: { project_id: projectId, repo_id: repoId } },
    })
    setBanner(`Unlinked repository ${fullName}.`)
    await refreshProjectData()
  }

  async function handleSyncCommits() {
    setSyncing(true)
    setBanner(null)
    try {
      const { data, error } = await apiClient.POST("/api/v1/projects/{project_id}/sync", {
        params: { path: { project_id: projectId } },
      })
      if (error) {
        setBanner("Sync failed — check your GitHub connection or repository permissions.")
        return
      }
      if (data) {
        setBanner(
          `Synced ${data.commits_ingested} new commits · ${data.tasks_imported} done tasks imported · ${data.milestones_created} milestones from merges · ${data.tasks_auto_completed} tasks auto-completed · ${data.suggestions_created} AI suggestions.`
        )
        await refreshProjectData()
      }
    } finally {
      setSyncing(false)
    }
  }

  async function handleCreateTask(values: ProjectTaskFormValues) {
    const { error } = await apiClient.POST("/api/v1/projects/{project_id}/tasks", {
      params: { path: { project_id: projectId } },
      body: {
        title: values.title.trim(),
        description: values.description.trim() || null,
        status: "todo",
        priority: values.priority,
        due_date: values.due_date || null,
        linked_goal_id: values.linked_goal_id === "none" ? null : values.linked_goal_id,
      },
    })
    if (error) {
      taskForm.setError("root", { message: "Could not create task. Please try again." })
      return
    }
    taskForm.reset()
    setTaskDialogOpen(false)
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

  const milestoneByCommitSha = React.useMemo(() => {
    const map = new Map<string, MilestoneRead>()
    for (const milestone of milestones) {
      if (milestone.commit_sha) map.set(milestone.commit_sha, milestone)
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
            <a href="/api/v1/auth/github/login">
              <Button size="lg" className="rounded-full">
                Login with GitHub
              </Button>
            </a>
            <Link href="/projects">
              <Button size="lg" variant="outline" className="rounded-full">
                Back to Projects
              </Button>
            </Link>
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
                onClick={() => setShowRepoPicker(true)}
              >
                <LinkIcon />
                Link GitHub Repo ({project.repos.length})
              </Button>

              <Button size="lg" className="rounded-xl" disabled={syncing} onClick={handleSyncCommits}>
                <RefreshIcon />
                {syncing ? "Syncing..." : "Sync Commits"}
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                {project.completed_tasks} of {project.total_tasks} tasks completed
              </span>
              <span className="font-mono font-medium">{project.progress_percent}%</span>
            </div>
            <Progress value={project.progress_percent} className="[&_[data-slot=progress-track]]:h-2" />
          </div>

          {project.repos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-muted-foreground text-[11px]">Linked Repos:</span>
              {project.repos.map((repo) => (
                <Badge key={repo.id} variant="outline" className="gap-1.5 font-mono text-[11px]">
                  {repo.full_name} ({repo.default_branch})
                  <button
                    type="button"
                    onClick={() => handleUnlinkRepo(repo.id, repo.full_name)}
                    className="text-muted-foreground hover:text-destructive ml-1 inline-flex items-center"
                    title="Unlink repository"
                    aria-label={`Unlink ${repo.full_name}`}
                  >
                    <CancelIcon className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </Card>

        {banner && (
          <Card className="bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30">
            <p className="text-xs font-medium">{banner}</p>
          </Card>
        )}

        {/* GitHub Repo Picker Dialog */}
        <Dialog open={showRepoPicker} onOpenChange={setShowRepoPicker}>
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
                  <a href="/api/v1/auth/github/login">
                    <Button type="button" size="lg" variant="outline" className="rounded-full">
                      Reconnect GitHub
                    </Button>
                  </a>
                )}
              </div>

              {availableReposQuery.isLoading ? (
                <p className="text-muted-foreground py-4 text-xs">
                  Fetching your GitHub repositories...
                </p>
              ) : availableReposQuery.isError ? (
                <div className="border-destructive/30 bg-destructive/5 space-y-2 rounded-xl border p-3">
                  <p className="text-destructive text-xs">
                    Could not load GitHub repositories — your GitHub session may have expired.
                  </p>
                  <a href="/api/v1/auth/github/login" className="inline-block">
                    <Button type="button" size="lg" className="rounded-full">
                      Reconnect GitHub
                    </Button>
                  </a>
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
                onClick={() => setShowRepoPicker(false)}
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
                Commits ({commits.length})
              </TabsTrigger>
            </TabsList>

            {activeTab === "tasks" && (
              <div className="flex flex-wrap items-center gap-2">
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
                <Button
                  type="button"
                  size="lg"
                  className="rounded-full"
                  onClick={() => setTaskDialogOpen(true)}
                >
                  <PlusIcon />
                  Add Task
                </Button>
              </div>
            )}
          </div>

          <Dialog
            open={taskDialogOpen}
            onOpenChange={(open) => {
              setTaskDialogOpen(open)
              if (!open) taskForm.reset()
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Add Task</DialogTitle>
                <DialogDescription>
                  Auto-assigned key <span className="font-mono">{project.key_prefix}-#</span> so
                  commits referencing it can verify completion.
                </DialogDescription>
              </DialogHeader>

              <form
                onSubmit={taskForm.handleSubmit(handleCreateTask)}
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
                    onClick={() => setTaskDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="lg"
                    disabled={taskForm.formState.isSubmitting}
                    className="rounded-xl"
                  >
                    <PlusIcon />
                    {taskForm.formState.isSubmitting ? "Adding..." : "Add Task"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <TabsContent value="tasks" className="mt-4 space-y-4">

            {filteredTasks.length === 0 ? (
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
                      <Button size="lg" variant="ghost" onClick={() => handleDeleteTask(task.id)}>
                        <TrashIcon />
                        Delete
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="milestones" className="mt-4 space-y-3">
            {milestones.length === 0 && unreleasedDoneTasks.length === 0 ? (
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
                          <p className="text-sm font-semibold">Since last merge</p>
                          <p className="text-muted-foreground text-xs">
                            Completed work not yet part of a merge milestone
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
                              {milestone.description && milestone.description !== milestone.title && (
                                <span className="truncate">{milestone.description}</span>
                              )}
                            </div>
                          </div>
                          <Badge
                            variant="outline"
                            className="border-amber-500/30 bg-amber-500/10 font-mono text-amber-400"
                          >
                            {milestone.completed_task_count}/{milestone.task_count} tasks
                          </Badge>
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
            {commits.length === 0 ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                No commits synced yet. Link a GitHub repository above and click &ldquo;Sync
                Commits&rdquo;.
              </Card>
            ) : (
              commits.map((commit) => {
                const milestone = commit.is_merge ? milestoneByCommitSha.get(commit.sha) : undefined
                const linkedKeys = taskKeysByCommitId.get(commit.id) ?? []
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
                      <span className="text-emerald-400">+{commit.additions}</span>
                      <span className="text-rose-400">-{commit.deletions}</span>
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
              })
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
