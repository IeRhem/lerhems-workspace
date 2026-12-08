import { PublicRoadmapView } from "@/components/public-roadmap-view"

export default async function PublicRoadmapPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <PublicRoadmapView slug={slug} />
}
