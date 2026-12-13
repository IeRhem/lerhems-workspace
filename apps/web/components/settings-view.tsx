"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Controller, useForm } from "react-hook-form"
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Switch } from "@workspace/ui/components/switch"
import { toast } from "sonner"

import {
  ArrowUpRightIcon,
  CopyIcon,
  DownloadIcon,
  LogOutIcon,
  RefreshIcon,
  ShieldIcon,
  TrashIcon,
} from "@/components/icons"
import { WorkspaceShell } from "@/components/workspace-shell"
import { apiClient } from "@/lib/api"
import { deleteAccountSchema, type DeleteAccountFormValues } from "@/lib/schemas"

const THRESHOLD_LABELS: Record<string, string> = {
  manual: "Manual Review (Recommended — 1-click Approve/Dismiss)",
  "0.95": "Auto-complete at >= 95% confidence",
  "0.9": "Auto-complete at >= 90% confidence",
  "0.85": "Auto-complete at >= 85% confidence",
}

export function SettingsView() {
  const { theme, setTheme } = useTheme()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [copiedWebhook, setCopiedWebhook] = React.useState(false)
  const [exporting, setExporting] = React.useState(false)
  const [revokingAll, setRevokingAll] = React.useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false)

  const deleteForm = useForm<DeleteAccountFormValues>({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: { confirm_username: "" },
  })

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
    toast.success(`Theme updated to ${nextTheme}.`)
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
  }

  async function updateAutoApprove(value: string) {
    if (!isAuthenticated) return
    if (value === "manual") {
      await apiClient.PATCH("/api/v1/auth/me", {
        body: { clear_auto_approve: true },
      })
      toast.success("Gemini commit suggestions set to manual review.")
    } else {
      const threshold = Number(value)
      await apiClient.PATCH("/api/v1/auth/me", {
        body: { ai_auto_approve_threshold: threshold, clear_auto_approve: false },
      })
      toast.success(
        `Gemini suggestions at >= ${Math.round(threshold * 100)}% confidence will auto-complete.`
      )
    }
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
  }

  async function updateReminderPreference(
    field: "overdue_reminders_enabled" | "weekly_digest_enabled",
    checked: boolean
  ) {
    if (!isAuthenticated) return
    const { error, response } = await apiClient.PATCH("/api/v1/auth/me", {
      body: { [field]: checked, clear_auto_approve: false },
    })
    if (error || !response.ok) {
      toast.error("Could not update reminder preference. Please retry.")
      await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
      return
    }
    toast.success(checked ? "Reminder preference enabled." : "Reminder preference disabled.")
    await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
  }

  async function copyWebhookUrl(url: string) {
    await navigator.clipboard.writeText(url)
    setCopiedWebhook(true)
    toast.success("Webhook URL copied.")
    window.setTimeout(() => setCopiedWebhook(false), 1800)
  }

  async function handleExportData() {
    setExporting(true)
    try {
      const { data, error } = await apiClient.GET("/api/v1/auth/export")
      if (error || !data) {
        toast.error("Could not export your Workspace data. Please retry.")
        return
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = `workspace-export-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      toast.success("Workspace data exported as JSON.")
    } finally {
      setExporting(false)
    }
  }

  async function handleLogoutAllDevices() {
    setRevokingAll(true)
    try {
      const { error, response } = await apiClient.POST("/api/v1/auth/logout-all")
      if (error || !response.ok) {
        toast.error("Could not sign out other devices.")
        return
      }
      await queryClient.cancelQueries({ queryKey: ["notifications"] })
      queryClient.removeQueries({ queryKey: ["notifications"] })
      await queryClient.cancelQueries({ queryKey: ["dashboard"] })
      queryClient.removeQueries({ queryKey: ["dashboard"] })
      await queryClient.invalidateQueries({ queryKey: ["auth-me"] })
      toast.success("Signed out on other devices.")
      router.push("/")
    } finally {
      setRevokingAll(false)
    }
  }

  async function handleConfirmDeleteAccount(values: DeleteAccountFormValues) {
    const username = authQuery.data?.user?.username
    if (!username || values.confirm_username.trim() !== username) {
      deleteForm.setError("confirm_username", {
        message: `Enter "${username ?? ""}" exactly to confirm deletion.`,
      })
      return
    }
    const { error } = await apiClient.DELETE("/api/v1/auth/me")
    if (error) {
      deleteForm.setError("root", { message: "Could not delete account. Please retry." })
      toast.error("Could not delete account. Please retry.")
      return
    }
    setDeleteDialogOpen(false)
    await queryClient.clear()
    toast.success("Account deleted.")
    router.push("/")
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
            Configure theme preferences, Gemini AI commit auto-approval, webhooks, and account
            data controls.
          </p>
        </div>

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
          {isAuthenticated && user && (
            <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
              <CardHeader>
                <CardTitle>Notifications &amp; Digests</CardTitle>
                <CardDescription>
                  Control overdue task reminders and weekly progress summaries.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p id="overdue-reminders-label" className="text-sm font-medium">
                      Overdue task reminders
                    </p>
                    <p className="text-muted-foreground text-xs">One daily in-app reminder per task.</p>
                  </div>
                  <Switch
                    aria-labelledby="overdue-reminders-label"
                    checked={user.overdue_reminders_enabled}
                    onCheckedChange={(checked) =>
                      void updateReminderPreference("overdue_reminders_enabled", checked)
                    }
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p id="weekly-digest-label" className="text-sm font-medium">
                      Weekly digest
                    </p>
                    <p className="text-muted-foreground text-xs">
                      Summary of shipping, goals, and habits.
                    </p>
                  </div>
                  <Switch
                    aria-labelledby="weekly-digest-label"
                    checked={user.weekly_digest_enabled}
                    onCheckedChange={(checked) =>
                      void updateReminderPreference("weekly_digest_enabled", checked)
                    }
                  />
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>GitHub Webhook &amp; Integrations</CardTitle>
            <CardDescription>
              Use per-repository webhook secrets inside each Project page, or configure a shared
              GitHub App webhook endpoint.
            </CardDescription>
          </CardHeader>

          <CardContent>
            {!isAuthenticated ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-muted-foreground text-xs">
                  Sign in with GitHub to inspect integration readiness and your webhook URL.
                </p>
                <Button
                  size="lg"
                  nativeButton={false}
                  render={<a href="/api/v1/auth/github/login" />}
                  className="rounded-full"
                >
                  Login with GitHub
                </Button>
              </div>
            ) : integrations ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-4">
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
                    <p className="text-muted-foreground text-xs">Global Webhook</p>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold">
                        {integrations.webhook_secret_configured ? "Configured" : "Per-repo only"}
                      </span>
                      <Badge
                        variant={
                          integrations.webhook_secret_configured ? "default" : "secondary"
                        }
                      >
                        {integrations.webhook_secret_configured ? "Ready" : "Per-repo"}
                      </Badge>
                    </div>
                  </Card>

                  <Card className="bg-background rounded-xl p-3">
                    <p className="text-muted-foreground text-xs">Queue &amp; Rate Limit</p>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold capitalize">
                        {integrations.rate_limit_backend}
                      </span>
                      <Badge variant={integrations.qstash_configured ? "default" : "secondary"}>
                        {integrations.qstash_configured ? "QStash" : "Local BG"}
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
                  <div className="flex flex-wrap items-center gap-2">
                    {integrations.github_app_install_url && (
                      <Button
                        size="lg"
                        variant="outline"
                        nativeButton={false}
                        render={
                          <a
                            href={integrations.github_app_install_url}
                            target="_blank"
                            rel="noreferrer"
                          />
                        }
                        className="rounded-xl"
                      >
                        Install GitHub App
                        <ArrowUpRightIcon />
                      </Button>
                    )}
                    <Button
                      size="lg"
                      variant="outline"
                      className="rounded-xl"
                      onClick={() => copyWebhookUrl(integrations.webhook_url)}
                    >
                      <CopyIcon />
                      {copiedWebhook ? "Copied!" : "Copy URL"}
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">Checking integration status...</p>
            )}
          </CardContent>
        </Card>

        {isAuthenticated && user && (
          <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldIcon className="size-4" />
                Account &amp; Data Controls
              </CardTitle>
              <CardDescription>
                Signed in as <span className="font-mono font-semibold">@{user.username}</span>.
                Reconnect GitHub, export your Workspace archive, revoke sessions, or delete your
                account.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="lg"
                  variant="outline"
                  nativeButton={false}
                  render={<a href="/api/v1/auth/github/login" />}
                  className="rounded-xl"
                >
                  <RefreshIcon />
                  Reconnect GitHub
                </Button>

                <Button
                  size="lg"
                  variant="outline"
                  disabled={exporting}
                  onClick={handleExportData}
                  className="rounded-xl"
                >
                  <DownloadIcon />
                  {exporting ? "Exporting..." : "Export Data (JSON)"}
                </Button>

                <Button
                  size="lg"
                  variant="outline"
                  disabled={revokingAll}
                  onClick={handleLogoutAllDevices}
                  className="rounded-xl"
                >
                  <LogOutIcon />
                  {revokingAll ? "Signing out..." : "Sign Out All Devices"}
                </Button>
              </div>

              <Button
                size="lg"
                variant="destructive"
                onClick={() => {
                  deleteForm.reset({ confirm_username: "" })
                  setDeleteDialogOpen(true)
                }}
                className="rounded-xl"
              >
                <TrashIcon />
                Delete Account
              </Button>
            </CardContent>
          </Card>
        )}

        <div className="text-muted-foreground flex flex-wrap items-center gap-4 text-xs">
          <Link href="/privacy" className="hover:text-foreground underline-offset-4 hover:underline">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:text-foreground underline-offset-4 hover:underline">
            Terms of Service
          </Link>
        </div>

        <Dialog
          open={deleteDialogOpen}
          onOpenChange={(open) => {
            setDeleteDialogOpen(open)
            if (!open) deleteForm.reset({ confirm_username: "" })
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete Workspace Account?</DialogTitle>
              <DialogDescription>
                This permanently deletes your projects, tasks, milestones, goals, and encrypted
                GitHub tokens. Type{" "}
                <span className="text-foreground font-mono font-semibold">{user?.username}</span> to
                confirm.
              </DialogDescription>
            </DialogHeader>

            <form
              onSubmit={deleteForm.handleSubmit(handleConfirmDeleteAccount)}
              noValidate
              className="space-y-4"
            >
              <FieldGroup className="gap-3">
                <Controller
                  control={deleteForm.control}
                  name="confirm_username"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="delete-confirm-username">GitHub username</FieldLabel>
                      <Input
                        {...field}
                        id="delete-confirm-username"
                        autoComplete="off"
                        aria-invalid={fieldState.invalid}
                        placeholder={user?.username ?? "username"}
                        className="h-9 rounded-xl font-mono"
                      />
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />
              </FieldGroup>

              {deleteForm.formState.errors.root && (
                <FieldError errors={[deleteForm.formState.errors.root]} />
              )}

              <DialogFooter>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => setDeleteDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="lg"
                  variant="destructive"
                  disabled={deleteForm.formState.isSubmitting}
                  className="rounded-xl"
                >
                  <TrashIcon />
                  {deleteForm.formState.isSubmitting ? "Deleting..." : "Permanently Delete"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </WorkspaceShell>
  )
}
