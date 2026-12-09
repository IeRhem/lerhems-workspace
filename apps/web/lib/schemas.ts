import { z } from "zod"

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const goalFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Goal title is required")
      .max(240, "Title must be 240 characters or less"),
    horizon: z.enum(["yearly", "monthly", "weekly", "daily"]),
    parent_id: z.string(),
    metric_type: z.enum(["rollup", "boolean", "numeric"]),
    target_value: z.string(),
    priority: z.enum(["low", "medium", "high", "urgent"]),
    period_start: z.string().regex(ISO_DATE_RE, "Select a start date"),
    period_end: z.string().regex(ISO_DATE_RE, "Select an end date"),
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

export const projectTaskFormSchema = z.object({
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
  linked_goal_id: z.string(),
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
