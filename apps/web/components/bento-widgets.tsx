"use client"

import * as React from "react"
import Link from "next/link"
import type { components } from "@workspace/api-client"
import { cn } from "@workspace/ui/lib/utils"

import { ArrowUpRightIcon, BellIcon } from "@/components/icons"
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

      <div className="space-y-2.5">
        <div className="space-y-1.5">
          <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-950/15">
            <div
              className="h-full rounded-full bg-neutral-950 transition-all"
              style={{ width: `${Math.min(100, Math.max(8, project.progress_percent))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs font-medium text-neutral-900">
            <span>
              Project progress ({project.completed_tasks}/{project.total_tasks})
            </span>
            <span className="font-mono font-bold">{project.progress_percent}%</span>
          </div>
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
    return Array.from({ length: 6 }, (_, idx) => {
      const d = new Date(start)
      d.setDate(start.getDate() + idx)
      return {
        num: d.getDate(),
        label: dayNames[d.getDay()] ?? "",
        isToday: d.getDate() === todayDayNum && d.getMonth() === now.getMonth(),
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDayNum])

  return (
    <article className="border-border/80 bg-card flex min-h-[210px] flex-col justify-between rounded-[26px] border p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-heading text-lg leading-tight font-bold">Focus Week</h3>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {todayTaskCount} active items · Today
          </p>
        </div>
        <span className="border-border bg-background/70 rounded-full border px-3 py-1 text-xs font-medium">
          {monthName}
        </span>
      </div>

      <div className="grid grid-cols-6 gap-1.5 py-2">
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

      <div className="flex items-center gap-2 pt-1">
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
      </div>
    </article>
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
    <article className="border-border/80 bg-card flex flex-col justify-between gap-4 rounded-[26px] border p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-heading text-lg font-bold">Project Roadmap</h3>
          <p className="text-muted-foreground text-xs">Live completion velocity across repos</p>
        </div>
        <Link
          href="/projects"
          className="rounded-full bg-foreground px-3.5 py-1.5 text-xs font-semibold text-background transition-opacity hover:opacity-90"
        >
          + Add task
        </Link>
      </div>

      <div className="relative space-y-2.5 py-1">
        {/* Vertical today marker */}
        <div className="pointer-events-none absolute top-0 bottom-0 left-[68%] z-10 w-px bg-foreground/40">
          <span className="bg-foreground absolute -top-1 -left-1 size-2 rounded-full" />
        </div>

        {rows.length === 0 ? (
          <p className="text-muted-foreground py-4 text-xs">
            Create a project to populate your roadmap timeline.
          </p>
        ) : (
          rows.map((proj, idx) => {
            const widthPct = Math.max(24, Math.min(100, proj.progress_percent || 28))
            const isLime = idx === 0
            const isOrange = idx === 1
            return (
              <Link
                key={proj.id}
                href={isAuthenticated ? `/projects/${proj.id}` : "/projects"}
                className="bg-roadmap-stripes border-border/60 relative flex h-9 items-center overflow-hidden rounded-full border px-1"
              >
                <div
                  className={cn(
                    "flex h-7 items-center justify-between rounded-full px-3 text-xs font-semibold transition-all",
                    isLime
                      ? "bg-[#e2ff54] text-neutral-950"
                      : isOrange
                        ? "bg-[#ff9c38] text-neutral-950"
                        : "bg-foreground/15 text-foreground"
                  )}
                  style={{ width: `${widthPct}%` }}
                >
                  <span className="truncate">{proj.name}</span>
                  <span className="ml-2 font-mono text-[11px]">{proj.progress_percent}%</span>
                </div>
              </Link>
            )
          })
        )}
      </div>
    </article>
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
    <article className="flex flex-col justify-between rounded-[26px] border border-white/10 bg-[#121212] p-5 text-white">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-neutral-400">Velocity</p>
          <p className="font-heading mt-0.5 text-lg font-bold">Proof of Work</p>
        </div>
        <span className="rounded-full bg-[#e2ff54] px-2.5 py-0.5 font-mono text-[11px] font-bold text-neutral-950">
          +{commitsMatched} git
        </span>
      </div>

      <div className="relative my-2">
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
      </div>

      <div className="flex items-center justify-between text-xs text-neutral-400">
        <span>7d shipped</span>
        <span className="font-mono font-semibold text-white">{tasksDone} tasks done</span>
      </div>
    </article>
  )
}
