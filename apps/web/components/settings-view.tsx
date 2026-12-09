"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"

const THRESHOLD_LABELS: Record<string, string> = {
  manual: "Manual Review (Recommended — 1-click Approve/Dismiss)",
  "0.95": "Auto-complete at >= 95% confidence",
  "0.9": "Auto-complete at >= 90% confidence",
  "0.85": "Auto-complete at >= 85% confidence",
}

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
          <Card className="bg-primary/10 text-primary rounded-xl px-4 py-2.5 ring-primary/30">
            <p className="text-xs font-medium">{savedBanner}</p>
          </Card>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
            <CardHeader>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>
                Switch between dark, light, or system theme (or press{" "}
                <kbd className="border-border rounded border px-1">d</kbd> anytime).
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {(["dark", "light", "system"] as const).map((option) => (
                <Button
                  key={option}
                  size="lg"
                  variant={theme === option ? "default" : "outline"}
                  className="rounded-full capitalize"
                  onClick={() => updateThemePreference(option)}
                >
                  {option}
                </Button>
              ))}
            </CardContent>
          </Card>

          <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
            <CardHeader>
              <CardTitle>Gemini Commit Verification</CardTitle>
              <CardDescription>
                Explicit keys like <code className="font-mono">CORE-12</code> always auto-complete.
                Choose how untagged commits matched by Gemini are handled.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isAuthenticated ? (
                <Select
                  value={currentThreshold}
                  items={THRESHOLD_LABELS}
                  onValueChange={(val) => {
                    if (val) void updateAutoApprove(val)
                  }}
                >
                  <SelectTrigger className="w-full rounded-xl data-[size=default]:h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectGroup>
                      <SelectItem value="manual">
                        Manual Review (Recommended — 1-click Approve/Dismiss)
                      </SelectItem>
                      <SelectItem value="0.95">Auto-complete at &gt;= 95% confidence</SelectItem>
                      <SelectItem value="0.9">Auto-complete at &gt;= 90% confidence</SelectItem>
                      <SelectItem value="0.85">Auto-complete at &gt;= 85% confidence</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-muted-foreground text-xs">
                  Sign in with GitHub to customize AI verification rules.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>GitHub Webhook &amp; Integrations</CardTitle>
            <CardDescription>
              Configure your GitHub repository or GitHub App webhook to receive real-time push
              events.
            </CardDescription>
          </CardHeader>

          <CardContent>
            {!isAuthenticated ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-muted-foreground text-xs">
                  Sign in with GitHub to inspect integration readiness and your webhook URL.
                </p>
                <a href="/api/v1/auth/github/login">
                  <Button size="lg" className="rounded-full">
                    Login with GitHub
                  </Button>
                </a>
              </div>
            ) : integrations ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Card className="bg-background rounded-xl p-3">
                    <p className="text-muted-foreground text-xs">GitHub OAuth</p>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold">
                        {integrations.github_oauth_configured ? "Configured" : "Not configured"}
                      </span>
                      <Badge
                        variant={integrations.github_oauth_configured ? "default" : "destructive"}
                      >
                        {integrations.github_oauth_configured ? "Ready" : "Missing"}
                      </Badge>
                    </div>
                  </Card>

                  <Card className="bg-background rounded-xl p-3">
                    <p className="text-muted-foreground text-xs">
                      Gemini ({integrations.gemini_model})
                    </p>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold">
                        {integrations.gemini_configured ? "Configured" : "Not configured"}
                      </span>
                      <Badge variant={integrations.gemini_configured ? "default" : "destructive"}>
                        {integrations.gemini_configured ? "Ready" : "Missing"}
                      </Badge>
                    </div>
                  </Card>

                  <Card className="bg-background rounded-xl p-3">
                    <p className="text-muted-foreground text-xs">Webhook HMAC Secret</p>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold">
                        {integrations.webhook_secret_configured ? "Configured" : "Not configured"}
                      </span>
                      <Badge
                        variant={
                          integrations.webhook_secret_configured ? "default" : "destructive"
                        }
                      >
                        {integrations.webhook_secret_configured ? "Ready" : "Missing"}
                      </Badge>
                    </div>
                  </Card>
                </div>

                <div className="border-border bg-background flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-muted-foreground text-[11px]">
                      Payload URL (POST, application/json)
                    </p>
                    <p className="truncate font-mono text-xs">{integrations.webhook_url}</p>
                  </div>
                  <Button
                    size="lg"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => copyWebhookUrl(integrations.webhook_url)}
                  >
                    {copiedWebhook ? "Copied!" : "Copy URL"}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">Checking integration status...</p>
            )}
          </CardContent>
        </Card>
      </div>
    </WorkspaceShell>
  )
}
