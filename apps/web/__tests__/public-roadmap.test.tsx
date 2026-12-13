import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { PublicRoadmapView } from "@/components/public-roadmap-view"
import { apiClient } from "@/lib/api"

describe("PublicRoadmapView", () => {
  it("renders public project roadmap with milestones and tasks", async () => {
    const getSpy = vi.spyOn(apiClient, "GET").mockResolvedValueOnce({
      data: {
        name: "Workspace Core",
        key_prefix: "CORE",
        description: "Public proof-of-work tracker",
        accent_color: "#e2ff54",
        status: "active",
        public_slug: "core-1234",
        owner_username: "builder",
        total_tasks: 2,
        completed_tasks: 1,
        progress_percent: 50,
        tasks: [
          {
            task_key: "CORE-1",
            title: "Ship webhook verification",
            status: "done",
            priority: "high",
            completion_source: "commit_rule",
            completed_at: "2026-12-10T10:00:00Z",
          },
          {
            task_key: "CORE-2",
            title: "Add Playwright smoke suite",
            status: "todo",
            priority: "medium",
            completion_source: null,
            completed_at: null,
          },
        ],
        milestones: [
          {
            title: "v1.0 Launch",
            description: "First public milestone",
            source: "manual",
            reached_at: "2026-12-11T12:00:00Z",
            task_count: 2,
            completed_task_count: 1,
          },
        ],
      },
      response: new Response(null, { status: 200 }),
    } as never)

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <PublicRoadmapView slug="core-1234" />
      </QueryClientProvider>
    )

    expect(await screen.findByText("Workspace Core")).toBeInTheDocument()
    expect(screen.getByText("Ship webhook verification")).toBeInTheDocument()
    expect(screen.getByText("v1.0 Launch")).toBeInTheDocument()
    expect(screen.getByText("50%")).toBeInTheDocument()

    getSpy.mockRestore()
  })
})
