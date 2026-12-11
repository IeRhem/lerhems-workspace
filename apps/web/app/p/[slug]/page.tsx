import type { Metadata } from "next"

import { PublicRoadmapView } from "@/components/public-roadmap-view"

const apiOrigin = process.env.API_URL ?? "http://localhost:8000"

async function fetchPublicSummary(slug: string): Promise<{
  title: string
  description: string
} | null> {
  try {
    const projResp = await fetch(`${apiOrigin}/api/v1/public/projects/${slug}`, {
      next: { revalidate: 60 },
    })
    if (projResp.ok) {
      const data = (await projResp.json()) as {
        name: string
        key_prefix: string
        progress_percent: number
        owner_username: string
      }
      return {
        title: `${data.name} (${data.key_prefix}) — Public Roadmap | Workspace`,
        description: `@${data.owner_username} is ${data.progress_percent}% complete on ${data.name}. Track verified GitHub progress in Workspace.`,
      }
    }
    const goalResp = await fetch(`${apiOrigin}/api/v1/public/goals/${slug}`, {
      next: { revalidate: 60 },
    })
    if (goalResp.ok) {
      const data = (await goalResp.json()) as {
        owner_username: string
        goal: { title: string; progress_percent: number; horizon: string }
      }
      return {
        title: `${data.goal.title} — Public Goal Roadmap | Workspace`,
        description: `@${data.owner_username}'s ${data.goal.horizon} goal is ${data.goal.progress_percent}% complete in Workspace.`,
      }
    }
  } catch {
    return null
  }
  return null
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const summary = await fetchPublicSummary(slug)
  if (!summary) {
    return {
      title: "Public Roadmap — Workspace",
      description: "Read-only public project and goal progress roadmap powered by Workspace.",
    }
  }
  return {
    title: summary.title,
    description: summary.description,
    openGraph: {
      title: summary.title,
      description: summary.description,
    },
    twitter: {
      card: "summary_large_image",
      title: summary.title,
      description: summary.description,
    },
  }
}

export default async function PublicRoadmapPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <PublicRoadmapView slug={slug} />
}
