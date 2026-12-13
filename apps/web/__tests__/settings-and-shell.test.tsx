import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { TooltipProvider } from "@workspace/ui/components/tooltip"
import { toast } from "sonner"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FocusTimerProvider } from "@/components/focus-timer-context"
import { SettingsView } from "@/components/settings-view"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}))

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn() }),
}))

describe("SettingsView and WorkspaceShell notification hygiene", () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it("gives reminder switches accessible names and reports error when PATCH fails", async () => {
    const user = userEvent.setup()
    const errorToastSpy = vi.spyOn(toast, "error").mockImplementation(() => "")
    const successToastSpy = vi.spyOn(toast, "success").mockImplementation(() => "")

    vi.spyOn(apiClient, "GET").mockImplementation(async (path: string) => {
      if (path === "/api/v1/health") {
        return { data: { status: "ok" }, response: new Response(null, { status: 200 }) } as never
      }
      if (path === "/api/v1/auth/me") {
        return {
          data: {
            authenticated: true,
            user: {
              id: "u-1",
              username: "builder",
              avatar_url: null,
              theme: "dark",
              ai_auto_approve_threshold: null,
              overdue_reminders_enabled: true,
              weekly_digest_enabled: true,
              onboarding_completed: true,
            },
          },
          response: new Response(null, { status: 200 }),
        } as never
      }
      if (path === "/api/v1/notifications") {
        return { data: [], response: new Response(null, { status: 200 }) } as never
      }
      if (path === "/api/v1/dashboard") {
        return {
          data: { kpis: { pending_verifications: 0 }, tasks_due_today: [] },
          response: new Response(null, { status: 200 }),
        } as never
      }
      return { data: null, response: new Response(null, { status: 200 }) } as never
    })

    vi.spyOn(apiClient, "PATCH").mockResolvedValueOnce({
      data: undefined,
      error: { detail: "Server error" },
      response: new Response(null, { status: 500 }),
    } as never)

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <TooltipProvider>
        <QueryClientProvider client={queryClient}>
          <FocusTimerProvider>
            <SettingsView />
          </FocusTimerProvider>
        </QueryClientProvider>
      </TooltipProvider>
    )

    const overdueSwitch = await screen.findByRole("switch", {
      name: "Overdue task reminders",
    })
    const digestSwitch = screen.getByRole("switch", {
      name: "Weekly digest",
    })
    expect(overdueSwitch).toBeInTheDocument()
    expect(digestSwitch).toBeInTheDocument()

    await user.click(overdueSwitch)

    await waitFor(() => {
      expect(errorToastSpy).toHaveBeenCalledWith(
        "Could not update reminder preference. Please retry."
      )
    })
    expect(successToastSpy).not.toHaveBeenCalled()
  })

  it("hides and clears private notifications on sign out", async () => {
    const user = userEvent.setup()
    let authenticated = true

    vi.spyOn(apiClient, "GET").mockImplementation(async (path: string) => {
      if (path === "/api/v1/health") {
        return { data: { status: "ok" }, response: new Response(null, { status: 200 }) } as never
      }
      if (path === "/api/v1/auth/me") {
        return {
          data: authenticated
            ? {
                authenticated: true,
                user: {
                  id: "u-1",
                  username: "builder",
                  avatar_url: null,
                  theme: "dark",
                  ai_auto_approve_threshold: null,
                  overdue_reminders_enabled: true,
                  weekly_digest_enabled: true,
                  onboarding_completed: true,
                },
              }
            : { authenticated: false, user: null },
          response: new Response(null, { status: 200 }),
        } as never
      }
      if (path === "/api/v1/notifications") {
        return {
          data: [
            {
              id: "notif-1",
              type: "task_overdue",
              title: "SECRET-1 is overdue",
              message: "Private task details",
              link: "/projects/1",
              read_at: null,
              created_at: "2026-12-13T00:00:00Z",
            },
          ],
          response: new Response(null, { status: 200 }),
        } as never
      }
      if (path === "/api/v1/dashboard") {
        return {
          data: {
            kpis: { pending_verifications: 1 },
            tasks_due_today: [],
            goals: [],
          },
          response: new Response(null, { status: 200 }),
        } as never
      }
      return { data: null, response: new Response(null, { status: 200 }) } as never
    })

    vi.spyOn(apiClient, "POST").mockImplementation(async (path: string) => {
      if (path === "/api/v1/auth/logout") {
        authenticated = false
        return { data: undefined, response: new Response(null, { status: 204 }) } as never
      }
      return { data: undefined, response: new Response(null, { status: 200 }) } as never
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <TooltipProvider>
        <QueryClientProvider client={queryClient}>
          <FocusTimerProvider>
            <WorkspaceShell>
              <div>Main content</div>
            </WorkspaceShell>
          </FocusTimerProvider>
        </QueryClientProvider>
      </TooltipProvider>
    )

    const bellButton = await screen.findByRole("button", { name: "2 notification(s)" })
    await user.click(bellButton)
    expect(await screen.findByText("SECRET-1 is overdue")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Sign out" }))

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /notification\(s\)/i })).not.toBeInTheDocument()
    })
    expect(screen.queryByText("SECRET-1 is overdue")).not.toBeInTheDocument()
    expect(queryClient.getQueryData(["notifications"])).toBeUndefined()
  })
})
