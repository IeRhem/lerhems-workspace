"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { apiClient } from "@/lib/api"

const navItems = [
  { href: "/", label: "Workspace", short: "WS" },
  { href: "/projects", label: "Projects", short: "PR" },
  { href: "/goals", label: "Goals", short: "GL" },
]

export function WorkspaceShell({
  children,
  onNewTask,
}: {
  children: React.ReactNode
  onNewTask?: () => void
}) {
  const pathname = usePathname()
  const queryClient = useQueryClient()

  const healthQuery = useQuery({
    queryKey: ["api-health"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/health")
      if (error) throw error
      return data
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

  async function handleLogout() {
    await apiClient.POST("/api/v1/auth/logout")
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  const todayLabel = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
  }).format(new Date())

  const isApiOnline = healthQuery.data?.status === "ok"
  const auth = authQuery.data

  return (
    <div className="bg-background text-foreground flex min-h-svh flex-col">
      {/* Top schedule & status bar inspired by Workspace command center */}
      <header className="border-border/80 bg-background/90 sticky top-0 z-30 border-b backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-sm font-semibold tracking-tight"
            >
              <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-xl font-bold">
                W
              </span>
              <span className="font-heading hidden tracking-wide uppercase sm:inline">
                Workspace
              </span>
            </Link>

            <span
              className={cn(
                "hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium md:inline-flex",
                isApiOnline
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : "border-border bg-muted/60 text-muted-foreground"
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  isApiOnline ? "bg-emerald-400" : "bg-muted-foreground"
                )}
              />
              {isApiOnline ? "FastAPI Connected" : "Preview Mode"}
            </span>
          </div>

          {/* Center pill schedule bar */}
          <div className="border-border bg-card hidden max-w-xl flex-1 items-center justify-between gap-3 rounded-full border px-3 py-1.5 lg:flex">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-foreground font-medium">Your Schedule</span>
              <span className="border-border bg-muted/60 text-muted-foreground rounded-full border px-2 py-0.5 text-[11px]">
                {todayLabel}
              </span>
            </div>
            <div className="bg-primary/15 border-primary/30 flex flex-1 items-center justify-between rounded-full border px-3 py-1 text-[11px]">
              <span className="text-primary font-medium">Deep Work · Commit Sync</span>
              <span className="text-muted-foreground font-mono">09:00 – 11:30</span>
            </div>
            <span className="text-muted-foreground text-[11px]">Focus Ready</span>
          </div>

          <div className="flex items-center gap-2">
            {onNewTask ? (
              <Button size="sm" onClick={onNewTask}>
                + New Task
              </Button>
            ) : (
              <Link href="/projects">
                <Button size="sm" variant="outline">
                  Projects
                </Button>
              </Link>
            )}

            {auth?.authenticated && auth.user ? (
              <div className="flex items-center gap-2">
                <span className="border-border bg-card hidden rounded-full border px-2.5 py-1 text-xs font-medium sm:inline">
                  @{auth.user.username}
                </span>
                <Button size="sm" variant="ghost" onClick={handleLogout}>
                  Sign out
                </Button>
              </div>
            ) : (
              <a href="/api/v1/auth/github/login">
                <Button size="sm" variant="outline">
                  Login with GitHub
                </Button>
              </a>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1400px] flex-1 gap-4 px-4 py-5 md:gap-6 md:px-6">
        {/* Left compact icon rail */}
        <aside className="hidden w-14 shrink-0 flex-col items-center gap-2 pt-1 sm:flex">
          {navItems.map((item) => {
            const active = pathname === item.href
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={cn(
                  "flex size-11 flex-col items-center justify-center rounded-2xl border text-[11px] font-semibold transition-colors",
                  active
                    ? "border-primary/40 bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}
              >
                {item.short}
              </Link>
            )
          })}
          <div className="text-muted-foreground mt-auto pt-4 text-center font-mono text-[10px]">
            <kbd className="border-border rounded border px-1 py-0.5">d</kbd>
          </div>
        </aside>

        {/* Mobile bottom/top nav */}
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <nav className="flex items-center gap-2 sm:hidden">
            {navItems.map((item) => {
              const active = pathname === item.href
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground"
                  )}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </div>
  )
}
