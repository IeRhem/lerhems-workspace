import { ImageResponse } from "next/og"

export const size = {
  width: 180,
  height: 180,
}

export const contentType = "image/png"

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #1a1a20 0%, #0d0d10 100%)",
          borderRadius: 42,
        }}
      >
        <svg width="144" height="144" viewBox="0 0 64 64" fill="none">
          <path
            d="M 47.56 35.1 A 16 16 0 1 1 28.9 16.44"
            stroke="#FF9C38"
            strokeWidth="6.8"
            strokeLinecap="round"
          />
          <circle cx="32" cy="32" r="5.4" fill="#FF9C38" />
          <path
            d="M 35.5 28.5 L 44.5 19.5"
            stroke="#E2FF54"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          <circle cx="46" cy="18" r="5.5" fill="#E2FF54" />
          <circle cx="46" cy="18" r="2.15" fill="#111114" />
        </svg>
      </div>
    ),
    {
      ...size,
    }
  )
}
