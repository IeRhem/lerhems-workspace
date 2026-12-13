"use client"

import * as React from "react"
import { Button } from "@workspace/ui/components/button"
import { Calendar } from "@workspace/ui/components/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover"
import { cn } from "@workspace/ui/lib/utils"

import { CalendarIcon } from "@/components/icons"

function parseIsoDate(value: string): Date | undefined {
  if (!value) return undefined
  const parts = value.split("-").map(Number)
  const year = parts[0]
  const month = parts[1]
  const day = parts[2]
  if (!year || !month || !day) return undefined
  const parsed = new Date(year, month - 1, day)
  if (Number.isNaN(parsed.getTime())) return undefined
  return parsed
}

function formatIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function DatePicker({
  id,
  value,
  onChange,
  placeholder = "Pick a date",
  allowClear = false,
  ariaInvalid = false,
  className,
}: {
  id?: string
  value: string
  onChange: (nextValue: string) => void
  placeholder?: string
  allowClear?: boolean
  ariaInvalid?: boolean
  className?: string
}) {
  const [open, setOpen] = React.useState(false)
  const selectedDate = React.useMemo(() => parseIsoDate(value), [value])

  const formattedLabel = React.useMemo(() => {
    if (!selectedDate) return placeholder
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(selectedDate)
  }, [selectedDate, placeholder])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            size="lg"
            variant="outline"
            aria-invalid={ariaInvalid || undefined}
            className={cn(
              "h-8 w-full justify-start gap-2 rounded-xl px-2.5 text-left font-normal",
              !selectedDate && "text-muted-foreground",
              className
            )}
          />
        }
      >
        <CalendarIcon className="size-3.5 shrink-0 opacity-70" />
        <span className="truncate">{formattedLabel}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="single"
          selected={selectedDate}
          defaultMonth={selectedDate}
          onSelect={(date) => {
            if (date) {
              onChange(formatIsoDate(date))
              setOpen(false)
            }
          }}
        />
        {allowClear && value && (
          <div className="border-border flex justify-end border-t p-2">
            <Button
              type="button"
              size="lg"
              variant="ghost"
              onClick={() => {
                onChange("")
                setOpen(false)
              }}
            >
              Clear date
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
