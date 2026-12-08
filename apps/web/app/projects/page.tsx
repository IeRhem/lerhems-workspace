"use client"

import * as React from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Progress } from "@workspace/ui/components/progress"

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
              <Button className="rounded-full">Login with GitHub to Manage Projects</Button>
            </a>
          )}
        </div>

        {syncMessage && (
          <Card className="bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30">
            <p className="text-xs font-medium">{syncMessage}</p>
          </Card>
        )}

        {isAuthenticated ? (
          <>
            <Card className="rounded-2xl p-4">
              <form onSubmit={handleCreateProject} className="grid gap-3 sm:grid-cols-4">
                <Input
                  placeholder="Project name (e.g. API v2)"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-8 rounded-xl"
                  required
                />
                <Input
                  placeholder="Key prefix (e.g. API)"
                  value={keyPrefix}
                  maxLength={12}
                  onChange={(e) => setKeyPrefix(e.target.value.toUpperCase())}
                  className="h-8 rounded-xl font-mono"
                  required
                />
                <Input
                  placeholder="Short description (optional)"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="h-8 rounded-xl"
                />
                <Button type="submit" size="lg" className="rounded-xl">
                  Create Project
                </Button>
              </form>
            </Card>

            {(projectsQuery.data ?? []).length === 0 ? (
              <Card className="rounded-2xl p-6">
                <CardTitle>No projects yet</CardTitle>
                <CardDescription className="mt-1">
                  Create your first project above, then open it to attach a GitHub repository and
                  add tasks.
                </CardDescription>
              </Card>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {(projectsQuery.data ?? []).map((project) => (
                  <Card key={project.id} className="justify-between rounded-2xl py-4">
                    <CardHeader>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="font-mono font-semibold">
                          {project.key_prefix}
                        </Badge>
                        {project.is_public && (
                          <Badge
                            variant="outline"
                            className="border-sky-500/30 bg-sky-500/10 text-sky-400"
                          >
                            Public
                          </Badge>
                        )}
                      </div>
                      <CardAction>
                        <Badge variant="outline" className="capitalize">
                          {project.status}
                        </Badge>
                      </CardAction>
                      <CardTitle className="mt-1 text-base font-semibold">
                        <Link href={`/projects/${project.id}`} className="hover:underline">
                          {project.name}
                        </Link>
                      </CardTitle>
                      {project.description && (
                        <CardDescription className="line-clamp-2">
                          {project.description}
                        </CardDescription>
                      )}
                    </CardHeader>

                    <CardContent className="space-y-3">
                      {project.repos.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {project.repos.map((repo) => (
                            <Badge key={repo.id} variant="outline" className="font-mono text-[10px]">
                              {repo.full_name}
                            </Badge>
                          ))}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">
                            {project.completed_tasks}/{project.total_tasks} tasks
                          </span>
                          <span className="font-mono font-medium">{project.progress_percent}%</span>
                        </div>
                        <Progress value={project.progress_percent} />
                      </div>
                    </CardContent>

                    <CardFooter className="justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Link href={`/projects/${project.id}`}>
                          <Button size="sm" className="rounded-full">
                            Open →
                          </Button>
                        </Link>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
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
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}
          </>
        ) : (
          <Card className="rounded-2xl p-6">
            <CardTitle>GitHub OAuth required for live project syncing</CardTitle>
            <CardDescription className="mt-1">
              Once connected, Workspace creates task keys like{" "}
              <code className="font-mono">CORE-12</code> and auto-completes tasks when commits or
              PRs reference them—plus Gemini Flash suggests matches for untagged commits.
            </CardDescription>
          </Card>
        )}
      </div>
    </WorkspaceShell>
  )
}
