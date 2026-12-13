"use client"

import * as React from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { TooltipProvider } from "@workspace/ui/components/tooltip"
import { Toaster } from "sonner"

import { FocusTimerProvider } from "@/components/focus-timer-context"
import { ThemeProvider } from "@/components/theme-provider"

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
          },
        },
      })
  )

  return (
    <ThemeProvider defaultTheme="dark">
      <TooltipProvider>
        <QueryClientProvider client={queryClient}>
          <FocusTimerProvider>
            {children}
            <Toaster richColors position="top-right" closeButton />
          </FocusTimerProvider>
        </QueryClientProvider>
      </TooltipProvider>
    </ThemeProvider>
  )
}
