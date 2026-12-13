import { ImageResponse } from "next/og"

export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const apiOrigin = process.env.API_URL ?? "http://localhost:8000"

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  let title = "Workspace Public Roadmap"
  let subtitle = "Projects, Goals & GitHub Proof-of-Work"
  let progress = 72

  try {
    const projResp = await fetch(`${apiOrigin}/api/v1/public/projects/${slug}`)
    if (projResp.ok) {
      const data = (await projResp.json()) as {
        name: string
        key_prefix: string
        owner_username: string
        progress_percent: number
        completed_tasks: number
        total_tasks: number
      }
      title = data.name
      subtitle = `${data.key_prefix} · @${data.owner_username} · ${data.completed_tasks}/${data.total_tasks} tasks`
      progress = Math.round(data.progress_percent)
    } else {
      const goalResp = await fetch(`${apiOrigin}/api/v1/public/goals/${slug}`)
      if (goalResp.ok) {
        const data = (await goalResp.json()) as {
          owner_username: string
          goal: { title: string; progress_percent: number; horizon: string }
        }
        title = data.goal.title
        subtitle = `${data.goal.horizon.toUpperCase()} Goal · @${data.owner_username}`
        progress = Math.round(data.goal.progress_percent)
      }
    }
  } catch {
    // Use fallback copy when API is unavailable during build/edge preview
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          backgroundColor: "#0e0f12",
          color: "#f7f7f8",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "12px",
              background: "#ff9c38",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#0e0f12",
              fontSize: "24px",
              fontWeight: 800,
            }}
          >
            W
          </div>
          <span style={{ fontSize: "24px", fontWeight: 700, color: "#a1a1aa" }}>
            Workspace · Public Roadmap
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ fontSize: "56px", fontWeight: 800, lineHeight: 1.1 }}>{title}</div>
          <div style={{ fontSize: "26px", color: "#a1a1aa" }}>{subtitle}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "22px",
              color: "#e2ff54",
              fontWeight: 700,
            }}
          >
            <span>Verified Progress</span>
            <span>{progress}%</span>
          </div>
          <div
            style={{
              width: "100%",
              height: "20px",
              borderRadius: "999px",
              background: "#23252c",
              overflow: "hidden",
              display: "flex",
            }}
          >
            <div
              style={{
                width: `${Math.max(4, Math.min(100, progress))}%`,
                height: "100%",
                background: "#e2ff54",
              }}
            />
          </div>
        </div>
      </div>
    ),
    { ...size }
  )
}
