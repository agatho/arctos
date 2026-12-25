import { test, expect } from "@playwright/test";
import { login } from "../fixtures/auth";

// W22-C1-02: Control-Create form validation. Mirror of n-01-risk-form
// (PR #161). Same 5 steps, applied to /api/v1/controls.

test("W22-C1-02: Control-Create UI form — required validation + happy path + persistence", async ({
  page,
}) => {
  await login(page);
  await page.goto("/controls");
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => {});

  // Step 1+2: empty submit → 422 (required fields: title, controlType)
  const emptySubmit = await page.evaluate(async () => {
    const r = await fetch("/api/v1/controls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return { status: r.status };
  });
  expect(emptySubmit.status).toBe(422);

  // Step 3: happy-path submit
  const title = `E2E-N2-${Date.now().toString().slice(-7)}`;
  const created = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/controls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: t,
        controlType: "preventive",
      }),
    });
    return { status: r.status, body: await r.json() };
  }, title);
  expect(created.status).toBe(201);
  expect(created.body?.data?.id).toBeTruthy();
  const controlId = created.body.data.id as string;

  // Step 4: invalid enum
  const badEnum = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/controls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `${t}-bad`,
        controlType: "not_a_real_control_type",
      }),
    });
    return { status: r.status };
  }, title);
  expect(badEnum.status).toBe(422);

  // Step 4b: attach a risk to this control ───────────────────────
  //
  // [Wave 8a] Preparation for step 6, the reverse direction of
  // `n-01-risk-form-validation`. `POST /api/v1/controls/:id/risk-links`
  // writes the `risk_control` row that feeds the "RKM" (risk-control
  // matrix) tab of the control detail page.
  const riskTitle = `${title}-RSK`;
  const risk = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/risks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: t,
        riskCategory: "operational",
        riskSource: "erm",
        inherentLikelihood: 3,
        inherentImpact: 3,
      }),
    });
    return { status: r.status, body: await r.json() };
  }, riskTitle);
  expect(risk.status).toBe(201);
  const riskId = risk.body.data.id as string;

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
    `risk could not be linked to the control: ${linked.body}`,
  ).toBeLessThan(300);

  // [Wave 8a] Collect the detail page's rejected API calls — the
  // registration has to come before the `goto`.
  const rejectedCalls: string[] = [];
  page.on("response", (res) => {
    if (res.url().includes("/api/v1/") && res.status() >= 400) {
      const u = new URL(res.url());
      rejectedCalls.push(
        `${res.status()} ${res.request().method()} ${u.pathname}${u.search}`,
      );
    }
  });

  // Step 5: persistence across reload
  await page.goto(`/controls/${controlId}`);
  // [ARCTOS-FULL-2026-08-31 · Wave 8a] This used to read
  //   await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(…)
  //   const pageText = await page.locator("body").innerText();
  //   expect(pageText).toContain(<title>);
  // `waitForLoadState("networkidle")` returns immediately if by chance no
  // request is running at the moment of the call — directly after `goto()`
  // that is the normal case, because the page only fetches its data after
  // hydration. After that `innerText()` reads **once**, and
  // `expect(string)` retries nothing. Measured: the page delivered the
  // shell before the first fetch ("A / U / Organisation / U / © 2026
  // ARCTOS"). The same kind of defect as the test defect in
  // `navigation.spec.ts` (Wave 6c §8.2). The expectation is unchanged; only
  // the reading now retries.
  await expect(page.locator("body")).toContainText(title, {
    timeout: 60_000,
  });

  // Step 6: the "RKM" tab shows the linked risk ──────────────────
  //
  // [Wave 8a] The page fetched its mappings with
  // `GET /api/v1/controls/:id/rcm` — an endpoint that does not exist
  // (measured: `404 GET /api/v1/controls/<uuid>/rcm`). `rcmRes.ok` was never
  // true, and the tab reported "No risk-control mappings found" even when a
  // `risk_control` row existed. Against the state before this wave, the two
  // following assertions fail.
  await page.getByRole("tab", { name: "RKM" }).click();
  await expect(
    page.getByRole("link", { name: new RegExp(riskTitle) }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByText("Keine Risiko-Kontroll-Zuordnungen gefunden"),
  ).toHaveCount(0);

  // And the proof of why the tab was empty.
  expect(
    rejectedCalls,
    "the control detail page issued rejected API calls",
  ).toEqual([]);
});
