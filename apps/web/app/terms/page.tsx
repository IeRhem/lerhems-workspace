import Link from "next/link"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"

import { ArrowLeftIcon } from "@/components/icons"
import { WorkspaceLogo } from "@/components/workspace-logo"

export const metadata = {
  title: "Terms of Service — Workspace",
  description: "Terms of use for the public Workspace project and goal tracker.",
}

export default function TermsPage() {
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
          <h1 className="font-heading text-3xl font-bold tracking-tight">Terms of Service</h1>
          <p className="text-muted-foreground text-sm">
            Effective December 11, 2026 · Public SaaS Terms for Workspace.
          </p>
        </div>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>1. Account &amp; Acceptable Use</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-2 text-sm leading-relaxed">
            <p>
              You must sign in with a valid GitHub account that you own or are authorized to use.
              Do not abuse API endpoints, bypass rate limits, or attempt unauthorized access to
              other users&apos; projects, repositories, or goals.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>2. Your Content &amp; Public Roadmaps</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-2 text-sm leading-relaxed">
            <p>
              You retain full ownership of all tasks, goals, milestones, and project data you create
              in Workspace. By enabling a public roadmap link, you grant read-only public access to
              the sanitized snapshot shown at that link until you disable public visibility.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl py-5 [--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle>3. Service Availability &amp; AI Verification</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-2 text-sm leading-relaxed">
            <p>
              Automated commit matching and AI task verification are productivity aids and should be
              reviewed before relying on them for compliance or billing. Workspace is provided
              &ldquo;as is&rdquo; without warranty of uninterrupted availability.
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
