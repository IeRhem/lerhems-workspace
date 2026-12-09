"use client"

import * as React from "react"
import Link from "next/link"
import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Controller, useForm } from "react-hook-form"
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

import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"
import { projectFormSchema, type ProjectFormValues } from "@/lib/schemas"

export default function ProjectsPage() {
  const queryClient = useQueryClient()
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false)
  const [syncMessage, setSyncMessage] = React.useState<string | null>(null)
  const [syncingId, setSyncingId] = React.useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null)

  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: {
      name: "",
      key_prefix: "",
      description: "",
      selected_repo_id: "none",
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

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects")
      if (error) throw error
      return data
    },
  })

  const availableReposQuery = useQuery({
    queryKey: ["github-available-repos"],
    enabled: isAuthenticated && createDialogOpen,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/github/available-repos")
      if (error) throw error
      return data
    },
  })

  const repoSelectItems = React.useMemo(() => {
    const map: Record<string, string> = { none: "Link later (none)" }
    for (const repo of availableReposQuery.data ?? []) {
      map[String(repo.github_repo_id)] = `${repo.full_name} (${repo.private ? "Private" : "Public"})`
    }
    return map
  }, [availableReposQuery.data])

  async function handleCreateProject(values: ProjectFormValues) {
    const { data: created, error } = await apiClient.POST("/api/v1/projects", {
      body: {
        name: values.name.trim(),
        key_prefix: values.key_prefix.trim().toUpperCase(),
        description: values.description.trim() || null,
        accent_color: "#84cc16",
        status: "active",
        is_public: false,
      },
    })
    if (error || !created) {
      form.setError("root", {
        message: "Could not create project. Make sure the key prefix is unique.",
      })
      return
    }

    if (values.selected_repo_id !== "none") {
      const chosenRepo = (availableReposQuery.data ?? []).find(
        (repo) => String(repo.github_repo_id) === values.selected_repo_id
      )
      if (chosenRepo) {
        await apiClient.POST("/api/v1/projects/{project_id}/repos", {
          params: { path: { project_id: created.id } },
          body: {
            github_repo_id: chosenRepo.github_repo_id,
            full_name: chosenRepo.full_name,
            default_branch: chosenRepo.default_branch,
          },
        })
      }
    }

    form.reset()
    setCreateDialogOpen(false)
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
          {isAuthenticated ? (
            <Button size="lg" className="rounded-full" onClick={() => setCreateDialogOpen(true)}>
              + New Project
            </Button>
          ) : (
            <a href="/api/v1/auth/github/login">
              <Button size="lg" className="rounded-full">
                Login with GitHub to Manage Projects
              </Button>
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
            <Dialog
              open={createDialogOpen}
              onOpenChange={(open) => {
                setCreateDialogOpen(open)
                if (!open) form.reset()
              }}
            >
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>New Project</DialogTitle>
                  <DialogDescription>
                    Create a project and optionally link a GitHub repository for commit tracking.
                  </DialogDescription>
                </DialogHeader>

                <form
                  onSubmit={form.handleSubmit(handleCreateProject)}
                  noValidate
                  className="space-y-4"
                >
                  <FieldGroup className="gap-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Controller
                        control={form.control}
                        name="name"
                        render={({ field, fieldState }) => (
                          <Field data-invalid={fieldState.invalid} className="sm:col-span-2">
                            <FieldLabel htmlFor="project-name">Project name</FieldLabel>
                            <Input
                              {...field}
                              id="project-name"
                              autoFocus
                              aria-invalid={fieldState.invalid}
                              placeholder="e.g. API v2"
                              className="h-9 rounded-xl"
                            />
                            <FieldError errors={[fieldState.error]} />
                          </Field>
                        )}
                      />

                      <Controller
                        control={form.control}
                        name="key_prefix"
                        render={({ field, fieldState }) => (
                          <Field data-invalid={fieldState.invalid}>
                            <FieldLabel htmlFor="project-key-prefix">Key prefix</FieldLabel>
                            <Input
                              {...field}
                              id="project-key-prefix"
                              maxLength={12}
                              aria-invalid={fieldState.invalid}
                              onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                              placeholder="e.g. API"
                              className="h-9 rounded-xl font-mono"
                            />
                            <FieldError errors={[fieldState.error]} />
                          </Field>
                        )}
                      />
                    </div>

                    <Controller
                      control={form.control}
                      name="description"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel htmlFor="project-description">
                            Description (optional)
                          </FieldLabel>
                          <Input
                            {...field}
                            id="project-description"
                            aria-invalid={fieldState.invalid}
                            placeholder="Short description of this project"
                            className="h-9 rounded-xl"
                          />
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />

                    <Controller
                      control={form.control}
                      name="selected_repo_id"
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <div className="flex items-center justify-between gap-2">
                            <FieldLabel htmlFor="project-repo">
                              GitHub repository (optional)
                            </FieldLabel>
                            {availableReposQuery.isError && (
                              <a href="/api/v1/auth/github/login">
                                <Button
                                  type="button"
                                  size="lg"
                                  variant="outline"
                                  className="rounded-full"
                                >
                                  Reconnect GitHub
                                </Button>
                              </a>
                            )}
                          </div>
                          <Select
                            value={field.value}
                            items={repoSelectItems}
                            onValueChange={(val) => {
                              if (val) field.onChange(val)
                            }}
                          >
                            <SelectTrigger
                              id="project-repo"
                              aria-invalid={fieldState.invalid}
                              className="w-full rounded-xl data-[size=default]:h-9"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent alignItemWithTrigger={false}>
                              <SelectGroup>
                                <SelectItem value="none">Link later (none)</SelectItem>
                                {(availableReposQuery.data ?? []).map((repo) => (
                                  <SelectItem
                                    key={repo.github_repo_id}
                                    value={String(repo.github_repo_id)}
                                  >
                                    {repo.full_name} ({repo.private ? "Private" : "Public"})
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                          {availableReposQuery.isLoading && (
                            <p className="text-muted-foreground text-[11px]">
                              Loading your GitHub repositories...
                            </p>
                          )}
                          {availableReposQuery.isError && (
                            <p className="text-destructive text-[11px]">
                              GitHub session expired or needs permission. Click &ldquo;Reconnect
                              GitHub&rdquo; above to load repositories.
                            </p>
                          )}
                          <FieldError errors={[fieldState.error]} />
                        </Field>
                      )}
                    />
                  </FieldGroup>

                  {form.formState.errors.root && (
                    <FieldError errors={[form.formState.errors.root]} />
                  )}

                  <DialogFooter className="pt-2">
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      className="rounded-xl"
                      onClick={() => setCreateDialogOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="lg"
                      disabled={form.formState.isSubmitting}
                      className="rounded-xl"
                    >
                      {form.formState.isSubmitting ? "Creating..." : "Create Project"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            {(projectsQuery.data ?? []).length === 0 ? (
              <Card className="rounded-2xl p-6">
                <CardTitle>No projects yet</CardTitle>
                <CardDescription className="mt-1">
                  Click &ldquo;+ New Project&rdquo; to create your first project, link a GitHub
                  repository, and add tasks.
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
                          <Button size="lg" className="rounded-full">
                            Open →
                          </Button>
                        </Link>
                        <Button
                          size="lg"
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
                            size="lg"
                            variant="destructive"
                            onClick={() => handleDelete(project.id)}
                          >
                            Confirm
                          </Button>
                          <Button
                            size="lg"
                            variant="ghost"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="lg"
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
