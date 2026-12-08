"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Separator } from "@workspace/ui/components/separator"

import { apiClient } from "@/lib/api"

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
  const [quickGoalTitle, setQuickGoalTitle] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    enabled: isAuthenticated && open,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/projects")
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
    }
  }, [open])

  const normalized = query.trim().toLowerCase()
  const matchingRoutes = ROUTES.filter(
    (r) =>
      r.label.toLowerCase().includes(normalized) || r.hint.toLowerCase().includes(normalized)
  )
  const matchingProjects = (projectsQuery.data ?? []).filter(
    (p) =>
      p.name.toLowerCase().includes(normalized) ||
      p.key_prefix.toLowerCase().includes(normalized)
  )

  function navigate(href: string) {
    onOpenChange(false)
    router.push(href)
  }

  async function handleQuickCapture(event: React.FormEvent) {
    event.preventDefault()
    if (!quickGoalTitle.trim() || !isAuthenticated) return
    setSaving(true)
    try {
      const today = new Date().toISOString().slice(0, 10)
      await apiClient.POST("/api/v1/goals", {
        body: {
          horizon: "daily",
          period_start: today,
          period_end: today,
          title: quickGoalTitle.trim(),
          metric_type: "boolean",
          current_value: 0,
          status: "todo",
          priority: "medium",
          is_public: false,
          sort_order: 0,
        },
      })
      setQuickGoalTitle("")
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["goals-tree"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ])
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3 p-4 sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between text-xs">
            <span>Command Palette</span>
            <Badge variant="outline" className="font-mono">
              ⌘K
            </Badge>
          </DialogTitle>
          <DialogDescription className="sr-only">
            Navigate between pages and projects or quick-capture a daily goal.
          </DialogDescription>
        </DialogHeader>

        <Input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Jump to a page or project..."
          className="h-9 rounded-xl"
        />

        <div className="max-h-64 space-y-3 overflow-y-auto">
          <div className="space-y-1">
            <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
              Navigation
            </p>
            {matchingRoutes.map((route) => (
              <Button
                key={route.href}
                type="button"
                variant="ghost"
                onClick={() => navigate(route.href)}
                className="h-8 w-full justify-between rounded-xl px-3"
              >
                <span className="font-medium">{route.label}</span>
                <span className="text-muted-foreground font-mono text-[11px]">{route.hint}</span>
              </Button>
            ))}
          </div>

          {matchingProjects.length > 0 && (
            <div className="space-y-1">
              <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                Projects
              </p>
              {matchingProjects.map((project) => (
                <Button
                  key={project.id}
                  type="button"
                  variant="ghost"
                  onClick={() => navigate(`/projects/${project.id}`)}
                  className="h-8 w-full justify-between rounded-xl px-3"
                >
                  <span className="font-medium">{project.name}</span>
                  <Badge variant="secondary" className="font-mono">
                    {project.key_prefix}
                  </Badge>
                </Button>
              ))}
            </div>
          )}
        </div>

        {isAuthenticated && (
          <>
            <Separator />
            <form onSubmit={handleQuickCapture} className="flex items-center gap-2">
              <Input
                value={quickGoalTitle}
                onChange={(e) => setQuickGoalTitle(e.target.value)}
                placeholder="Quick-capture a daily goal for today..."
                className="h-8 flex-1 rounded-xl"
              />
              <Button type="submit" size="sm" disabled={saving || !quickGoalTitle.trim()}>
                {saving ? "Saving..." : "Add Daily"}
              </Button>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
