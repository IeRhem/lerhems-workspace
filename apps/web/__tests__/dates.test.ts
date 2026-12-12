import { describe, expect, it } from "vitest"

import { toLocalIsoDate } from "@/lib/dates"

describe("toLocalIsoDate", () => {
  it("formats local dates as YYYY-MM-DD", () => {
    const sample = new Date(2026, 0, 5, 14, 30, 0)
    expect(toLocalIsoDate(sample)).toBe("2026-01-05")
  })

  it("pads single-digit months and days", () => {
    const sample = new Date(2026, 8, 9, 23, 59, 0)
    expect(toLocalIsoDate(sample)).toBe("2026-09-09")
  })
})
