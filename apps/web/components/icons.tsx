import {
  ArrowUpRight01Icon,
  Calendar03Icon,
  DashboardSquare01Icon,
  Folder01Icon,
  HierarchyCircle01Icon,
  Notification01Icon,
  Settings01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

export function ArrowUpRightIcon({ className = "size-4" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={ArrowUpRight01Icon}
      strokeWidth={1.8}
      className={className}
      aria-hidden="true"
    />
  )
}

export function BellIcon({ className = "size-4" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={Notification01Icon}
      strokeWidth={1.75}
      className={className}
      aria-hidden="true"
    />
  )
}

export function GridIcon({ className = "size-4" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={DashboardSquare01Icon}
      strokeWidth={1.75}
      className={className}
      aria-hidden="true"
    />
  )
}

export function FolderIcon({ className = "size-4" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={Folder01Icon}
      strokeWidth={1.75}
      className={className}
      aria-hidden="true"
    />
  )
}

export function TargetGraphIcon({ className = "size-4" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={HierarchyCircle01Icon}
      strokeWidth={1.75}
      className={className}
      aria-hidden="true"
    />
  )
}

export function SettingsIcon({ className = "size-4" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={Settings01Icon}
      strokeWidth={1.75}
      className={className}
      aria-hidden="true"
    />
  )
}

export function CalendarIcon({ className = "size-4" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={Calendar03Icon}
      strokeWidth={1.75}
      className={className}
      aria-hidden="true"
    />
  )
}

export function CheckIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <HugeiconsIcon
      icon={Tick02Icon}
      strokeWidth={2.2}
      className={className}
      aria-hidden="true"
    />
  )
}
