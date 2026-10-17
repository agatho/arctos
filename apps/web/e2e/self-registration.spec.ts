/**
 * Self-registration (OP-318) -- the public half, through a real browser.
 *
 * Proves the wiring between page, route and SQL function. Mail delivery is
 * deliberately not asserted: there is no transport in CI, and the email
 * package covers rendering on its own.
 *
 * The visitor is anonymous, so the authenticated storage state that the
 * other specs share is explicitly dropped.
 */
import { test, expect } from "@playwright/test";

test.describe("self-registration -- public flow", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  const ACKNOWLEDGEMENT = /an email is on its way|eine e-mail unterwegs/i;

  async function submitRegistration(
    page: import("@playwright/test").Page,
    email: string,
  ): Promise<void> {
    await page.goto("/register");
    await page
      .getByLabel(/full name|vollständiger name/i)
      .fill("E2E Colleague");
    await page.getByLabel(/email|e-mail/i).fill(email);
    await page.getByLabel(/organisation/i).fill("E2E Company");
    await page
      .getByRole("button", { name: /request an account|konto beantragen/i })
      .click();
  }

  test("a visitor can request an account and sees the acknowledgement", async ({
    page,
  }) => {
    await submitRegistration(page, `op318-e2e-${Date.now()}@example.test`);
    await expect(page.getByText(ACKNOWLEDGEMENT)).toBeVisible();
  });

  test("an address that already has an account gets the identical acknowledgement", async ({
    page,
  }) => {
    // The endpoint answers 202 for every outcome; the page must not branch.
    await submitRegistration(page, "pilot-gate@arctos.local");
    await expect(page.getByText(ACKNOWLEDGEMENT)).toBeVisible();
  });
});
