"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Controller, useForm } from "react-hook-form"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Field, FieldError } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Separator } from "@workspace/ui/components/separator"

import { PlusIcon, SearchIcon } from "@/components/icons"
import { apiClient } from "@/lib/api"
import { toLocalIsoDate } from "@/lib/dates"
import { commandQuickCaptureSchema, type CommandQuickCaptureValues } from "@/lib/schemas"

const ROUTES = [
  { href: "/", label: "Workspace Command Center", hint: "Dashboard" },
  { href: "/projects", label: "Projects & GitHub Repos", hint: "Projects" },
  { href: "/goals", label: "Yearly → Daily Goals", hint: "Goals" },
  { href: "/settings", label: "Settings & Webhooks", hint: "Preferences" },
]

export function CommandPalette({
  open,
  onOpenChange,
  isAuthenticated,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  isAuthenticated: boolean
}) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [query, setQuery] = React.useState("")
  const [debouncedQuery, setDebouncedQuery] = React.useState("")
  const quickForm = useForm<CommandQuickCaptureValues>({
    resolver: zodResolver(commandQuickCaptureSchema),
    defaultValues: { title: "" },
  })

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [query])

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    enabled: isAuthenticated && open,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects")
      if (error) throw error
      return data
    },
  })

  const searchQuery = useQuery({
    queryKey: ["workspace-search", debouncedQuery],
    enabled: isAuthenticated && open && debouncedQuery.length >= 2,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/search", {
        params: { query: { q: debouncedQuery, limit: 20 } },
      })
      if (error) throw error
      return data
    },
  })

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onOpenChange])

  React.useEffect(() => {
    if (open) {
      setQuery("")
      setDebouncedQuery("")
      quickForm.reset({ title: "" })
    }
  }, [open, quickForm])

  const normalized = query.trim().toLowerCase()
  const matchingRoutes = ROUTES.filter(
    (r) =>
      r.label.toLowerCase().includes(normalized) || r.hint.toLowerCase().includes(normalized)
  )
  const localProjects = (projectsQuery.data ?? []).filter(
    (p) =>
      p.name.toLowerCase().includes(normalized) ||
      p.key_prefix.toLowerCase().includes(normalized)
  )

  const showLiveSearch = isAuthenticated && debouncedQuery.length >= 2
  const searchResults = searchQuery.data

  function navigate(href: string) {
    onOpenChange(false)
    router.push(href)
  }

  async function handleQuickCapture(values: CommandQuickCaptureValues) {
    if (!isAuthenticated) return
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
        priority: "medium",
        is_public: false,
        sort_order: 0,
      },
    })
    if (error) {
      quickForm.setError("title", { message: "Could not save daily goal." })
      return
    }
    quickForm.reset({ title: "" })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["goals-tree"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ])
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3 p-4 sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5">
              <SearchIcon className="size-3.5" />
              Command Palette &amp; Search
            </span>
            <Badge variant="outline" className="font-mono">
              ⌘K
            </Badge>
          </DialogTitle>
          <DialogDescription className="sr-only">
            Search projects, tasks, goals, and commits or quick-capture a daily goal.
          </DialogDescription>
        </DialogHeader>

        <Input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search projects, tasks, goals, commits, or pages..."
          className="h-9 rounded-xl"
        />

        <div className="max-h-72 space-y-3 overflow-y-auto">
          {matchingRoutes.length > 0 && (
            <div className="space-y-1">
              <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                Navigation
              </p>
              {matchingRoutes.map((route) => (
                <Button
                  key={route.href}
                  type="button"
                  size="lg"
                  variant="ghost"
                  onClick={() => navigate(route.href)}
                  className="w-full justify-between rounded-xl px-3"
                >
                  <span className="font-medium">{route.label}</span>
                  <span className="text-muted-foreground font-mono text-[11px]">{route.hint}</span>
                </Button>
              ))}
            </div>
          )}

          {!showLiveSearch && localProjects.length > 0 && (
            <div className="space-y-1">
              <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                Projects
              </p>
              {localProjects.map((project) => (
                <Button
                  key={project.id}
                  type="button"
                  size="lg"
                  variant="ghost"
                  onClick={() => navigate(`/projects/${project.id}`)}
                  className="w-full justify-between rounded-xl px-3"
                >
                  <span className="font-medium">{project.name}</span>
                  <Badge variant="secondary" className="font-mono">
                    {project.key_prefix}
                  </Badge>
                </Button>
              ))}
            </div>
          )}

          {showLiveSearch && (
            <>
              {searchQuery.isLoading && (
                <p className="text-muted-foreground px-2 text-xs">Searching workspace...</p>
              )}

              {searchResults && searchResults.projects.length > 0 && (
                <div className="space-y-1">
                  <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                    Projects
                  </p>
                  {searchResults.projects.map((project) => (
                    <Button
                      key={project.id}
                      type="button"
                      size="lg"
                      variant="ghost"
                      onClick={() => navigate(`/projects/${project.id}`)}
                      className="w-full justify-between rounded-xl px-3"
                    >
                      <span className="truncate font-medium">{project.name}</span>
                      <Badge variant="secondary" className="font-mono">
                        {project.key_prefix}
                      </Badge>
                    </Button>
                  ))}
                </div>
              )}

              {searchResults && searchResults.tasks.length > 0 && (
                <div className="space-y-1">
                  <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                    Tasks
                  </p>
                  {searchResults.tasks.map((task) => (
                    <Button
                      key={task.id}
                      type="button"
                      size="lg"
                      variant="ghost"
                      onClick={() => navigate(`/projects/${task.project_id}`)}
                      className="w-full justify-between gap-2 rounded-xl px-3"
                    >
                      <span className="truncate font-medium">{task.title}</span>
                      <Badge variant="outline" className="shrink-0 font-mono">
                        {task.task_key}
                      </Badge>
                    </Button>
                  ))}
                </div>
              )}

              {searchResults && searchResults.goals.length > 0 && (
                <div className="space-y-1">
                  <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                    Goals
                  </p>
                  {searchResults.goals.map((goal) => (
                    <Button
                      key={goal.id}
                      type="button"
                      size="lg"
                      variant="ghost"
                      onClick={() => navigate("/goals")}
                      className="w-full justify-between gap-2 rounded-xl px-3"
                    >
                      <span className="truncate font-medium">{goal.title}</span>
                      <Badge variant="outline" className="shrink-0 font-mono uppercase">
                        {goal.horizon}
                      </Badge>
                    </Button>
                  ))}
                </div>
              )}

              {searchResults && searchResults.commits.length > 0 && (
                <div className="space-y-1">
                  <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                    Commits
                  </p>
                  {searchResults.commits.map((commit) => (
                    <Button
                      key={commit.id}
                      type="button"
                      size="lg"
                      variant="ghost"
                      onClick={() => navigate(`/projects/${commit.project_id}`)}
                      className="w-full justify-between gap-2 rounded-xl px-3"
                    >
                      <span className="truncate font-medium">{commit.message.split("\n")[0]}</span>
                      <Badge variant="outline" className="shrink-0 font-mono">
                        {commit.sha.slice(0, 7)}
                      </Badge>
                    </Button>
                  ))}
                </div>
              )}

              {searchResults &&
                searchResults.projects.length === 0 &&
                searchResults.tasks.length === 0 &&
                searchResults.goals.length === 0 &&
                searchResults.commits.length === 0 && (
                  <p className="text-muted-foreground px-2 text-xs">
                    No matching projects, tasks, goals, or commits found.
                  </p>
                )}
            </>
          )}
        </div>

        {isAuthenticated && (
          <>
            <Separator />
            <form
              onSubmit={quickForm.handleSubmit(handleQuickCapture)}
              noValidate
              className="space-y-1.5"
            >
              <Controller
                control={quickForm.control}
                name="title"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <div className="flex items-center gap-2">
                      <Input
                        {...field}
                        aria-invalid={fieldState.invalid}
                        placeholder="Quick-capture a daily goal for today..."
                        className="h-8 flex-1 rounded-xl"
                      />
                      <Button
                        type="submit"
                        size="lg"
                        disabled={quickForm.formState.isSubmitting}
                      >
                        <PlusIcon />
                        {quickForm.formState.isSubmitting ? "Saving..." : "Add Daily"}
                      </Button>
                    </div>
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
