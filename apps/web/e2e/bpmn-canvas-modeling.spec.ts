/**
 * OP-027 — The BPMN canvas, operated with the mouse.
 *
 * [WAVE-6C · 2026-09-07]
 *
 * Until now there was not a single E2E test anywhere in the tree that
 * actually TOUCHES the process editor's drawing canvas. `process-map`,
 * `process-portal` and `bpm-approval-pipeline` talk exclusively to the API or
 * check that a page loads; `apps/web/e2e/**` and `tests/e2e/**` contain not a
 * single interaction with `.djs-*`. That left the product's central claim —
 * "a human can draw a diagram here" — unproven.
 *
 * This test proves it, and does so along the path a human takes:
 *
 *   1. Click the palette, click the canvas → an element COMES INTO BEING
 *   2. Click the start event → context pad → "connect" → click the target
 *      → an edge COMES INTO BEING
 *   3. Click "Save" → a new version is saved
 *   4. The saved version is READ BACK through the API and must contain the
 *      task and the sequence flow — with exactly the identifiers the canvas
 *      assigned
 *
 * **Why step 4 is the real point.** A test that only checks that an extra
 * `<g class="djs-shape">` is in the DOM after the click is testing
 * diagram-js, not ARCTOS. Only the return path via
 * `GET /api/v1/processes/:id/versions` shows that the gesture went through
 * `saveXml() → POST /versions → parseBpmnXml → process_step` — that is,
 * through the part that is ours. The assertions are set accordingly: the
 * identifiers are READ from the DOM and FOUND AGAIN in the saved XML, not
 * merely checked for the presence of some task.
 *
 * **Why as `process_owner`.** `processes/[id]/page.tsx:416` sets
 * `canEdit = admin || process_owner`, and `readOnly = !canEdit` decides in
 * `bpmn-editor.tsx` whether a modeler is loaded at all instead of a viewer.
 * With the account from `db:seed:e2e-users` that is the productive role, not
 * an administrator to whom everything is open anyway.
 *
 * **Engine.** The default is `legacy` (bpmn-js) — `feature-flags.ts` says so
 * explicitly, and that is what a user gets today. The second test runs the
 * same gesture via `?engine=arctos` against the in-house implementation, so
 * that the switch-over (plan §5.4) does not go untested. Both engines render
 * on diagram-js, so the same DOM contract applies: `.djs-palette`
 * `[data-action=…]`, `.djs-element[data-element-id=…]`, `.djs-context-pad`.
 */
import { test, expect, type Page, type Locator } from "@playwright/test";
import { STORAGE_STATE_OWNER } from "./fixtures/storage";

/** Centre of an SVG node in page coordinates. */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  expect(box, "the element has no extent on screen").not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

/**
 * The identifiers of all shapes on the canvas, excluding the edges.
 * `data-element-id` is assigned by diagram-js (`ElementRegistry`), both
 * engines.
 */
async function shapeIds(page: Page): Promise<string[]> {
  return page.$$eval(".djs-element.djs-shape[data-element-id]", (nodes) =>
    nodes.map((n) => n.getAttribute("data-element-id") ?? ""),
  );
}

async function connectionIds(page: Page): Promise<string[]> {
  return page.$$eval(".djs-element.djs-connection[data-element-id]", (nodes) =>
    nodes.map((n) => n.getAttribute("data-element-id") ?? ""),
  );
}

/** The currently selected elements — diagram-js sets `.selected`. */
async function selectedIds(page: Page): Promise<string[]> {
  return page.$$eval(".djs-element.selected[data-element-id]", (nodes) =>
    nodes.map((n) => n.getAttribute("data-element-id") ?? ""),
  );
}

/**
 * Selects a shape with a mouse click on its centre.
 *
 * Why not `locator.click()`: Playwright's clickability check queries
 * `elementFromPoint` and, with the arctos engine, gets the root
 * `<svg data-element-id="Process_1">` back; it then considers the click
 * intercepted and waits until the timeout. A human clicks anyway, and that is
 * exactly what `page.mouse.click` does.
 *
 * Why a loop: dropping an element shifts the viewport — measured,
 * `StartEvent_1` moved from y=602 to y=309 in the process — and the shift does
 * not happen in the same render frame as the drop. That is why the coordinate
 * is re-determined BEFORE EVERY click. Three attempts, not arbitrarily many: a
 * canvas that does not select after three targeted clicks is broken and
 * should report that.
 */
