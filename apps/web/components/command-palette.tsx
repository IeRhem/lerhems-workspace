"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@workspace/ui/components/button"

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
  const inputRef = React.useRef<HTMLInputElement>(null)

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
      } else if (event.key === "Escape" && open) {
        onOpenChange(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onOpenChange])

  React.useEffect(() => {
    if (open) {
      setQuery("")
      window.setTimeout(() => inputRef.current?.focus(), 20)
    }
  }, [open])

  if (!open) return null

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
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-24 backdrop-blur-xs"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="border-border bg-card w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-border flex items-center gap-2 border-b px-4 py-3">
          <span className="text-muted-foreground font-mono text-xs">⌘K</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a page or project..."
            className="bg-transparent w-full text-sm outline-none"
          />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="text-muted-foreground hover:text-foreground font-mono text-xs"
          >
            ESC
          </button>
        </div>

        <div className="max-h-72 space-y-3 overflow-y-auto p-3">
          <div className="space-y-1">
            <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
              Navigation
            </p>
            {matchingRoutes.map((route) => (
              <button
                key={route.href}
                type="button"
                onClick={() => navigate(route.href)}
                className="hover:bg-muted flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors"
              >
                <span className="font-medium">{route.label}</span>
                <span className="text-muted-foreground font-mono text-[11px]">{route.hint}</span>
              </button>
            ))}
          </div>

          {matchingProjects.length > 0 && (
            <div className="space-y-1">
              <p className="text-muted-foreground px-2 text-[11px] font-medium uppercase">
                Projects
              </p>
              {matchingProjects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => navigate(`/projects/${project.id}`)}
                  className="hover:bg-muted flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors"
                >
                  <span className="font-medium">{project.name}</span>
                  <span className="bg-muted rounded px-2 py-0.5 font-mono text-[11px]">
                    {project.key_prefix}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {isAuthenticated && (
          <form
            onSubmit={handleQuickCapture}
            className="border-border bg-background/60 flex items-center gap-2 border-t p-3"
          >
            <input
              type="text"
              value={quickGoalTitle}
              onChange={(e) => setQuickGoalTitle(e.target.value)}
              placeholder="Quick-capture a daily goal for today..."
              className="border-border bg-background flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
            />
            <Button type="submit" size="sm" disabled={saving || !quickGoalTitle.trim()}>
              {saving ? "Saving..." : "Add Daily"}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
