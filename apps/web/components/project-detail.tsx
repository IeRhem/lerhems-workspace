"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { components } from "@workspace/api-client"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

type ProjectStatus = components["schemas"]["ProjectRead"]["status"]
type TaskStatus = components["schemas"]["TaskRead"]["status"]
type PriorityLevel = components["schemas"]["TaskRead"]["priority"]

export function ProjectDetailView({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = React.useState<"tasks" | "commits">("tasks")
  const [statusFilter, setStatusFilter] = React.useState<"all" | TaskStatus>("all")
  const [showRepoPicker, setShowRepoPicker] = React.useState(false)
  const [repoSearch, setRepoSearch] = React.useState("")
  const [syncing, setSyncing] = React.useState(false)
  const [banner, setBanner] = React.useState<string | null>(null)

  const [taskTitle, setTaskTitle] = React.useState("")
  const [taskDescription, setTaskDescription] = React.useState("")
  const [taskPriority, setTaskPriority] = React.useState<PriorityLevel>("medium")
  const [taskDueDate, setTaskDueDate] = React.useState("")
  const [linkedGoalId, setLinkedGoalId] = React.useState("")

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
    setBanner(`Linked repository ${repo.full_name}. Click "Sync Commits" to ingest recent commits.`)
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
          `Synced ${data.commits_ingested} new commits · ${data.tasks_auto_completed} tasks auto-completed · ${data.suggestions_created} AI suggestions.`
        )
        await refreshProjectData()
      }
    } finally {
      setSyncing(false)
    }
  }

  async function handleCreateTask(event: React.FormEvent) {
    event.preventDefault()
    if (!taskTitle.trim()) return
    await apiClient.POST("/api/v1/projects/{project_id}/tasks", {
      params: { path: { project_id: projectId } },
      body: {
        title: taskTitle.trim(),
        description: taskDescription.trim() || null,
        status: "todo",
        priority: taskPriority,
        due_date: taskDueDate || null,
        linked_goal_id: linkedGoalId || null,
      },
    })
    setTaskTitle("")
    setTaskDescription("")
    setTaskDueDate("")
    setLinkedGoalId("")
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
  const attachedRepoIds = new Set((project?.repos ?? []).map((r) => r.github_repo_id))

  const filteredTasks = tasks.filter((t) =>
    statusFilter === "all" ? true : t.status === statusFilter
  )

  const filteredAvailableRepos = (availableReposQuery.data ?? []).filter((repo) =>
    repo.full_name.toLowerCase().includes(repoSearch.trim().toLowerCase())
  )

  if (!isAuthenticated) {
    return (
      <WorkspaceShell>
        <div className="border-border bg-card rounded-2xl border p-6 text-sm">
          <p className="font-semibold">Sign in with GitHub to view project details</p>
          <p className="text-muted-foreground mt-1 text-xs">
            Project repositories, task commit links, and sync controls require your authenticated
            session.
          </p>
          <div className="mt-4 flex gap-2">
            <a href="/api/v1/auth/github/login">
              <Button>Login with GitHub</Button>
            </a>
            <Link href="/projects">
              <Button variant="outline">Back to Projects</Button>
            </Link>
          </div>
        </div>
      </WorkspaceShell>
    )
  }

  if (projectQuery.isLoading) {
    return (
      <WorkspaceShell>
        <div className="border-border bg-card rounded-2xl border p-6 text-xs">
          Loading project...
        </div>
      </WorkspaceShell>
    )
  }

  if (!project) {
    return (
      <WorkspaceShell>
        <div className="border-border bg-card rounded-2xl border p-6 text-sm">
          <p className="font-semibold">Project not found</p>
          <Link href="/projects" className="text-primary mt-2 inline-block text-xs hover:underline">
            ← Return to Projects
          </Link>
        </div>
      </WorkspaceShell>
    )
  }

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-6">
        {/* Header Bar */}
        <section className="border-border bg-card flex flex-col gap-4 rounded-2xl border p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs">
                <Link href="/projects" className="text-muted-foreground hover:text-foreground">
                  Projects
                </Link>
                <span className="text-muted-foreground">/</span>
                <span className="bg-muted rounded px-2 py-0.5 font-mono text-[11px] font-semibold">
                  {project.key_prefix}
                </span>
                {project.is_public && project.public_slug && (
                  <Link
                    href={`/p/${project.public_slug}`}
                    className="border-sky-500/30 bg-sky-500/10 text-sky-300 rounded-full border px-2.5 py-0.5 text-[11px] hover:underline"
                  >
                    Public Roadmap /p/{project.public_slug} ↗
                  </Link>
                )}
              </div>
              <h1 className="font-heading text-2xl font-bold tracking-tight">{project.name}</h1>
              {project.description && (
                <p className="text-muted-foreground text-xs">{project.description}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={project.status}
                onChange={(e) => handleProjectPatch({ status: e.target.value as ProjectStatus })}
                className="border-border bg-background rounded-xl border px-2.5 py-1.5 text-xs capitalize"
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>

              <Button
                size="sm"
                variant={project.is_public ? "secondary" : "outline"}
                onClick={() => handleProjectPatch({ is_public: !project.is_public })}
              >
                {project.is_public ? "Public: On" : "Make Public"}
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowRepoPicker((prev) => !prev)}
              >
                {showRepoPicker ? "Close Repo Picker" : `Link GitHub Repo (${project.repos.length})`}
              </Button>

              <Button size="sm" disabled={syncing} onClick={handleSyncCommits}>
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
            <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
              <div
                className="bg-primary h-full rounded-full transition-all"
                style={{ width: `${Math.min(100, project.progress_percent)}%` }}
              />
            </div>
          </div>

          {project.repos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-muted-foreground text-[11px]">Linked Repos:</span>
              {project.repos.map((repo) => (
                <span
                  key={repo.id}
                  className="border-border bg-background inline-flex items-center gap-2 rounded-full border px-2.5 py-0.5 font-mono text-[11px]"
                >
                  {repo.full_name} ({repo.default_branch})
                  <button
                    type="button"
                    onClick={() => handleUnlinkRepo(repo.id, repo.full_name)}
                    className="text-muted-foreground hover:text-destructive"
                    title="Unlink repository"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>

        {banner && (
          <div className="border-primary/30 bg-primary/10 text-primary rounded-xl border px-3.5 py-2 text-xs">
            {banner}
          </div>
        )}

        {/* GitHub Repo Picker Panel */}
        {showRepoPicker && (
          <section className="border-border bg-card space-y-3 rounded-2xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Attach GitHub Repository</h2>
                <p className="text-muted-foreground text-xs">
                  Commits mentioning <code className="font-mono">{project.key_prefix}-1</code>{" "}
                  auto-complete tasks; untagged commits are evaluated by Gemini Flash.
                </p>
              </div>
              <input
                type="text"
                placeholder="Filter repositories..."
                value={repoSearch}
                onChange={(e) => setRepoSearch(e.target.value)}
                className="border-border bg-background w-60 rounded-xl border px-3 py-1.5 text-xs outline-none"
              />
            </div>

            {availableReposQuery.isLoading ? (
              <p className="text-muted-foreground text-xs">Fetching your GitHub repositories...</p>
            ) : availableReposQuery.isError ? (
              <p className="text-destructive text-xs">
                Could not load GitHub repositories. Make sure your account has repo scope granted.
              </p>
            ) : (
              <div className="grid max-h-64 gap-2 overflow-y-auto md:grid-cols-2">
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
                        <span className="text-emerald-400 text-[11px] font-medium">Linked</span>
                      ) : (
                        <Button size="xs" onClick={() => handleAttachRepo(repo)}>
                          Attach
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* Tabs */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("tasks")}
              className={cn(
                "rounded-full border px-4 py-1.5 text-xs font-medium transition-colors",
                activeTab === "tasks"
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              Tasks ({tasks.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("commits")}
              className={cn(
                "rounded-full border px-4 py-1.5 text-xs font-medium transition-colors",
                activeTab === "commits"
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              Commits ({commits.length})
            </button>
          </div>

          {activeTab === "tasks" && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "todo", "in_progress", "needs_review", "done"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[11px] capitalize transition-colors",
                    statusFilter === status
                      ? "border-primary bg-primary/15 text-primary font-medium"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {status.replace("_", " ")}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeTab === "tasks" ? (
          <div className="space-y-4">
            {/* Add Task Form */}
            <form
              onSubmit={handleCreateTask}
              className="border-border bg-card grid gap-2.5 rounded-2xl border p-4 md:grid-cols-6"
            >
              <input
                type="text"
                placeholder={`New task title (auto-assigned ${project.key_prefix}-#)`}
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                className="border-border bg-background rounded-xl border px-3 py-2 text-xs outline-none md:col-span-2"
                required
              />
              <input
                type="text"
                placeholder="Description (optional)"
                value={taskDescription}
                onChange={(e) => setTaskDescription(e.target.value)}
                className="border-border bg-background rounded-xl border px-3 py-2 text-xs outline-none"
              />
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as PriorityLevel)}
                className="border-border bg-background rounded-xl border px-2.5 py-2 text-xs"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                  className="border-border bg-background w-full rounded-xl border px-2.5 py-2 text-xs"
                />
                {(goalsQuery.data ?? []).length > 0 && (
                  <select
                    value={linkedGoalId}
                    onChange={(e) => setLinkedGoalId(e.target.value)}
                    className="border-border bg-background max-w-32 rounded-xl border px-2 py-2 text-xs"
                  >
                    <option value="">No goal</option>
                    {(goalsQuery.data ?? []).map((goal) => (
                      <option key={goal.id} value={goal.id}>
                        {goal.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <Button type="submit">+ Add Task</Button>
            </form>

            {/* Task List */}
            {filteredTasks.length === 0 ? (
              <div className="border-border bg-card text-muted-foreground rounded-2xl border p-6 text-xs">
                No tasks match this filter.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredTasks.map((task) => (
                  <div
                    key={task.id}
                    className="border-border bg-card flex flex-col gap-3 rounded-2xl border p-4 md:flex-row md:items-center md:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="bg-muted rounded px-2 py-0.5 font-mono font-semibold">
                          {task.task_key}
                        </span>
                        <span className="border-border rounded-full border px-2 py-0.5 capitalize">
                          {task.priority}
                        </span>
                        {task.completion_source && (
                          <span className="border-emerald-500/30 bg-emerald-500/10 text-emerald-300 rounded-full border px-2 py-0.5 font-mono">
                            {task.completion_source}
                          </span>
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
                                    size="xs"
                                    onClick={() => handleReviewLink(link.id, "approve")}
                                  >
                                    Approve
                                  </Button>
                                  <Button
                                    size="xs"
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
                      <select
                        value={task.status}
                        onChange={(e) =>
                          handleTaskStatusChange(task.id, e.target.value as TaskStatus)
                        }
                        className="border-border bg-background rounded-xl border px-2.5 py-1.5 text-xs capitalize"
                      >
                        <option value="todo">Todo</option>
                        <option value="in_progress">In Progress</option>
                        <option value="needs_review">Needs Review</option>
                        <option value="done">Done</option>
                      </select>
                      <Button size="sm" variant="ghost" onClick={() => handleDeleteTask(task.id)}>
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {commits.length === 0 ? (
              <div className="border-border bg-card text-muted-foreground rounded-2xl border p-6 text-xs">
                No commits synced yet. Link a GitHub repository above and click &ldquo;Sync
                Commits&rdquo;.
              </div>
            ) : (
              commits.map((commit) => (
                <div
                  key={commit.id}
                  className="border-border bg-card flex flex-col gap-2 rounded-2xl border p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <a
                        href={commit.html_url}
                        target="_blank"
                        rel="noreferrer"
                        className="bg-muted text-primary rounded px-2 py-0.5 font-mono font-semibold hover:underline"
                      >
                        {commit.sha.slice(0, 7)}
                      </a>
                      <span className="font-medium">{commit.author_name}</span>
                      {commit.branch && (
                        <span className="border-border rounded-full border px-2 py-0.5 font-mono text-[11px]">
                          {commit.branch}
                        </span>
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

                  {commit.files_changed.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {commit.files_changed.slice(0, 6).map((file) => (
                        <span
                          key={file}
                          className="border-border bg-background text-muted-foreground rounded-md border px-2 py-0.5 font-mono text-[10px]"
                        >
                          {file}
                        </span>
                      ))}
                      {commit.files_changed.length > 6 && (
                        <span className="text-muted-foreground text-[10px]">
                          +{commit.files_changed.length - 6} more
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
