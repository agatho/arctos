import { test, expect } from "@playwright/test";
import { login } from "../fixtures/auth";

// W22-C1-03: Finding-Create form validation. Required fields per
// createFindingSchema: title, severity. (source defaults to control_test.)

test("W22-C1-03: Finding-Create UI form — required validation + happy path + persistence", async ({
  page,
}) => {
  await login(page);
  await page.goto("/findings");
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => {});

  // Step 1+2: empty submit → 422
  const emptySubmit = await page.evaluate(async () => {
    const r = await fetch("/api/v1/findings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return { status: r.status };
  });
  expect(emptySubmit.status).toBe(422);

  // Step 3: happy-path submit
  const title = `E2E-N3-${Date.now().toString().slice(-7)}`;
  const created = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/findings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: t,
        severity: "minor_nonconformity",
        source: "audit",
      }),
    });
    return { status: r.status, body: await r.json() };
  }, title);
  expect(created.status).toBe(201);
  expect(created.body?.data?.id).toBeTruthy();
  const findingId = created.body.data.id as string;

  // Step 4a: invalid enum
  const badEnum = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/findings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `${t}-bad`,
        severity: "not_a_real_severity",
        source: "audit",
      }),
    });
    return { status: r.status };
  }, title);
  expect(badEnum.status).toBe(422);

  // Step 4b: status field is strict-rejected (Wave-19-P1-01 contract)
  const statusReject = await page.evaluate(async (t) => {
    const r = await fetch("/api/v1/findings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `${t}-status`,
        severity: "minor_nonconformity",
        source: "audit",
        status: "open",
      }),
    });
    return { status: r.status, body: await r.json() };
  }, title);
  expect(statusReject.status).toBe(422);
  expect(statusReject.body.rejectedFields).toContain("status");

  // Step 5: persistence
  //
  // [E2E-TRIAGE-2026-09-02] Was `/findings/${findingId}`. There is no
  // `findings/[id]` route — `app/(dashboard)/findings/` holds the list page and
  // nothing else — so this navigated to the 404 page and the assertion below
  // reported `expected "E2E-N3-…", received "404·"`, i.e. a wrong URL in the
  // spec reported as a persistence failure. The finding detail view lives at
  // `app/(dashboard)/controls/findings/[id]/page.tsx`, which is where the list
  // links to. The assertion itself is unchanged and is still the real check:
  // the title the form just created has to be readable on the detail page.
  await page.goto(`/controls/findings/${findingId}`);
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
  expect(
    new URL(page.url()).pathname,
    "navigation did not land on the finding detail route",
  ).toBe(`/controls/findings/${findingId}`);
  await expect(page.locator("body")).toContainText(title, {
    timeout: 60_000,
  });
});
