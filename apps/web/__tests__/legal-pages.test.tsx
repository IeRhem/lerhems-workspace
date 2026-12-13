import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import PrivacyPage from "@/app/privacy/page"
import TermsPage from "@/app/terms/page"

describe("Legal pages", () => {
  it("renders Privacy Policy content", () => {
    render(<PrivacyPage />)
    expect(screen.getByRole("heading", { name: /privacy policy/i })).toBeInTheDocument()
    expect(screen.getByText(/encrypted at rest with fernet/i)).toBeInTheDocument()
  })

  it("renders Terms of Service content", () => {
    render(<TermsPage />)
    expect(screen.getByRole("heading", { name: /terms of service/i })).toBeInTheDocument()
    expect(screen.getByText(/retain full ownership/i)).toBeInTheDocument()
  })
})
