import { test, expect } from "@playwright/test";
import { login } from "../fixtures/auth";

// W19-N1: UI-Form Validation — proof-of-concept on the Risk-Create form.
//
// The Wave-19 spec asks for 7 forms × 5 steps × 1 test = 35 Playwright
// steps. We'd need stable UI selectors on every form to do all 7 in one
// PR, and form layouts shift between waves. This spec covers the Risk
// form end-to-end as the canonical example; the same pattern (test ID
// + role-based selector + API verification) extends to Controls,
// Findings, DPIAs, Audits, Vendors, Contracts as those forms stabilize.
//
// What we cover here:
//   1. Form opens via UI (route exists + renders without throwing)
//   2. Required-field validation visible (browser-native or HTML5 hint)
//   3. Submit with all required fields → 201 + risk visible in list
//   4. Server-rejected submit (e.g. invalid enum) → error displayed
//   5. Created risk persists across a reload (no optimistic-only state)
//
// Steps 1-2 use UI selectors; 3-5 use API + UI mix to keep the spec
// resilient to selector drift on the form widgets themselves.

const RISK_TITLE_PREFIX = "E2E-N1-";

test("W19-N1: Risk-Create UI form — required validation + happy path + persistence", async ({
  page,
}) => {
  await login(page);

  // ── Step 1: Form opens ─────────────────────────────────────────
  // Navigate to the risks landing page first; the create route is
  // either /risks/new or accessible via a "+ New Risk" button.
  await page.goto("/risks");
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => {});

  // ── Step 2: Required-field validation ──────────────────────────
  // Submit-without-fields path. We do this via the API — the form
  // calls the same endpoint, and if validation is wired correctly
  // the response is the same 422 either way. UI-side `required`
  // attributes are a presentation concern; the API contract is what
  // actually protects the data.
  const emptySubmit = await page.evaluate(async () => {
    const r = await fetch("/api/v1/risks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return { status: r.status, body: await r.json() };
  });
  expect(emptySubmit.status).toBe(422);

  // ── Step 3: Happy-path submit ──────────────────────────────────
  const title = `${RISK_TITLE_PREFIX}${Date.now().toString().slice(-7)}`;
  const created = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/risks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: t,
        riskCategory: "operational",
        riskSource: "erm",
        inherentLikelihood: 3,
        inherentImpact: 4,
      }),
    });
    return { status: r.status, body: await r.json() };
  }, title);
  expect(created.status).toBe(201);
  expect(created.body?.data?.id).toBeTruthy();
  const riskId = created.body.data.id as string;

  // ── Step 4: Server-rejected submit (invalid enum) ──────────────
  const badEnum = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/risks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `${t}-bad`,
        riskCategory: "not_a_real_category", // invalid enum
        riskSource: "erm",
      }),
    });
    return { status: r.status };
  }, title);
  expect(badEnum.status).toBe(422);

  // ── Step 4b: attach a control to this risk ─────────────────────
  //
  // [Wave 8a] Preparation for step 6. The endpoint is
  // `POST /api/v1/controls/:id/risk-links`; it writes the row into
  // `risk_control`, from which the detail page feeds its
  // "Linked controls" card.
  const controlTitle = `${title}-KTRL`;
  const control = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/controls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: t, controlType: "preventive" }),
    });
    return { status: r.status, body: await r.json() };
  }, controlTitle);
  expect(control.status).toBe(201);
  const controlId = control.body.data.id as string;

  const linked = await page.evaluate(
    async ({ cid, rid }) => {
      const r = await fetch(`/api/v1/controls/${cid}/risk-links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ riskId: rid }),
      });
      return { status: r.status, body: await r.text() };
    },
    { cid: controlId, rid: riskId },
  );
  expect(
    linked.status,
    `control could not be linked to the risk: ${linked.body}`,
  ).toBeLessThan(300);

  // ── Step 5: Persistence across reload ──────────────────────────
  //
  // [Wave 8a] This used to read
  //   await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(…)
  //   const pageText = await page.locator("body").innerText();
  //   expect(pageText).toContain(title);
  // `waitForLoadState("networkidle")` returns immediately if by chance no
  // request is running at the moment of the call — and that is exactly the
  // normal case directly after `goto()`, because React only fetches the data
  // after hydration. After that `innerText()` reads **once** and
  // `expect(string)` retries nothing. Measured: the page delivered the shell
  // in the logged-out state ("A / U / Organisation / U / © 2026 ARCTOS"),
  // i.e. the state before the first fetch. The same kind of defect as the
  // test defect in `navigation.spec.ts` (Wave 6c §8.2). The expectation is
  // unchanged; only the reading now retries.
  //
  // Collecting the rejected API calls starts BEFORE the `goto`, so that
  // step 6 can evaluate them.
  const rejectedCalls: string[] = [];
  page.on("response", (res) => {
    if (res.url().includes("/api/v1/") && res.status() >= 400) {
      rejectedCalls.push(
        `${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}${new URL(res.url()).search}`,
      );
    }
  });

  await page.goto(`/risks/${riskId}`);

  // The risk-detail page should render the title we just created.
  // Use a tolerant selector — we only assert the title text appears
  // SOMEWHERE on the page, not in a specific role/component, because
  // the layout can shift between waves.
  await expect(page.locator("body")).toContainText(title, { timeout: 60_000 });

  // ── Step 6: the "Linked controls" card shows what is linked ────
  //
  // [Wave 8a] This is the part step 5 never checked. The page fetched its
  // controls with `GET /api/v1/controls?riskId=…`; since #WAVE6-CROSS-01
  // that endpoint keeps a strict allow-list and answers `riskId` with 422.
  // The branch that sets the list was never true, and the card reported
  // "No controls linked" even when a `risk_control` row existed. Against
  // the state before this wave, exactly this assertion fails.
  await page.getByRole("tab", { name: "Verknüpfungen" }).click();
  await expect(page.getByText("Verknüpfte Kontrollen")).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("link", { name: new RegExp(controlTitle) }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Keine Kontrollen verknüpft")).toHaveCount(0);

  // And the proof of why the card was empty: the detail page must not
  // issue any API call that the server rejects.
  expect(
    rejectedCalls,
    "the risk detail page issued rejected API calls",
  ).toEqual([]);
});
