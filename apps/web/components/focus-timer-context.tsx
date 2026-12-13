"use client"

import * as React from "react"

export const FOCUS_DURATION_SECONDS = 25 * 60

type FocusTimerContextValue = {
  secondsLeft: number
  running: boolean
  toggleRunning: () => void
  resetTimer: () => void
}

const FocusTimerContext = React.createContext<FocusTimerContextValue | null>(null)

export function FocusTimerProvider({ children }: { children: React.ReactNode }) {
  const [secondsLeft, setSecondsLeft] = React.useState(FOCUS_DURATION_SECONDS)
  const [running, setRunning] = React.useState(false)

  React.useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [running])

  const toggleRunning = React.useCallback(() => {
    setRunning((prev) => {
      if (!prev && secondsLeft === 0) {
        setSecondsLeft(FOCUS_DURATION_SECONDS)
      }
      return !prev
    })
  }, [secondsLeft])

  const resetTimer = React.useCallback(() => {
    setRunning(false)
    setSecondsLeft(FOCUS_DURATION_SECONDS)
  }, [])

  const value = React.useMemo(
    () => ({ secondsLeft, running, toggleRunning, resetTimer }),
    [secondsLeft, running, toggleRunning, resetTimer]
  )

  return <FocusTimerContext.Provider value={value}>{children}</FocusTimerContext.Provider>
}

export function useFocusTimer(): FocusTimerContextValue {
  const ctx = React.useContext(FocusTimerContext)
  if (!ctx) {
    throw new Error("useFocusTimer must be used within a FocusTimerProvider")
  }
  return ctx
}
