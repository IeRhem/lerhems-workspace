"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"
import { toast } from "sonner"

import { CommandPalette } from "@/components/command-palette"
import { FocusScheduleBar } from "@/components/focus-schedule-bar"
import {
  BellIcon,
  FolderIcon,
  GridIcon,
  SettingsIcon,
  TargetGraphIcon,
} from "@/components/icons"
import { WorkspaceLogo } from "@/components/workspace-logo"
import { apiClient } from "@/lib/api"
import { toLocalIsoDate } from "@/lib/dates"

const navItems = [
  { href: "/", label: "Workspace", Icon: GridIcon },
  { href: "/projects", label: "Projects", Icon: FolderIcon },
  { href: "/goals", label: "Goals", Icon: TargetGraphIcon },
  { href: "/settings", label: "Settings", Icon: SettingsIcon },
]

export function WorkspaceShell({
  children,
}: {
  children: React.ReactNode
  onNewTask?: () => void
}) {
  const pathname = usePathname()
  const queryClient = useQueryClient()
  const [paletteOpen, setPaletteOpen] = React.useState(false)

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

  const isAuthenticated = Boolean(authQuery.data?.authenticated)
  const localToday = toLocalIsoDate()

  const dashboardQuery = useQuery({
    queryKey: ["dashboard", localToday],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/dashboard", {
        params: { query: { local_date: localToday } },
      })
      if (error) throw error
      return data
    },
  })

  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    enabled: isAuthenticated,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/notifications", {})
      if (error) throw error
      return data ?? []
    },
  })

  const seenNotificationIds = React.useRef<Set<string> | null>(null)

  React.useEffect(() => {
    if (!isAuthenticated) {
      seenNotificationIds.current = null
      return
    }
    if (!notificationsQuery.data) return
    const nextIds = new Set(notificationsQuery.data.map((notification) => notification.id))
    if (seenNotificationIds.current === null) {
      seenNotificationIds.current = nextIds
      return
    }

    for (const notification of notificationsQuery.data) {
      if (
        !notification.read_at &&
        !seenNotificationIds.current.has(notification.id)
      ) {
        if (notification.link) {
          toast(notification.title, {
            description: notification.message,
            action: {
              label: "View",
              onClick: () => {
                window.location.assign(notification.link as string)
              },
            },
          })
        } else {
          toast(notification.title, { description: notification.message })
        }
      }
    }
    seenNotificationIds.current = nextIds
  }, [isAuthenticated, notificationsQuery.data])

  async function handleLogout() {
    const { error, response } = await apiClient.POST("/api/v1/auth/logout")
    if (error || !response.ok) {
      toast.error("Could not sign out. Please retry.")
      return
    }
    seenNotificationIds.current = null
    await queryClient.cancelQueries({ queryKey: ["notifications"] })
    queryClient.removeQueries({ queryKey: ["notifications"] })
    await queryClient.cancelQueries({ queryKey: ["dashboard"] })
    queryClient.removeQueries({ queryKey: ["dashboard"] })
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
  }

  const isApiOnline = healthQuery.data?.status === "ok"
  const auth = authQuery.data
  const pendingCount = isAuthenticated
    ? (dashboardQuery.data?.kpis.pending_verifications ?? 0)
    : 0
  const notifications = isAuthenticated ? (notificationsQuery.data ?? []) : []
  const unreadCount = notifications.filter((notification) => !notification.read_at).length

  async function markNotificationsRead() {
    const { error } = await apiClient.POST("/api/v1/notifications/read-all", {})
    if (error) {
      toast.error("Could not mark notifications as read.")
      return
    }
    await queryClient.invalidateQueries({ queryKey: ["notifications"] })
    toast.success("Notifications marked as read.")
  }

  return (
    <div className="bg-background text-foreground flex min-h-svh flex-col">
      {/* Top schedule & status bar inspired by Image 1 */}
      <header className="bg-background/90 sticky top-0 z-30 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3.5 md:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-sm font-semibold tracking-tight transition-transform hover:scale-[1.02]"
              title="Workspace Home"
              aria-label="Workspace Home"
            >
              <WorkspaceLogo size="md" />
            </Link>

            <Badge
              variant="outline"
              className={cn(
                "hidden h-6 gap-1.5 px-2.5 text-[11px] xl:inline-flex",
                isApiOnline
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : "text-muted-foreground"
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  isApiOnline ? "bg-emerald-400" : "bg-muted-foreground"
                )}
              />
              {isApiOnline ? "Live API" : "Preview"}
            </Badge>
          </div>

          <FocusScheduleBar
            isAuthenticated={isAuthenticated}
            onOpenPalette={() => setPaletteOpen(true)}
          />

          <div className="flex items-center gap-2">
            <Button
              size="icon-lg"
              variant="outline"
              onClick={() => setPaletteOpen(true)}
              title="Command Palette (⌘K)"
              className="rounded-full font-mono text-[11px] font-semibold lg:hidden"
            >
              ⌘K
            </Button>

            {isAuthenticated && (
              <Popover>
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`${unreadCount + pendingCount} notification(s)`}
                      className="border-border bg-card hover:bg-muted relative flex size-9 items-center justify-center rounded-full border transition-colors"
                    />
                  }
                >
                  <BellIcon className="size-4" />
                  {(unreadCount + pendingCount) > 0 && (
                    <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-[#ff9c38]" />
                  )}
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80">
                  <PopoverHeader className="flex-row items-center justify-between">
                    <PopoverTitle>Notifications</PopoverTitle>
                    {notifications.length > 0 && (
                      <Button size="lg" variant="ghost" onClick={markNotificationsRead}>
                        Mark read
                      </Button>
                    )}
                  </PopoverHeader>
                  {pendingCount > 0 && (
                    <Link
                      href="/"
                      className="border-border bg-muted/40 hover:bg-muted rounded-lg border px-3 py-2"
                    >
                      <p className="font-medium">{pendingCount} commit verification(s)</p>
                      <p className="text-muted-foreground mt-0.5">
                        Match suggestions need your review.
                      </p>
                    </Link>
                  )}
                  {notifications.slice(0, 8).map((notification) => (
                    <div
                      key={notification.id}
                      className={cn(
                        "rounded-lg px-3 py-2",
                        notification.read_at ? "text-muted-foreground" : "bg-muted/40"
                      )}
                    >
                      {notification.link ? (
                        <Link href={notification.link} className="font-medium hover:underline">
                          {notification.title}
                        </Link>
                      ) : (
                        <p className="font-medium">{notification.title}</p>
                      )}
                      <p className="text-muted-foreground mt-0.5">{notification.message}</p>
                    </div>
                  ))}
                  {pendingCount === 0 && notifications.length === 0 && (
                    <p className="text-muted-foreground px-3 py-4 text-center">
                      You&apos;re all caught up.
                    </p>
                  )}
                </PopoverContent>
              </Popover>
            )}

            {auth?.authenticated && auth.user ? (
              <div className="flex items-center gap-2">
                <div className="border-border bg-card hidden items-center gap-2 rounded-full border py-1 pr-3 pl-1 sm:flex">
                  <Avatar size="sm">
                    {auth.user.avatar_url && (
                      <AvatarImage src={auth.user.avatar_url} alt={auth.user.username} />
                    )}
                    <AvatarFallback>
                      {auth.user.username.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-xs font-medium">@{auth.user.username}</span>
                </div>
                <Button
                  size="lg"
                  variant="ghost"
                  className="rounded-full"
                  onClick={handleLogout}
                >
                  Sign out
                </Button>
              </div>
            ) : (
              <a href="/api/v1/auth/github/login">
                <Button size="lg" variant="outline" className="rounded-full px-3.5">
                  Login with GitHub
                </Button>
              </a>
            )}
          </div>
        </div>
      </header>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        isAuthenticated={isAuthenticated}
      />

      <div className="mx-auto flex w-full max-w-[1440px] flex-1 gap-4 px-4 py-4 md:gap-6 md:px-6">
        {/* Left compact circular icon rail matching Image 1 */}
        <aside className="hidden w-12 shrink-0 flex-col items-center gap-2.5 pt-2 sm:flex">
          {navItems.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
            const Icon = item.Icon
            return (
              <Tooltip key={item.href}>
                <TooltipTrigger
                  render={
                    <Link
                      href={item.href}
                      aria-label={item.label}
                      className={cn(
                        "flex size-11 items-center justify-center rounded-full border transition-all",
                        active
                          ? "border-[#ff9c38]/60 bg-[#ff9c38]/15 text-[#ff9c38] shadow-xs"
                          : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted"
                      )}
                    />
                  }
                >
                  <Icon className="size-4" />
                </TooltipTrigger>
                <TooltipContent side="right">{item.label}</TooltipContent>
              </Tooltip>
            )
          })}
          <div className="text-muted-foreground mt-auto pt-4 text-center font-mono text-[10px]">
            <kbd className="border-border rounded border px-1.5 py-0.5">d</kbd>
          </div>
        </aside>

        {/* Mobile nav */}
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <nav className="flex flex-wrap items-center gap-2 sm:hidden">
            {navItems.map((item) => {
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium",
                    active
                      ? "border-[#ff9c38] bg-[#ff9c38] font-semibold text-neutral-950"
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
