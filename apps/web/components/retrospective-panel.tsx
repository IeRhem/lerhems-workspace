"use client"

import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { RefreshIcon, SparklesIcon } from "@/components/icons"
import { apiClient } from "@/lib/api"

export function RetrospectivePanel({ isAuthenticated }: { isAuthenticated: boolean }) {
  const queryClient = useQueryClient()
  const [generating, setGenerating] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  const [errorText, setErrorText] = React.useState<string | null>(null)

  const retroQuery = useQuery({
    queryKey: ["weekly-retrospectives"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data, error } = await apiClient.GET("/api/v1/retrospectives")
      if (error) throw error
      return data
    },
  })

  if (!isAuthenticated) return null

  const latest = retroQuery.data?.[0]

  async function handleGenerate() {
    setGenerating(true)
    setErrorText(null)
    try {
      const { error } = await apiClient.POST("/api/v1/retrospectives/generate")
      if (error) {
        setErrorText("Could not generate weekly review. Please retry.")
        return
      }
      await queryClient.invalidateQueries({ queryKey: ["weekly-retrospectives"] })
      setOpen(true)
    } finally {
      setGenerating(false)
    }
  }

  return (
    <>
      <Card className="rounded-2xl py-4 [--card-spacing:--spacing(4)]">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base font-bold">
              <SparklesIcon className="size-4 text-[#ff9c38]" />
              Weekly AI Retrospective
            </CardTitle>
            <CardDescription className="text-xs">
              {latest
                ? `${latest.week_start} → ${latest.week_end} · generated via ${latest.generated_by}`
                : "Summarize your shipped commits, merged PRs, completed tasks, and habits for this week."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {latest && (
              <Button
                type="button"
                size="lg"
                variant="outline"
                onClick={() => setOpen(true)}
                className="rounded-full"
              >
                View Review
              </Button>
            )}
            <Button
              type="button"
              size="lg"
              disabled={generating}
              onClick={handleGenerate}
              className="rounded-full"
            >
              <RefreshIcon />
              {generating ? "Generating..." : latest ? "Refresh Review" : "Generate Weekly Review"}
            </Button>
          </div>
        </CardHeader>

        {errorText && (
          <CardContent className="pt-0">
            <p className="text-destructive text-xs font-medium">{errorText}</p>
          </CardContent>
        )}

        {latest && (
          <CardContent className="space-y-2 pt-0 text-xs">
            <div className="flex flex-wrap gap-2">
              {Object.entries(latest.metrics_json).map(([key, value]) => (
                <Badge key={key} variant="secondary" className="font-mono">
                  {key.replaceAll("_", " ")}: {String(value)}
                </Badge>
              ))}
            </div>
            {latest.highlights_json.length > 0 && (
              <ul className="text-muted-foreground list-disc space-y-1 pl-4">
                {latest.highlights_json.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}
          </CardContent>
        )}
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Weekly Retrospective</DialogTitle>
            <DialogDescription>
              {latest ? `${latest.week_start} → ${latest.week_end}` : "This week"}
            </DialogDescription>
          </DialogHeader>
          {latest ? (
            <div className="space-y-4 text-xs">
              <div className="border-border bg-background rounded-xl border p-3.5 leading-relaxed whitespace-pre-wrap">
                {latest.summary_markdown}
              </div>
              {latest.highlights_json.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold">Highlights</p>
                  <ul className="text-muted-foreground list-disc space-y-1 pl-4">
                    {latest.highlights_json.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
