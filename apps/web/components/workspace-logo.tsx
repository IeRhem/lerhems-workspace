import Image from "next/image"
import { cn } from "@workspace/ui/lib/utils"

const MARK_DIMENSIONS = {
  sm: { px: 32, cls: "size-8" },
  md: { px: 40, cls: "size-10" },
  lg: { px: 48, cls: "size-12" },
} as const

export function WorkspaceLogo({
  size = "md",
  showWordmark = false,
  className,
}: {
  size?: keyof typeof MARK_DIMENSIONS
  showWordmark?: boolean
  className?: string
}) {
  const dim = MARK_DIMENSIONS[size]

  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <Image
        src="/logo-mark.svg"
        alt="Workspace logo"
        width={dim.px}
        height={dim.px}
        unoptimized
        priority
        className={cn(dim.cls, "shrink-0 drop-shadow-xs")}
      />
      {showWordmark && (
        <span className="font-heading text-sm font-extrabold tracking-wider uppercase">
          W<span className="text-[#ff9c38]">O</span>RKSPACE
        </span>
      )}
    </span>
  )
}
