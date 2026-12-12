import * as React from "react"
import { cn } from "@workspace/ui/lib/utils"

type NotchedCardVariant = "dark" | "orange" | "lime" | "light"

const VARIANT_CLASSES: Record<NotchedCardVariant, string> = {
  dark: "bg-card text-card-foreground border border-border/80",
  orange: "bg-[#ff9c38] text-neutral-950 border border-[#ff9c38]",
  lime: "bg-[#e2ff54] text-neutral-950 border border-[#d6f545]",
  light: "bg-white text-neutral-950 border border-black/10",
}

function NotchFillet({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 18 18"
      className={cn("pointer-events-none size-[18px]", className)}
      aria-hidden="true"
    >
      <path d="M0 0 L18 0 L18 18 A18 18 0 0 0 0 0 Z" fill="var(--background)" />
    </svg>
  )
}

export function NotchedCard({
  variant = "dark",
  notchActions,
  className,
  children,
}: {
  variant?: NotchedCardVariant
  notchActions?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <article
      className={cn(
        "notched-card relative flex flex-col justify-between overflow-hidden rounded-[26px] p-5 transition-transform duration-150",
        VARIANT_CLASSES[variant],
        className
      )}
    >
      {notchActions && (
        <div className="bg-background absolute top-0 right-0 z-10 flex items-center gap-2 rounded-bl-[24px] pb-2 pl-2.5">
          <NotchFillet className="absolute top-0 right-full" />
          {notchActions}
          <NotchFillet className="absolute top-full right-0" />
        </div>
      )}
      {children}
    </article>
  )
}
