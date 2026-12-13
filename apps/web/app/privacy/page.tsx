import Link from "next/link"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"

import { ArrowLeftIcon } from "@/components/icons"
import { WorkspaceLogo } from "@/components/workspace-logo"

export const metadata = {
  title: "Privacy Policy — Workspace",
  description: "How Workspace handles your GitHub data, commits, and personal goals.",
}

export default function PrivacyPage() {
  return (
    <div className="bg-background text-foreground min-h-svh">
      <header className="border-border border-b">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
            <WorkspaceLogo size="sm" showWordmark />
          </Link>
          <Button
            size="lg"
            variant="outline"
            nativeButton={false}
            render={<Link href="/" />}
            className="rounded-full"
          >
            <ArrowLeftIcon />
            Back to Workspace
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
        <div className="space-y-2">
          <h1 className="font-heading text-3xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="text-muted-foreground text-sm">
            Effective December 11, 2026 · Applies to Workspace web &amp; API services.
          </p>
        </div>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>1. Data We Collect via GitHub OAuth</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-2 text-sm leading-relaxed">
            <p>
              When you sign in with GitHub, Workspace stores your GitHub user ID, username,
              primary verified email (when available), and avatar URL to authenticate your session.
            </p>
            <p>
              Your GitHub OAuth / installation access token is encrypted at rest with Fernet
              symmetric authenticated encryption before being saved in PostgreSQL.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>2. Commit Metadata &amp; Gemini AI Analysis</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-2 text-sm leading-relaxed">
            <p>
              For repositories you explicitly link to a project, Workspace ingests commit SHAs,
              commit messages, branch names, author names, and changed file paths. Source code
              contents are not stored.
            </p>
            <p>
              When Gemini AI commit matching is enabled, commit messages and changed file paths are
              sent to Google Gemini alongside your open task titles to suggest completions. You can
              keep AI suggestions in manual review mode inside Settings.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>3. Public Roadmaps, Export &amp; Deletion</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-2 text-sm leading-relaxed">
            <p>
              Projects and goals are private by default. Only items you toggle as{" "}
              <strong className="text-foreground">Public</strong> are accessible via share links at{" "}
              <code className="font-mono">/p/[slug]</code>. Private child goals are automatically
              excluded from public goal roadmaps.
            </p>
            <p>
              You can export all your projects, tasks, milestones, and goals as JSON or permanently
              delete your account and all associated records at any time from{" "}
              <Link href="/settings" className="text-primary underline">
                Settings
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
