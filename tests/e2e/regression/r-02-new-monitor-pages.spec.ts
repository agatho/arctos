import { test, expect } from "@playwright/test";
import { login } from "../fixtures/auth";

// R-02: Smoke test for the 11 new monitor/composite pages introduced in the
// Sprint 5.3-5.7 + Epic 6 + UI block + monitor-matrix work. Each page should
// render without 500s, without the "could not be loaded" error card,
// and load its primary API within 15s.

// [OP-421, OP-422] These pages had hard-coded (partly English) headings;
// they come from the message catalogue now, and the suite runs with locale
// de-DE (playwright.config.ts), so the German catalogue texts are expected.
const PAGES: Array<{ name: string; path: string; expectedText: string }> = [
  {
    name: "GRC Composite Dashboard",
    path: "/grc-composite",
    expectedText: "GRC-Gesamtzustand",
  },
  {
    name: "Cross-Module Findings",
    path: "/grc-findings",
    expectedText: "Modulübergreifende Findings",
  },
  {
    name: "Cross-Module Risk Sync",
    path: "/grc-risk-sync",
    expectedText: "Modulübergreifender Risiko-Sync",
  },
  // [ARCTOS-FULL-2026-08-31 · Wave 8a] The two AI Act pages were translated
  // in Wave 6b (OP-070); the English expectations here have been impossible
  // to meet since then and only did not turn red because the `regression`
  // project went unmeasured since Wave 6c. Measured on 2026-09-08:
  //   getByText('Overall Compliance Score') — element(s) not found
  //   getByText('Incidents Monitor')        — element(s) not found
  // The pages themselves render completely (snapshot of the failure:
  // `heading "Vorfall-Überwachung" [level=1]` ("Incident monitoring") with
  // the deadline cards). The headings are now `aiAct.annualReport.overallScore`
  // and `aiAct.monitor.title` respectively, from `apps/web/messages/de.json`.
  // Only the expected string follows the translation — the assertion stays
  // the same.
  {
    name: "AI-Act Annual Report (current year)",
    path: "/ai-act/annual-report",
    expectedText: "Gesamtbewertung der Konformität",
  },
  {
    name: "AI-Act Incidents Monitor",
    path: "/ai-act/incidents/monitor",
    expectedText: "Vorfall-Überwachung",
  },
  {
    name: "DPMS Deadline Monitor",
    path: "/dpms/deadline-monitor",
    expectedText: "DPMS-Fristenmonitor",
  },
  {
    name: "BCMS Readiness Monitor",
    path: "/bcms/readiness-monitor",
    expectedText: "BCMS Readiness Monitor",
  },
  {
    name: "ISMS CAP Monitor",
    path: "/isms/cap-monitor",
    expectedText: "ISMS-CAP-Monitor",
  },
];

test.describe("R-02: New monitor + composite pages smoke", () => {
  for (const { name, path, expectedText } of PAGES) {
    test(`R-02 ${name}: ${path} renders without errors`, async ({ page }) => {
      await login(page);

      const resp = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(resp?.status()).toBeLessThan(500);

      // Wait for the primary heading text to appear (indicates client-side fetch
      // + render completed).
      await expect(page.getByText(expectedText).first()).toBeVisible({
        timeout: 15_000,
      });

      // No error card should be visible.
      const errorCard = page.getByText("konnte nicht geladen werden");
      await expect(errorCard).not.toBeVisible();
    });
  }
});
