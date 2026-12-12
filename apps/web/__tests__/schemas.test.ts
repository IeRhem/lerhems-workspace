import { describe, expect, it } from "vitest"

import {
  commandQuickCaptureSchema,
  deleteAccountSchema,
  goalFormSchema,
  habitFormSchema,
  milestoneFormSchema,
  projectEditFormSchema,
  projectFormSchema,
  projectMemberFormSchema,
  projectTaskFormSchema,
  quickTaskFormSchema,
} from "@/lib/schemas"

describe("Workspace Zod form schemas", () => {
  it("validates goalFormSchema dates and numeric target", () => {
    const valid = goalFormSchema.safeParse({
      title: "Launch SaaS",
      description: "Ship public beta",
      horizon: "yearly",
      parent_id: "none",
      metric_type: "numeric",
      target_value: "12",
      priority: "high",
      period_start: "2026-01-01",
      period_end: "2026-12-31",
      is_public: false,
    })
    expect(valid.success).toBe(true)

    const badDate = goalFormSchema.safeParse({
      title: "Launch SaaS",
      description: "",
      horizon: "yearly",
      parent_id: "none",
      metric_type: "boolean",
      target_value: "",
      priority: "medium",
      period_start: "2026-12-31",
      period_end: "2026-01-01",
      is_public: false,
    })
    expect(badDate.success).toBe(false)

    const badTarget = goalFormSchema.safeParse({
      title: "Read books",
      description: "",
      horizon: "yearly",
      parent_id: "none",
      metric_type: "numeric",
      target_value: "0",
      priority: "medium",
      period_start: "2026-01-01",
      period_end: "2026-12-31",
      is_public: false,
    })
    expect(badTarget.success).toBe(false)
  })

  it("validates project create and edit schemas", () => {
    expect(
      projectFormSchema.safeParse({
        name: "Core",
        key_prefix: "CORE",
        description: "",
        selected_repo_id: "none",
      }).success
    ).toBe(true)

    expect(
      projectFormSchema.safeParse({
        name: "Core",
        key_prefix: "bad-key!",
        description: "",
        selected_repo_id: "none",
      }).success
    ).toBe(false)

    expect(
      projectEditFormSchema.safeParse({
        name: "Updated Project",
        description: "New notes",
        accent_color: "#e2ff54",
        status: "active",
        is_public: true,
      }).success
    ).toBe(true)
  })

  it("validates task time-block ordering and milestone schema", () => {
    const validTask = projectTaskFormSchema.safeParse({
      title: "Ship CI workflow",
      description: "",
      priority: "high",
      due_date: "2026-12-12",
      scheduled_start_time: "09:00",
      scheduled_end_time: "10:30",
      linked_goal_id: "none",
      milestone_id: "none",
      assignee_id: "none",
    })
    expect(validTask.success).toBe(true)

    const invalidTimeOrder = projectTaskFormSchema.safeParse({
      title: "Ship CI workflow",
      description: "",
      priority: "high",
      due_date: "2026-12-12",
      scheduled_start_time: "14:00",
      scheduled_end_time: "13:00",
      linked_goal_id: "none",
      milestone_id: "none",
      assignee_id: "none",
    })
    expect(invalidTimeOrder.success).toBe(false)

    expect(
      milestoneFormSchema.safeParse({
        title: "v1.0 Launch",
        description: "Production milestone",
        reached_at: "2026-12-31",
      }).success
    ).toBe(true)
  })

  it("validates quick task, command capture, and delete account schemas", () => {
    expect(
      quickTaskFormSchema.safeParse({
        mode: "project",
        project_id: "",
        title: "Missing project",
        description: "",
        priority: "medium",
        due_date: "",
      }).success
    ).toBe(false)

    expect(commandQuickCaptureSchema.safeParse({ title: "Daily commit" }).success).toBe(true)
    expect(deleteAccountSchema.safeParse({ confirm_username: "builder" }).success).toBe(true)
    expect(
      habitFormSchema.safeParse({
        title: "Daily commit",
        cadence: "daily",
        target_per_period: "1",
      }).success
    ).toBe(true)
    expect(
      projectMemberFormSchema.safeParse({ username: "octocat", role: "editor" }).success
    ).toBe(true)
  })
})
