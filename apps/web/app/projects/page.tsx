"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@workspace/ui/components/button"

import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

export default function ProjectsPage() {
  const queryClient = useQueryClient()
  const [name, setName] = React.useState("")
  const [keyPrefix, setKeyPrefix] = React.useState("")
  const [description, setDescription] = React.useState("")
  const [syncMessage, setSyncMessage] = React.useState<string | null>(null)
  const [syncingId, setSyncingId] = React.useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null)

  const authQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/me")
      if (error) throw error
      return data
    },
  })

  const isAuthenticated = Boolean(authQuery.data?.authenticated)

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects")
      if (error) throw error
      return data
    },
  })

  async function handleCreateProject(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim() || !keyPrefix.trim()) return
    await apiClient.POST("/api/v1/projects", {
      body: {
        name: name.trim(),
        key_prefix: keyPrefix.trim().toUpperCase(),
        description: description.trim() || null,
        accent_color: "#84cc16",
        status: "active",
        is_public: false,
      },
    })
    setName("")
    setKeyPrefix("")
    setDescription("")
    await queryClient.invalidateQueries({ queryKey: ["projects"] })
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  async function handleSync(projectId: string) {
    setSyncMessage(null)
    setSyncingId(projectId)
    try {
      const { data, error } = await apiClient.POST("/api/v1/projects/{project_id}/sync", {
        params: { path: { project_id: projectId } },
      })
      if (error) {
        setSyncMessage("Sync failed — ensure GitHub is connected and a repo is linked.")
        return
      }
      if (data) {
        setSyncMessage(
          `Synced ${data.commits_ingested} commits · ${data.tasks_auto_completed} auto-completed · ${data.suggestions_created} AI suggestions.`
        )
        await queryClient.invalidateQueries({ queryKey: ["projects"] })
        await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      }
    } finally {
      setSyncingId(null)
    }
  }

  async function handleDelete(projectId: string) {
    await apiClient.DELETE("/api/v1/projects/{project_id}", {
      params: { path: { project_id: projectId } },
    })
    setConfirmDeleteId(null)
    await queryClient.invalidateQueries({ queryKey: ["projects"] })
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-bold tracking-tight">Projects &amp; Repos</h1>
            <p className="text-muted-foreground text-xs md:text-sm">
              Link GitHub repositories, manage task keys (e.g. CORE-1), and verify work from
              commits.
            </p>
          </div>
          {!isAuthenticated && (
            <a href="/api/v1/auth/github/login">
              <Button>Login with GitHub to Manage Projects</Button>
            </a>
          )}
        </div>

        {syncMessage && (
          <div className="border-primary/30 bg-primary/10 text-primary rounded-xl border px-3.5 py-2 text-xs">
            {syncMessage}
          </div>
        )}

        {isAuthenticated ? (
          <>
            <form
              onSubmit={handleCreateProject}
              className="border-border bg-card grid gap-3 rounded-2xl border p-4 sm:grid-cols-4"
            >
              <input
                type="text"
                placeholder="Project name (e.g. API v2)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="border-border bg-background rounded-xl border px-3 py-2 text-xs outline-none"
                required
              />
              <input
                type="text"
                placeholder="Key prefix (e.g. API)"
                value={keyPrefix}
                maxLength={12}
                onChange={(e) => setKeyPrefix(e.target.value.toUpperCase())}
                className="border-border bg-background rounded-xl border px-3 py-2 font-mono text-xs outline-none"
                required
              />
              <input
                type="text"
                placeholder="Short description (optional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="border-border bg-background rounded-xl border px-3 py-2 text-xs outline-none"
              />
              <Button type="submit">Create Project</Button>
            </form>

            {(projectsQuery.data ?? []).length === 0 ? (
              <div className="border-border bg-card rounded-2xl border p-6 text-sm">
                <p className="font-medium">No projects yet</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Create your first project above, then open it to attach a GitHub repository and
                  add tasks.
                </p>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {(projectsQuery.data ?? []).map((project) => (
                  <div
                    key={project.id}
                    className="border-border bg-card flex flex-col justify-between gap-4 rounded-2xl border p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="bg-muted rounded px-2 py-0.5 font-mono text-[11px] font-semibold">
                          {project.key_prefix}
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px]">
                          {project.is_public && (
                            <span className="border-sky-500/30 bg-sky-500/10 text-sky-300 rounded-full border px-2 py-0.5">
                              Public
                            </span>
                          )}
                          <span className="border-border rounded-full border px-2 py-0.5 capitalize">
                            {project.status}
                          </span>
                        </div>
                      </div>
                      <Link href={`/projects/${project.id}`} className="block hover:underline">
                        <h2 className="text-base font-semibold">{project.name}</h2>
                      </Link>
                      {project.description && (
                        <p className="text-muted-foreground line-clamp-2 text-xs">
                          {project.description}
                        </p>
                      )}
                      {project.repos.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {project.repos.map((repo) => (
                            <span
                              key={repo.id}
                              className="border-border bg-background text-muted-foreground rounded-full border px-2 py-0.5 font-mono text-[10px]"
                            >
                              {repo.full_name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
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

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5">
                          <Link href={`/projects/${project.id}`}>
                            <Button size="sm">Open →</Button>
                          </Link>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={syncingId === project.id}
                            onClick={() => handleSync(project.id)}
                          >
                            {syncingId === project.id ? "Syncing..." : "Sync Commits"}
                          </Button>
                        </div>

                        {confirmDeleteId === project.id ? (
                          <div className="flex items-center gap-1">
                            <Button
                              size="xs"
                              variant="destructive"
                              onClick={() => handleDelete(project.id)}
                            >
                              Confirm
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setConfirmDeleteId(project.id)}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="border-border bg-card rounded-2xl border p-6 text-sm">
            <p className="font-medium">GitHub OAuth required for live project syncing</p>
            <p className="text-muted-foreground mt-1 text-xs">
              Once connected, Workspace creates task keys like{" "}
              <code className="font-mono">CORE-12</code> and auto-completes tasks when commits or
              PRs reference them—plus Gemini Flash suggests matches for untagged commits.
            </p>
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
