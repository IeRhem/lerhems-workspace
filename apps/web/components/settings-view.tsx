"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@workspace/ui/components/button"

import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

export function SettingsView() {
  const { theme, setTheme } = useTheme()
  const queryClient = useQueryClient()
  const [savedBanner, setSavedBanner] = React.useState<string | null>(null)
  const [copiedWebhook, setCopiedWebhook] = React.useState(false)

  const authQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/me")
      if (error) throw error
      return data
    },
  })

  const isAuthenticated = Boolean(authQuery.data?.authenticated)

  const integrationsQuery = useQuery({
    queryKey: ["auth-integrations"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/auth/integrations")
      if (error) throw error
      return data
    },
  })

  async function updateThemePreference(nextTheme: "dark" | "light" | "system") {
    setTheme(nextTheme)
    if (!isAuthenticated) return
    await apiClient.PATCH("/api/v1/auth/me", {
      body: { theme: nextTheme, clear_auto_approve: false },
    })
    setSavedBanner(`Theme updated to ${nextTheme}.`)
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
  }

  async function updateAutoApprove(value: string) {
    if (!isAuthenticated) return
    if (value === "manual") {
      await apiClient.PATCH("/api/v1/auth/me", {
        body: { clear_auto_approve: true },
      })
      setSavedBanner("Gemini commit suggestions set to manual review.")
    } else {
      const threshold = Number(value)
      await apiClient.PATCH("/api/v1/auth/me", {
        body: { ai_auto_approve_threshold: threshold, clear_auto_approve: false },
      })
      setSavedBanner(
        `Gemini suggestions at >= ${Math.round(threshold * 100)}% confidence will auto-complete.`
      )
    }
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
  }

  async function copyWebhookUrl(url: string) {
    await navigator.clipboard.writeText(url)
    setCopiedWebhook(true)
    window.setTimeout(() => setCopiedWebhook(false), 1800)
  }

  const user = authQuery.data?.user
  const integrations = integrationsQuery.data
  const currentThreshold =
    user?.ai_auto_approve_threshold != null ? String(user.ai_auto_approve_threshold) : "manual"

  return (
    <WorkspaceShell>
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight">Settings &amp; Webhooks</h1>
          <p className="text-muted-foreground text-xs md:text-sm">
            Configure theme preferences, Gemini AI commit auto-approval, and GitHub webhook
            integration status.
          </p>
        </div>

        {savedBanner && (
          <div className="border-primary/30 bg-primary/10 text-primary rounded-xl border px-3.5 py-2 text-xs">
            {savedBanner}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {/* Theme */}
          <section className="border-border bg-card space-y-3 rounded-2xl border p-5">
            <div>
              <h2 className="text-sm font-semibold">Appearance</h2>
              <p className="text-muted-foreground text-xs">
                Switch between dark, light, or system theme (or press{" "}
                <kbd className="border-border rounded border px-1">d</kbd> anytime).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["dark", "light", "system"] as const).map((option) => (
                <Button
                  key={option}
                  size="sm"
                  variant={theme === option ? "default" : "outline"}
                  onClick={() => updateThemePreference(option)}
                >
                  <span className="capitalize">{option}</span>
                </Button>
              ))}
            </div>
          </section>

          {/* Gemini AI Verification */}
          <section className="border-border bg-card space-y-3 rounded-2xl border p-5">
            <div>
              <h2 className="text-sm font-semibold">Gemini Commit Verification</h2>
              <p className="text-muted-foreground text-xs">
                Explicit keys like <code className="font-mono">CORE-12</code> always auto-complete.
                Choose how untagged commits matched by Gemini are handled.
              </p>
            </div>
            {isAuthenticated ? (
              <select
                value={currentThreshold}
                onChange={(e) => updateAutoApprove(e.target.value)}
                className="border-border bg-background w-full rounded-xl border px-3 py-2 text-xs"
              >
                <option value="manual">Manual Review (Recommended — 1-click Approve/Dismiss)</option>
                <option value="0.95">Auto-complete at &gt;= 95% confidence</option>
                <option value="0.9">Auto-complete at &gt;= 90% confidence</option>
                <option value="0.85">Auto-complete at &gt;= 85% confidence</option>
              </select>
            ) : (
              <p className="text-muted-foreground text-xs">
                Sign in with GitHub to customize AI verification rules.
              </p>
            )}
          </section>
        </div>

        {/* Integration Readiness & GitHub Webhook */}
        <section className="border-border bg-card space-y-4 rounded-2xl border p-5">
          <div>
            <h2 className="text-sm font-semibold">GitHub Webhook &amp; Integrations</h2>
            <p className="text-muted-foreground text-xs">
              Configure your GitHub repository or GitHub App webhook to receive real-time push
              events.
            </p>
          </div>

          {!isAuthenticated ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs">
                Sign in with GitHub to inspect integration readiness and your webhook URL.
              </p>
              <a href="/api/v1/auth/github/login">
                <Button size="sm">Login with GitHub</Button>
              </a>
            </div>
          ) : integrations ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="border-border bg-background rounded-xl border p-3 text-xs">
                  <p className="text-muted-foreground">GitHub OAuth</p>
                  <p className="mt-1 font-semibold">
                    {integrations.github_oauth_configured ? "Configured" : "Missing Client ID/Secret"}
                  </p>
                </div>
                <div className="border-border bg-background rounded-xl border p-3 text-xs">
                  <p className="text-muted-foreground">Gemini ({integrations.gemini_model})</p>
                  <p className="mt-1 font-semibold">
                    {integrations.gemini_configured ? "Configured" : "Missing GEMINI_API_KEY"}
                  </p>
                </div>
                <div className="border-border bg-background rounded-xl border p-3 text-xs">
                  <p className="text-muted-foreground">Webhook HMAC Secret</p>
                  <p className="mt-1 font-semibold">
                    {integrations.webhook_secret_configured
                      ? "Configured"
                      : "Missing GITHUB_WEBHOOK_SECRET"}
                  </p>
                </div>
              </div>

              <div className="border-border bg-background flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-muted-foreground text-[11px]">Payload URL (POST, application/json)</p>
                  <p className="truncate font-mono text-xs">{integrations.webhook_url}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => copyWebhookUrl(integrations.webhook_url)}
                >
                  {copiedWebhook ? "Copied!" : "Copy URL"}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground text-xs">Checking integration status...</p>
          )}
        </section>
      </div>
    </WorkspaceShell>
  )
}
