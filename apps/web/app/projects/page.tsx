"use client"

import * as React from "react"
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
  }

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-bold tracking-tight">Projects &amp; Repos</h1>
            <p className="text-muted-foreground text-xs md:text-sm">
              Link GitHub repositories, generate task keys (e.g. CORE-1), and verify work from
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

            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(projectsQuery.data ?? []).map((project) => (
                <div
                  key={project.id}
                  className="border-border bg-card flex flex-col justify-between gap-3 rounded-2xl border p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="bg-muted rounded px-2 py-0.5 font-mono text-[11px]">
                        {project.key_prefix}
                      </span>
                      <span className="text-muted-foreground text-xs">{project.progress_percent}%</span>
                    </div>
                    <h2 className="text-base font-semibold">{project.name}</h2>
                    {project.description && (
                      <p className="text-muted-foreground text-xs">{project.description}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <span className="text-muted-foreground text-xs">
                      {project.completed_tasks}/{project.total_tasks} tasks · {project.repos.length}{" "}
                      repos
                    </span>
                    <Button size="sm" variant="outline" onClick={() => handleSync(project.id)}>
                      Sync Commits
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="border-border bg-card rounded-2xl border p-6 text-sm">
            <p className="font-medium">GitHub OAuth required for live project syncing</p>
            <p className="text-muted-foreground mt-1 text-xs">
              Once connected, Workspace creates task keys like <code className="font-mono">CORE-12</code>{" "}
              and auto-completes tasks when commits or PRs reference them—plus Gemini Flash suggests
              matches for untagged commits.
            </p>
          </div>
        )}
      </div>
    </WorkspaceShell>
  )
}
