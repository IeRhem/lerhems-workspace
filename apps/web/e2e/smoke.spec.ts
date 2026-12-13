import { expect, test } from "@playwright/test"

test("public routes and preview workspace render cleanly", async ({ page }) => {
  await page.goto("/")
  await expect(
    page.getByRole("heading", { name: /ship code on github/i })
  ).toBeVisible()
  await expect(page.getByRole("link", { name: /login with github/i }).first()).toBeVisible()

  // Toggle interactive preview off and on
  await page.getByRole("button", { name: /hide interactive preview/i }).click()
  await expect(page.getByRole("button", { name: /explore interactive preview/i })).toBeVisible()
  await page.getByRole("button", { name: /explore interactive preview/i }).click()

  await page.goto("/privacy")
  await expect(page.getByRole("heading", { name: /privacy policy/i })).toBeVisible()

  await page.goto("/terms")
  await expect(page.getByRole("heading", { name: /terms of service/i })).toBeVisible()

  await page.goto("/projects")
  await expect(page.getByRole("heading", { name: /projects/i })).toBeVisible()

  await page.goto("/goals")
  await expect(page.getByRole("heading", { name: /yearly/i })).toBeVisible()

  await page.goto("/settings")
  await expect(page.getByRole("heading", { name: /settings/i })).toBeVisible()

  await page.goto("/p/nonexistent-slug-check")
  await expect(page.getByText(/public roadmap not found/i)).toBeVisible()
})