async function clickShape(page: Page, elementId: string): Promise<void> {
  const shape = page.locator(`.djs-element[data-element-id="${elementId}"]`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const center = await centerOf(shape);
    await page.mouse.click(center.x, center.y);
    try {
      await expect
        .poll(async () => await selectedIds(page), { timeout: 3000 })
        .toEqual([elementId]);
      return;
    } catch {
      if (attempt === 3) break;
      await page.waitForTimeout(300);
    }
  }
  expect(
    await selectedIds(page),
    `three clicks on ${elementId} did not select it — the canvas ` +
      "accepts no selection",
  ).toEqual([elementId]);
}

/**
 * Creates an empty process and returns its id. On the server side the
 * process gets `EMPTY_BPMN_XML` (packages/shared/src/bpmn-parser.ts:290) — a
 * single `StartEvent_1`. That is exactly the starting point of a human who
 * wants to model a new process.
 */
async function createProcess(
  request: { post: (u: string, o: object) => Promise<any> },
  label: string,
): Promise<string> {
  const res = await request.post("/api/v1/processes", {
    data: {
      name: `e2e-canvas-${label}-${Date.now()}`,
      description: "OP-027: proof that the canvas can be operated.",
      level: 2,
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const id: string = (await res.json()).data.id;
  expect(id, "POST /api/v1/processes returned no id").toBeTruthy();
  return id;
}

/**
 * The gesture — the same for both engines except for one step.
 *
 * The one difference is not a weakness but a decision of the in-house
 * engine: `connect` in the context pad there starts **no drag operation**,
 * but a mode that cycles with `←`/`→` through the targets PERMITTED by the
 * rules and connects with `Enter` (`packages/bpmn/src/editor/ConnectMode.ts`,
 * header comment: "A drag operation cannot be reproduced without a pointing
 * device, and an editor in which you can create elements but not connect
 * them is not an editor"). The test therefore operates, per engine, the
 * gesture the engine offers — and for `arctos` additionally checks that a
 * target is marked as permitted at all.
 *
 * Returns the identifiers the canvas assigned, so that the caller can find
 * them again in the saved XML.
 */
async function drawTaskAndConnect(
  page: Page,
  engine: "legacy" | "arctos",
): Promise<{ taskId: string; flowId: string }> {
  const palette = page.locator(".djs-palette");
  await expect(
    palette,
    "no palette — the editor is not loaded in edit mode",
  ).toBeVisible({ timeout: 60000 });

  const startEvent = page.locator(
    '.djs-element[data-element-id="StartEvent_1"]',
  );
  await expect(
    startEvent,
    "the start event of the empty process is not on the canvas",
  ).toBeVisible();

  const shapesBefore = await shapeIds(page);
  expect(
    shapesBefore,
    "the empty process should start with exactly one shape",
  ).toContain("StartEvent_1");

  // ── 1. Place a task from the palette ────────────────────────────────────
  // diagram-js: a click on the entry starts `create` with `autoActivate`,
  // the next click on the canvas drops the element.
  const taskEntry = palette.locator('[data-action="create.task"]');
  await expect(
    taskEntry,
    "the palette has no entry 'create.task'",
  ).toBeVisible();
  await taskEntry.click();

  const start = await centerOf(startEvent);
  const dropX = start.x + 220;
  const dropY = start.y;
  await page.mouse.move(dropX, dropY);
  await page.mouse.click(dropX, dropY);

  await expect
    .poll(async () => (await shapeIds(page)).length, {
      message:
        "after a click on 'Task' and a click on the canvas no " +
        "additional shape appeared — the canvas accepts no input",
    })
    .toBeGreaterThan(shapesBefore.length);

  const shapesAfter = await shapeIds(page);
  const newShapes = shapesAfter.filter((id) => !shapesBefore.includes(id));
  expect(
    newShapes,
    `expected exactly one new shape, got: ${JSON.stringify(newShapes)}`,
  ).toHaveLength(1);
  const taskId = newShapes[0]!;

  // ── 2. Connect via the start event's context pad ────────────────────────
  //
  // Three subtleties, all measured rather than guessed:
  //
  //  * The click goes via the MOUSE COORDINATE, not via `locator.click()`.
  //    Playwright's clickability check queries `elementFromPoint` and, with
  //    the arctos engine, gets the root `<svg data-element-id="Process_1">`
  //    back; it then considers the click intercepted and waits until the
  //    timeout. A human clicks on the start event anyway, and that is exactly
  //    what `page.mouse.click` does.
  //
  //  * The coordinate is RE-DETERMINED. Dropping the task shifts the
  //    viewport: measured, `StartEvent_1` moved from y=602 to y=309 in the
  //    process. A coordinate remembered before the drop then points at empty
  //    canvas — the click then clears the selection instead of setting it.
  //
  //  * The context pad is ONE reused DOM node. Directly after the task is
  //    dropped it is still next to THAT task; whoever clicks `connect` at
  //    once connects the task to itself — measured in the first run of this
  //    test: `sourceRef="Activity_…" targetRef="Activity_…"`. That is why the
  //    wait is for the SELECTION (`.djs-element.selected`), not for the mere
  //    presence of a pad.
  const taskShape = page.locator(`.djs-element[data-element-id="${taskId}"]`);
  const connectionsBefore = await connectionIds(page);

  await clickShape(page, "StartEvent_1");

  const contextPad = page.locator(".djs-context-pad");
  await expect(
    contextPad,
    "the context pad does not appear when an element is selected",
  ).toBeVisible();

  const connectEntry = contextPad.locator('[data-action="connect"]');
  await expect(
    connectEntry,
    "the context pad has no action 'connect'",
  ).toBeVisible();
  await connectEntry.click();

  if (engine === "legacy") {
    // bpmn-js: a drag operation that a click on the target ends.
    const taskCenter = await centerOf(taskShape);
    await page.mouse.move(taskCenter.x, taskCenter.y);
    await page.mouse.click(taskCenter.x, taskCenter.y);
  } else {
    // arctos: target selection via the keyboard. First the task must be
    // offered as a permitted target at all — `ConnectMode` asks
    // `rules.allowed("connection.create", …)` for each target individually.
    // If it is not offered, that is not an operating error of the test but a
    // rule that forbids a valid BPMN edge.
    const candidate = page.locator(
      `.djs-element[data-element-id="${taskId}"].arctos-connect-candidate`,
    );
    await expect(
      candidate,
      "the task just placed is not offered as a permitted connection target " +
        "— `connection.create` rejects start event → task",
    ).toHaveCount(1, { timeout: 10000 });
    await page.keyboard.press("Enter");
  }

  await expect
    .poll(async () => (await connectionIds(page)).length, {
      message:
        "after 'connect' and a click on the task no edge " +
        "appeared — the canvas does not connect",
    })
    .toBeGreaterThan(connectionsBefore.length);

  const newFlows = (await connectionIds(page)).filter(
    (id) => !connectionsBefore.includes(id),
  );
  expect(newFlows, "expected exactly one new edge").toHaveLength(1);
  const flowId = newFlows[0]!;

  return { taskId, flowId };
}

/** Clicks "Save" and waits until the editor reports the change as saved. */
async function saveDiagram(page: Page): Promise<void> {
  // [OP-423] The toolbar label comes from bpmn.toolbar now; the suite runs
  // with locale de-DE.
  const saveButton = page.getByRole("button", {
    name: /^(Save|Saving|Speichern)/,
  });
  await expect(
    saveButton,
    "the save button is not enabled — `hasChanges` was not set by the " +
      "drawing gesture (commandStack.changed → onChanged)",
  ).toBeEnabled({ timeout: 20000 });
  await saveButton.click();

  // The success case is a message; the failure case is one as well —
  // that is why the wait is for the text, not merely for "some" message.
  await expect(
    // [OP-502] The toast comes from process.editor.versionSaved (de-DE).
    page.getByText("Version gespeichert", { exact: false }),
    "no 'Version gespeichert' message after the click on save",
  ).toBeVisible({ timeout: 30000 });
}

test.describe("OP-027 — BPMN canvas: place, connect, save", () => {
  test.use({ storageState: STORAGE_STATE_OWNER });

  test("legacy engine: place a task, connect it to the start, save — and find it again in the saved XML", async ({
    page,
    request,
  }) => {
    const processId = await createProcess(request, "legacy");

    await page.goto(`/processes/${processId}?tab=editor`);

    const { taskId, flowId } = await drawTaskAndConnect(page, "legacy");
    await saveDiagram(page);

    // ── 3. The return path: what was actually saved? ───────────────────────
    const versionsRes = await request.get(
      `/api/v1/processes/${processId}/versions`,
    );
    expect(versionsRes.ok(), await versionsRes.text()).toBeTruthy();
    const versions = (await versionsRes.json()).data as Array<{
      id: string;
      versionNumber: number;
    }>;
    expect(
      versions.length,
      "the click on save created no version",
    ).toBeGreaterThan(0);

    const latest = versions[0]!;
    const versionRes = await request.get(
      `/api/v1/processes/${processId}/versions/${latest.id}`,
    );
    expect(versionRes.ok(), await versionRes.text()).toBeTruthy();
    const xml: string = (await versionRes.json()).data.bpmnXml;

    expect(xml, "the saved version contains no BPMN XML").toBeTruthy();
    expect(
      xml,
      `the task ${taskId} created on the canvas is not in the ` +
        "saved XML — the gesture did not reach the database",
    ).toContain(taskId);
    expect(
      xml,
      `the edge ${flowId} drawn on the canvas is not in the ` + "saved XML",
    ).toContain(flowId);
    expect(xml, "the saved XML contains no task (<bpmn:task …>)").toMatch(
      /<bpmn:task\b/,
    );
    // The edge must point FROM the start event TO the new task. A sequence
    // flow with swapped ends would be visible on screen and wrong in the
    // model.
    const flowMatch = xml.match(
      new RegExp(`<bpmn:sequenceFlow[^>]*id="${flowId}"[^>]*>`),
    );
    expect(
      flowMatch,
      `no <bpmn:sequenceFlow id="${flowId}"> in the saved XML`,
    ).not.toBeNull();
    expect(flowMatch![0]).toContain('sourceRef="StartEvent_1"');
    expect(flowMatch![0]).toContain(`targetRef="${taskId}"`);

    // ── 4. And the part that turns the XML into domain data ────────────────
    // `POST /versions` runs `parseBpmnXml` and creates `process_step` rows.
    // Without this step the diagram would be a picture with no connection to
    // the RACM, controls and risks.
    const stepsRes = await request.get(`/api/v1/processes/${processId}/steps`);
    expect(stepsRes.ok(), await stepsRes.text()).toBeTruthy();
    const steps = (await stepsRes.json()).data as Array<{
      bpmnElementId?: string | null;
    }>;
    expect(
      steps.map((s) => s.bpmnElementId),
      `the drawn task ${taskId} was not derived as a process step ` +
        "— the diagram has no connection to the domain data",
    ).toContain(taskId);
  });

  test("arctos engine: the same gesture on the in-house implementation", async ({
    page,
    request,
  }) => {
    const processId = await createProcess(request, "arctos");

    // `?engine=arctos` is the route provided in `feature-flags.ts` for
    // switching on the in-house implementation without a deploy (evaluation
    // rank 2).
    await page.goto(`/processes/${processId}?tab=editor&engine=arctos`);

    const { taskId, flowId } = await drawTaskAndConnect(page, "arctos");
    await saveDiagram(page);

    const versionsRes = await request.get(
      `/api/v1/processes/${processId}/versions`,
    );
    expect(versionsRes.ok(), await versionsRes.text()).toBeTruthy();
    const versions = (await versionsRes.json()).data as Array<{ id: string }>;
    expect(
      versions.length,
      "the click on save created no version",
    ).toBeGreaterThan(0);

    const versionRes = await request.get(
      `/api/v1/processes/${processId}/versions/${versions[0]!.id}`,
    );
    expect(versionRes.ok(), await versionRes.text()).toBeTruthy();
    const xml: string = (await versionRes.json()).data.bpmnXml;
    expect(xml).toContain(taskId);
    expect(xml).toContain(flowId);
  });
});
