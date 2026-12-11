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

import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  GitBranchIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from "@/components/icons"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"
import { projectFormSchema, type ProjectFormValues } from "@/lib/schemas"

const DEFAULT_PROJECT_FORM_VALUES: ProjectFormValues = {
  name: "",
  key_prefix: "",
  description: "",
  selected_repo_id: "none",
}

function deriveKeyPrefix(fullName: string): string {
  const shortName = fullName.split("/").pop() ?? fullName
  const alphaNum = shortName.replace(/[^A-Za-z0-9]/g, "").toUpperCase()
  if (alphaNum.length >= 2) return alphaNum.slice(0, 6)
  return "REPO"
}

export default function ProjectsPage() {
  const queryClient = useQueryClient()
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false)
  const [pendingCreatedProjectId, setPendingCreatedProjectId] = React.useState<string | null>(null)
  const [repoSearch, setRepoSearch] = React.useState("")
  const [syncMessage, setSyncMessage] = React.useState<string | null>(null)
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [syncingIds, setSyncingIds] = React.useState<Set<string>>(() => new Set())
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null)

  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: DEFAULT_PROJECT_FORM_VALUES,
  })

  const closeCreateDialog = React.useCallback(() => {
    setCreateDialogOpen(false)
    setPendingCreatedProjectId(null)
    form.reset(DEFAULT_PROJECT_FORM_VALUES)
  }, [form])

  const openBlankCreateDialog = React.useCallback(() => {
    setPendingCreatedProjectId(null)
    form.reset(DEFAULT_PROJECT_FORM_VALUES)
    setCreateDialogOpen(true)
  }, [form])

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
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects/github/available-repos")
      if (error) throw error
      return data
    },
  })

  const linkedRepoIds = React.useMemo(
    () =>
      new Set(
        (projectsQuery.data ?? []).flatMap((project) =>
          project.repos.map((repo) => repo.github_repo_id)
        )
      ),
    [projectsQuery.data]
  )

  const filteredRepos = React.useMemo(() => {
    const query = repoSearch.trim().toLowerCase()
    const list = availableReposQuery.data ?? []
    if (!query) return list
    return list.filter((repo) => repo.full_name.toLowerCase().includes(query))
  }, [availableReposQuery.data, repoSearch])

  function openCreateWithRepo(repo: components["schemas"]["GitHubRepoOption"]) {
    const shortName = repo.full_name.split("/").pop() ?? repo.full_name
    setPendingCreatedProjectId(null)
    form.reset({
      name: shortName,
      key_prefix: deriveKeyPrefix(repo.full_name),
      description: "",
      selected_repo_id: String(repo.github_repo_id),
    })
    setCreateDialogOpen(true)
  }

  const repoSelectItems = React.useMemo(() => {
    const map: Record<string, string> = { none: "Link later (none)" }
    for (const repo of availableReposQuery.data ?? []) {
      map[String(repo.github_repo_id)] = `${repo.full_name} (${repo.private ? "Private" : "Public"})`
    }
    return map
  }, [availableReposQuery.data])

  async function handleCreateProject(values: ProjectFormValues) {
    let targetProjectId = pendingCreatedProjectId

    if (!targetProjectId) {
      const { data: created, error, response } = await apiClient.POST("/api/v1/projects", {
        body: {
          name: values.name.trim(),
          key_prefix: values.key_prefix.trim().toUpperCase(),
          description: values.description.trim() || null,
          accent_color: "#84cc16",
          status: "active",
          is_public: false,
        },
      })
      if (error || !created || !response.ok) {
        form.setError("root", {
          message: "Could not create project. Make sure the key prefix is unique.",
        })
        return
      }
      targetProjectId = created.id
    }

    if (values.selected_repo_id !== "none") {
      const chosenRepo = (availableReposQuery.data ?? []).find(
        (repo) => String(repo.github_repo_id) === values.selected_repo_id
      )
      if (!chosenRepo) {
        setPendingCreatedProjectId(targetProjectId)
        await queryClient.invalidateQueries({ queryKey: ["projects"] })
        await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
        form.setError("root", {
          message:
            "Project was created, but the selected GitHub repository is not loaded. Refresh or select Link later (none).",
        })
        return
      }

      const { error: attachError, response: attachResponse } = await apiClient.POST(
        "/api/v1/projects/{project_id}/repos",
        {
          params: { path: { project_id: targetProjectId } },
          body: {
            github_repo_id: chosenRepo.github_repo_id,
            full_name: chosenRepo.full_name,
            default_branch: chosenRepo.default_branch,
          },
        }
      )
      if (attachError || !attachResponse.ok) {
        setPendingCreatedProjectId(targetProjectId)
        await queryClient.invalidateQueries({ queryKey: ["projects"] })
        await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
        form.setError("root", {
          message:
            "Project was created, but linking the GitHub repository failed. Click Retry Attachment or choose Link later (none).",
        })
        return
      }
    }

    closeCreateDialog()
    await queryClient.invalidateQueries({ queryKey: ["projects"] })
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  async function handleSync(projectId: string) {
    setSyncMessage(null)
    setErrorMessage(null)
    setSyncingIds((prev) => {
      const next = new Set(prev)
      next.add(projectId)
      return next
    })
    try {
      const { data, error, response } = await apiClient.POST("/api/v1/projects/{project_id}/sync", {
        params: { path: { project_id: projectId } },
      })
      if (error || !response.ok) {
        setErrorMessage("Sync failed — ensure GitHub is connected and a repo is linked.")
        return
      }
      if (data) {
        setSyncMessage(
          `Synced ${data.commits_ingested} new commits · ${data.tasks_imported} done tasks imported · ${data.milestones_created} milestones from merges · ${data.tasks_auto_completed} tasks auto-completed · ${data.suggestions_created} AI suggestions.`
        )
        await queryClient.invalidateQueries({ queryKey: ["projects"] })
        await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      }
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev)
        next.delete(projectId)
        return next
      })
    }
  }

  async function handleDelete(projectId: string) {
    setErrorMessage(null)
    const { error, response } = await apiClient.DELETE("/api/v1/projects/{project_id}", {
      params: { path: { project_id: projectId } },
    })
    if (error || !response.ok) {
      setErrorMessage(
        response.status === 401
          ? "Delete failed — your session expired. Please sign in with GitHub and retry."
          : "Could not delete project. Please retry."
      )
      return
    }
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
            <Button size="lg" className="rounded-full" onClick={openBlankCreateDialog}>
              <PlusIcon />
              New Project
            </Button>
          ) : (
            <Button
              size="lg"
              nativeButton={false}
              render={<a href="/api/v1/auth/github/login" />}
              className="rounded-full"
            >
              Login with GitHub to Manage Projects
            </Button>
          )}
        </div>

        {syncMessage && (
          <Card className="bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30">
            <p className="text-xs font-medium">{syncMessage}</p>
          </Card>
        )}

        {errorMessage && (
          <Card className="border-destructive/30 bg-destructive/10 text-destructive rounded-xl px-4 py-2.5">
            <p className="text-xs font-medium">{errorMessage}</p>
          </Card>
        )}

        {isAuthenticated ? (
          <>
            <Dialog
              open={createDialogOpen}
              onOpenChange={(open) => {
                if (open) setCreateDialogOpen(true)
                else closeCreateDialog()
              }}
            >
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>
                    {pendingCreatedProjectId ? "Attach Repository to Project" : "New Project"}
                  </DialogTitle>
                  <DialogDescription>
                    {pendingCreatedProjectId
                      ? "Your project was created. Retry attaching a GitHub repository or choose Link later (none) to finish."
                      : "Create a project and optionally link a GitHub repository for commit tracking."}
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
                              disabled={Boolean(pendingCreatedProjectId)}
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
                              disabled={Boolean(pendingCreatedProjectId)}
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
                            disabled={Boolean(pendingCreatedProjectId)}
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
                      onClick={closeCreateDialog}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="lg"
                      disabled={form.formState.isSubmitting}
                      className="rounded-xl"
                    >
                      <PlusIcon />
                      {form.formState.isSubmitting
                        ? pendingCreatedProjectId
                          ? "Linking..."
                          : "Creating..."
                        : pendingCreatedProjectId
                          ? "Retry Attachment"
                          : "Create Project"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            {projectsQuery.isLoading ? (
              <Card className="text-muted-foreground rounded-2xl p-6 text-xs">
                Loading projects...
              </Card>
            ) : projectsQuery.isError ? (
              <Card className="border-destructive/30 bg-destructive/5 flex-wrap items-center justify-between gap-3 rounded-2xl p-6 sm:flex-row">
                <div>
                  <CardTitle className="text-destructive text-sm">
                    Could not load projects
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Check your connection or session and try again.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => projectsQuery.refetch()}
                >
                  <RefreshIcon />
                  Retry
                </Button>
              </Card>
            ) : (projectsQuery.data ?? []).length === 0 ? (
              <Card className="rounded-2xl p-6">
                <CardTitle>No projects yet</CardTitle>
                <CardDescription className="mt-1">
                  Create a project or import one from your GitHub repositories below to start
                  tracking tasks and commits.
                </CardDescription>
              </Card>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {(projectsQuery.data ?? []).map((project) => {
                  const isProjectSyncing = syncingIds.has(project.id)
                  return (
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
                              <Badge
                                key={repo.id}
                                variant="outline"
                                className="font-mono text-[10px]"
                              >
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
                            <span className="font-mono font-medium">
                              {project.progress_percent}%
                            </span>
                          </div>
                          <Progress value={project.progress_percent} />
                        </div>
                      </CardContent>

                      <CardFooter className="justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="lg"
                            nativeButton={false}
                            render={<Link href={`/projects/${project.id}`} />}
                            className="rounded-full"
                          >
                            Open
                            <ArrowRightIcon />
                          </Button>
                          <Button
                            size="lg"
                            variant="outline"
                            className="rounded-full"
                            disabled={isProjectSyncing}
                            onClick={() => handleSync(project.id)}
                          >
                            <RefreshIcon />
                            {isProjectSyncing ? "Syncing..." : "Sync Commits"}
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
                            <TrashIcon />
                            Delete
                          </Button>
                        )}
                      </CardFooter>
                    </Card>
                  )
                })}
              </div>
            )}

            {/* Loaded GitHub Repositories */}
            <Card className="rounded-2xl py-4">
              <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CardTitle>Your GitHub Repositories</CardTitle>
                    {availableReposQuery.data && (
                      <Badge variant="secondary" className="font-mono">
                        {availableReposQuery.data.length} loaded
                      </Badge>
                    )}
                  </div>
                  <CardDescription>
                    Repositories fetched from your connected GitHub account. Import one directly as
                    a tracked project.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    placeholder="Filter repositories..."
                    value={repoSearch}
                    onChange={(e) => setRepoSearch(e.target.value)}
                    className="h-8 w-56 rounded-xl"
                  />
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    className="rounded-full"
                    disabled={availableReposQuery.isFetching}
                    onClick={() => availableReposQuery.refetch()}
                  >
                    <RefreshIcon />
                    {availableReposQuery.isFetching ? "Refreshing..." : "Refresh"}
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-3">
                {availableReposQuery.isLoading ? (
                  <p className="text-muted-foreground text-xs">
                    Fetching your GitHub repositories...
                  </p>
                ) : availableReposQuery.isError ? (
                  <div className="border-destructive/30 bg-destructive/5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
                    <p className="text-destructive text-xs">
                      Could not load GitHub repositories — your GitHub token may have expired or
                      need re-authorization.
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
                ) : filteredRepos.length === 0 ? (
                  <p className="text-muted-foreground text-xs">
                    {(availableReposQuery.data ?? []).length === 0
                      ? "No GitHub repositories were returned for this account."
                      : "No repositories match your filter."}
                  </p>
                ) : (
                  <>
                    <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                      {filteredRepos.map((repo) => {
                        const isLinked = linkedRepoIds.has(repo.github_repo_id)
                        return (
                          <div
                            key={repo.github_repo_id}
                            className="border-border bg-background flex items-center justify-between gap-2 rounded-xl border p-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate font-mono text-xs font-semibold">
                                  {repo.full_name}
                                </p>
                                {repo.html_url && (
                                  <a
                                    href={repo.html_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label={`Open ${repo.full_name} on GitHub`}
                                    className="text-muted-foreground hover:text-foreground shrink-0"
                                  >
                                    <ArrowUpRightIcon className="size-3.5" />
                                  </a>
                                )}
                              </div>
                              <div className="text-muted-foreground flex items-center gap-2 text-[11px]">
                                <span className="inline-flex items-center gap-1 font-mono">
                                  <GitBranchIcon className="size-3.5" />
                                  {repo.default_branch}
                                </span>
                                <Badge variant="outline" className="text-[10px]">
                                  {repo.private ? "Private" : "Public"}
                                </Badge>
                              </div>
                            </div>

                            {isLinked ? (
                              <Badge
                                variant="outline"
                                className="shrink-0 border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                              >
                                Linked
                              </Badge>
                            ) : (
                              <Button
                                type="button"
                                size="lg"
                                variant="outline"
                                className="shrink-0 rounded-full"
                                onClick={() => openCreateWithRepo(repo)}
                              >
                                <PlusIcon />
                                Import
                              </Button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    {filteredRepos.length > 0 && filteredRepos.every((repo) => !repo.private) && (
                      <p className="text-muted-foreground text-[11px]">
                        Showing public repositories. Private repositories appear once your GitHub App
                        installation grants access to them (or via OAuth{" "}
                        <code className="font-mono">repo</code> scope).
                      </p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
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
