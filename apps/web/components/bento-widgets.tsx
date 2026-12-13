"use client"

import * as React from "react"
import Link from "next/link"
import type { components } from "@workspace/api-client"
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
import { Progress } from "@workspace/ui/components/progress"
import { cn } from "@workspace/ui/lib/utils"

import { ArrowUpRightIcon, BellIcon, PlusIcon } from "@/components/icons"
import { NotchedCard } from "@/components/notched-card"

type ProjectRead = components["schemas"]["ProjectRead"]

export function FeaturedLimeProjectCard({
  project,
  href,
}: {
  project: ProjectRead
  href: string
}) {
  const repoLabel =
    project.repos.length > 0
      ? project.repos.map((r) => r.full_name).join(", ")
      : "GitHub Ready"

  return (
    <NotchedCard
      variant="lime"
      className="min-h-[210px] justify-between"
      notchActions={
        <>
          <Link
            href={href}
            aria-label={`Inspect ${project.name}`}
            className="bg-card text-card-foreground border-border flex size-10 items-center justify-center rounded-full border transition-transform hover:scale-105"
          >
            <BellIcon className="size-4" />
          </Link>
          <Link
            href={href}
            aria-label={`Open ${project.name}`}
            className="bg-card text-card-foreground border-border flex size-10 items-center justify-center rounded-full border transition-transform hover:scale-105"
          >
            <ArrowUpRightIcon className="size-4" />
          </Link>
        </>
      }
    >
      <div className="flex items-center gap-2.5 pr-24">
        <span className="flex size-9 items-center justify-center rounded-full bg-neutral-950 font-mono text-xs font-bold text-[#e2ff54]">
          {project.key_prefix}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-neutral-950">{repoLabel}</p>
          <p className="text-[11px] text-neutral-800/80 capitalize">{project.status} project</p>
        </div>
      </div>

      <div className="my-3 space-y-1">
        <Link href={href} className="card-link block">
          <h3 className="font-heading text-xl leading-tight font-bold tracking-tight text-neutral-950">
            {project.name}
          </h3>
        </Link>
        {project.description && (
          <p className="line-clamp-1 text-xs text-neutral-800/85">{project.description}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Progress
          value={Math.min(100, Math.max(0, project.progress_percent))}
          className="[&_[data-slot=progress-indicator]]:bg-neutral-950 [&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-track]]:rounded-full [&_[data-slot=progress-track]]:bg-neutral-950/15"
        />
        <div className="flex items-center justify-between text-xs font-medium text-neutral-900">
          <span>
            Project progress ({project.completed_tasks}/{project.total_tasks})
          </span>
          <span className="font-mono font-bold">{project.progress_percent}%</span>
        </div>
      </div>
    </NotchedCard>
  )
}

export function WeekCalendarWidget({ todayTaskCount }: { todayTaskCount: number }) {
  const now = new Date()
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long" }).format(now)
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  const todayDayNum = now.getDate()

  const weekDays = React.useMemo(() => {
    const start = new Date(now)
    const offset = now.getDay() === 0 ? -6 : 1 - now.getDay()
    start.setDate(now.getDate() + offset)
    return Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(start)
      d.setDate(start.getDate() + idx)
      return {
        num: d.getDate(),
        label: dayNames[d.getDay()] ?? "",
        isToday:
          d.getDate() === todayDayNum &&
          d.getMonth() === now.getMonth() &&
          d.getFullYear() === now.getFullYear(),
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDayNum])

  return (
    <Card className="min-h-[210px] justify-between rounded-[26px] py-5 [--card-spacing:--spacing(5)]">
      <CardHeader>
        <CardTitle className="text-lg font-bold">Focus Week</CardTitle>
        <CardDescription>{todayTaskCount} active items · Today</CardDescription>
        <CardAction>
          <Badge variant="outline" className="h-6 px-3 text-xs">
            {monthName}
          </Badge>
        </CardAction>
      </CardHeader>

      <CardContent>
        <div className="grid grid-cols-7 gap-1">
          {weekDays.map((day) => (
            <div
              key={`${day.label}-${day.num}`}
              className={cn(
                "flex flex-col items-center justify-center rounded-2xl py-2.5 text-center transition-colors",
                day.isToday
                  ? "bg-[#e2ff54] text-neutral-950 shadow-sm"
                  : "bg-background/60 text-muted-foreground"
              )}
            >
              <span className="font-mono text-sm font-bold">{day.num}</span>
              <span className="text-[10px] font-medium">{day.label}</span>
            </div>
          ))}
        </div>
      </CardContent>

      <CardFooter className="gap-2">
        <div className="bg-border h-px flex-1" />
        <div className="flex items-center gap-2">
          {weekDays.map((day) => (
            <span
              key={`dot-${day.num}`}
              className={cn(
                "rounded-full",
                day.isToday ? "size-2.5 bg-[#e2ff54]" : "bg-muted-foreground/40 size-1.5"
              )}
            />
          ))}
        </div>
        <div className="bg-border h-px flex-1" />
      </CardFooter>
    </Card>
  )
}

export function RoadmapGanttWidget({
  projects,
  isAuthenticated,
}: {
  projects: ProjectRead[]
  isAuthenticated: boolean
}) {
  const rows = projects.slice(0, 3)

  return (
    <Card className="h-full justify-between rounded-[26px] py-5 [--card-spacing:--spacing(5)]">
      <CardHeader>
        <CardTitle className="text-lg font-bold">Project Roadmap</CardTitle>
        <CardDescription>Live completion velocity across repos</CardDescription>
        <CardAction>
          <Button
            size="lg"
            nativeButton={false}
            render={<Link href="/projects" />}
            className="bg-foreground text-background hover:bg-foreground/90 rounded-full"
          >
            <PlusIcon />
            Add task
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent>
        <div className="relative space-y-2.5 py-1">
          <div className="bg-foreground/40 pointer-events-none absolute top-0 bottom-0 left-[68%] z-10 w-px">
            <span className="bg-foreground absolute -top-1 -left-1 size-2 rounded-full" />
          </div>

          {rows.length === 0 ? (
            <p className="text-muted-foreground py-4 text-xs">
              Create a project to populate your roadmap timeline.
            </p>
          ) : (
            rows.map((proj, idx) => {
              const fillPct = Math.min(100, Math.max(0, proj.progress_percent))
              const isLime = idx === 0
              const isOrange = idx === 1
              return (
                <Link
                  key={proj.id}
                  href={isAuthenticated ? `/projects/${proj.id}` : "/projects"}
                  className="bg-roadmap-stripes border-border/60 relative flex h-9 items-center overflow-hidden rounded-full border px-1"
                >
                  <div className="relative flex h-7 w-full items-center overflow-hidden rounded-full">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all",
                        isLime
                          ? "bg-[#e2ff54]"
                          : isOrange
                            ? "bg-[#ff9c38]"
                            : "bg-foreground/20"
                      )}
                      style={{ width: `${fillPct}%` }}
                    />
                    <div
                      className={cn(
                        "pointer-events-none absolute inset-0 flex min-w-24 items-center justify-between px-3 text-xs font-semibold",
                        fillPct >= 50 && (isLime || isOrange)
                          ? "text-neutral-950"
                          : "text-foreground drop-shadow-xs"
                      )}
                    >
                      <span className="truncate">{proj.name}</span>
                      <span className="ml-2 font-mono text-[11px]">{proj.progress_percent}%</span>
                    </div>
                  </div>
                </Link>
              )
            })
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export function VelocitySparklineWidget({
  commitsMatched,
  tasksDone,
}: {
  commitsMatched: number
  tasksDone: number
}) {
  return (
    <Card className="h-full justify-between rounded-[26px] bg-[#121212] py-5 text-white ring-white/10 [--card-spacing:--spacing(5)]">
      <CardHeader>
        <CardDescription className="text-neutral-400">Velocity</CardDescription>
        <CardTitle className="text-lg font-bold text-white">Proof of Work</CardTitle>
        <CardAction>
          <Badge className="bg-[#e2ff54] font-mono text-[11px] font-bold text-neutral-950">
            +{commitsMatched} git
          </Badge>
        </CardAction>
      </CardHeader>

      <CardContent>
        <svg viewBox="0 0 220 74" className="h-20 w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="limeGlow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e2ff54" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#e2ff54" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M 4 56 C 34 52, 46 28, 76 38 C 106 48, 124 14, 154 22 C 178 28, 192 12, 216 18 L 216 74 L 4 74 Z"
            fill="url(#limeGlow)"
          />
          <path
            d="M 4 56 C 34 52, 46 28, 76 38 C 106 48, 124 14, 154 22 C 178 28, 192 12, 216 18"
            fill="none"
            stroke="#e2ff54"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="154" cy="22" r="4.5" fill="#121212" stroke="#e2ff54" strokeWidth="2.5" />
        </svg>
      </CardContent>

      <CardFooter className="justify-between text-xs text-neutral-400">
        <span>7d shipped</span>
        <span className="font-mono font-semibold text-white">{tasksDone} tasks done</span>
      </CardFooter>
    </Card>
  )
}
