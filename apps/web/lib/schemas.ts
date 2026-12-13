import { z } from "zod"

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const HHMM_RE = /^\d{2}:\d{2}$/

export function formatLabelsInput(labels: readonly string[]): string {
  return labels.map((label) => label.replace(/\\/g, "\\\\").replace(/,/g, "\\,")).join(", ")
}

export function parseLabelsInput(raw?: string): string[] {
  const input = raw ?? ""
  const result: string[] = []
  let current = ""
  let escaped = false

  for (const ch of input) {
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (ch === "\\") {
      escaped = true
      continue
    }
    if (ch === ",") {
      const trimmed = current.trim()
      if (trimmed) result.push(trimmed)
      current = ""
      continue
    }
    current += ch
  }

  if (escaped) current += "\\"
  const trimmed = current.trim()
  if (trimmed) result.push(trimmed)
  return result
}

export const goalFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Goal title is required")
      .max(240, "Title must be 240 characters or less"),
    description: z.string().max(1000, "Description must be 1000 characters or less"),
    horizon: z.enum(["yearly", "monthly", "weekly", "daily"]),
    parent_id: z.string(),
    metric_type: z.enum(["rollup", "boolean", "numeric"]),
    target_value: z.string(),
    priority: z.enum(["low", "medium", "high", "urgent"]),
    period_start: z.string().regex(ISO_DATE_RE, "Select a start date"),
    period_end: z.string().regex(ISO_DATE_RE, "Select an end date"),
    is_public: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.metric_type === "numeric") {
      const parsed = Number(data.target_value)
      if (!data.target_value.trim() || !Number.isFinite(parsed) || parsed <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["target_value"],
          message: "Enter a target greater than 0",
        })
      }
    }
    if (
      ISO_DATE_RE.test(data.period_start) &&
      ISO_DATE_RE.test(data.period_end) &&
      data.period_end < data.period_start
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["period_end"],
        message: "End date must be on or after start date",
      })
    }
  })

export type GoalFormValues = z.infer<typeof goalFormSchema>

export const projectFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Project name is required")
    .max(140, "Name must be 140 characters or less"),
  key_prefix: z
    .string()
    .trim()
    .min(2, "Key prefix must be 2–12 characters")
    .max(12, "Key prefix must be 2–12 characters")
    .regex(/^[A-Za-z0-9]+$/, "Only letters and numbers are allowed"),
  description: z.string().max(500, "Description must be 500 characters or less"),
  selected_repo_id: z.string(),
})

export type ProjectFormValues = z.infer<typeof projectFormSchema>

export const projectEditFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Project name is required")
    .max(140, "Name must be 140 characters or less"),
  description: z.string().max(500, "Description must be 500 characters or less"),
  accent_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Select a valid hex accent color"),
  status: z.enum(["active", "paused", "completed", "archived"]),
  is_public: z.boolean(),
})

export type ProjectEditFormValues = z.infer<typeof projectEditFormSchema>

export const milestoneFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Milestone title is required")
    .max(240, "Title must be 240 characters or less"),
  description: z.string().max(1000, "Description must be 1000 characters or less"),
  reached_at: z
    .string()
    .refine((val) => val === "" || ISO_DATE_RE.test(val), "Invalid target date"),
})

export type MilestoneFormValues = z.infer<typeof milestoneFormSchema>

export const projectTaskFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Task title is required")
      .max(240, "Title must be 240 characters or less"),
    description: z.string().max(1000, "Description must be 1000 characters or less"),
    priority: z.enum(["low", "medium", "high", "urgent"]),
    due_date: z
      .string()
      .refine((val) => val === "" || ISO_DATE_RE.test(val), "Invalid due date"),
    scheduled_start_time: z
      .string()
      .refine((val) => val === "" || HHMM_RE.test(val), "Use HH:MM time"),
    scheduled_end_time: z
      .string()
      .refine((val) => val === "" || HHMM_RE.test(val), "Use HH:MM time"),
    linked_goal_id: z.string(),
    milestone_id: z.string(),
    assignee_id: z.string(),
    estimate_minutes: z
      .string()
      .refine((val) => val === "" || (/^\d+$/.test(val) && Number(val) >= 1), "Enter minutes")
      .optional(),
    labels: z
      .string()
      .optional()
      .refine((val) => {
        const labels = parseLabelsInput(val)
        return labels.length <= 20 && labels.every((label) => [...label].length <= 40)
      }, "Use up to 20 labels of 40 characters or less each"),
    blocked_by_ids: z.string().optional(),
    parent_task_id: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.scheduled_start_time &&
      data.scheduled_end_time &&
      data.scheduled_end_time <= data.scheduled_start_time
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduled_end_time"],
        message: "End time must be after start time",
      })
    }
  })

export type ProjectTaskFormValues = z.infer<typeof projectTaskFormSchema>

export const quickTaskFormSchema = z
  .object({
    mode: z.enum(["daily", "project"]),
    project_id: z.string(),
    title: z
      .string()
      .trim()
      .min(1, "Task title is required")
      .max(240, "Title must be 240 characters or less"),
    description: z.string().max(1000, "Description must be 1000 characters or less"),
    priority: z.enum(["low", "medium", "high", "urgent"]),
    due_date: z
      .string()
      .refine((val) => val === "" || ISO_DATE_RE.test(val), "Invalid due date"),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "project" && !data.project_id) {
      ctx.addIssue({
        code: "custom",
        path: ["project_id"],
        message: "Select a project",
      })
    }
  })

export type QuickTaskFormValues = z.infer<typeof quickTaskFormSchema>

export const commandQuickCaptureSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a daily goal title")
    .max(240, "Title must be 240 characters or less"),
})

export type CommandQuickCaptureValues = z.infer<typeof commandQuickCaptureSchema>

export const deleteAccountSchema = z.object({
  confirm_username: z.string().trim().min(1, "Type your GitHub username to confirm"),
})

export type DeleteAccountFormValues = z.infer<typeof deleteAccountSchema>

export const habitFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Habit title is required")
    .max(240, "Title must be 240 characters or less"),
  cadence: z.enum(["daily", "weekly"]),
  target_per_period: z
    .string()
    .refine(
      (val) => {
        const num = Number(val)
        return Number.isInteger(num) && num >= 1 && num <= 21
      },
      "Enter a target between 1 and 21"
    ),
})

export type HabitFormValues = z.infer<typeof habitFormSchema>

export const projectMemberFormSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "GitHub username is required")
    .max(100, "Username must be 100 characters or less"),
  role: z.enum(["editor", "viewer"]),
})

export type ProjectMemberFormValues = z.infer<typeof projectMemberFormSchema>
