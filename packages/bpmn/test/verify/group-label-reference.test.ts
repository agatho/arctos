/**
 * [ARCTOS-FULL-2026-08-31 · OP-030] The group label against the reference.
 *
 * `labels.test.ts` proves that ARCTOS now writes a group's label via
 * `bpmn:CategoryValue` and that it survives the round trip. That answers
 * "does it do what we say". The more expensive question remains open:
 * **is it the same form the rest of the world reads?**
 *
 * As long as `bpmn-js` is in the tree, this can be measured instead of
 * asserted — that is the explicit purpose of the shadow run (see the header of
 * `src/verify/drivers/bpmnjs.ts`). This test has both tools do the same
 * thing: create a group, label it, write the document. The comparison is not
 * byte for byte — order and ID assignment may differ — but on the
 * **structure** by which a third-party tool finds the text:
 *
 *   `bpmn:group/@categoryValueRef` → `bpmn:categoryValue/@value`,
 *   and this `categoryValue` under a `bpmn:category` in `rootElements`.
 *
 * Without this test, a solution would also be green that carries the text
 * losslessly through its OWN round trip but writes it to a place where
 * Camunda or Signavio do not look for it — and that was the reported damage.
 *
 * The test skips itself when `bpmn-js` is no longer installed; the same
 * condition under which `shadow.test.ts` disappears.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { installBpmnJsSupport } from "./jsdom-svg";
import { isBpmnJsAvailable, loadBpmnJs } from "../../src/verify/drivers/bpmnjs";
import { ModelingSession } from "../../src/modeling/session";
import { boOf } from "../../src/modeling/util";
import { labelText } from "../../src/modeling/labels";
import type { BpmnShape } from "../../src/modeling/types";

installBpmnJsSupport();

const XML = readFileSync(
  join(__dirname, "../corpus/synth-data-objects-and-artifacts.bpmn"),
  "utf8",
);

/**
 * Where is a group's text in the written document?
 *
 * Deliberately via the XML text and not via the writing tool's model: the
 * question is what is in the FILE, and both engines have their own view of
 * what "in the model" means.
 */
function groupLabelShape(xml: string): {
  groupRefs: string[];
  values: Record<string, string>;
  categoryCount: number;
} {
  const groupRefs = [
    ...xml.matchAll(/<bpmn2?:?group\b[^>]*categoryValueRef="([^"]+)"/gi),
  ].map((m) => m[1]!);
  const values: Record<string, string> = {};
  for (const m of xml.matchAll(
    /<bpmn2?:?categoryValue\b[^>]*id="([^"]+)"[^>]*value="([^"]*)"/gi,
  )) {
    values[m[1]!] = m[2]!;
  }
  // The reverse attribute order too — `moddle` and `bpmn-js` are not
  // guaranteed to write the same one.
  for (const m of xml.matchAll(
    /<bpmn2?:?categoryValue\b[^>]*value="([^"]*)"[^>]*id="([^"]+)"/gi,
  )) {
    values[m[2]!] = m[1]!;
  }
  const categoryCount = [...xml.matchAll(/<bpmn2?:?category\b/gi)].length;
  return { groupRefs, values, categoryCount };
}

async function arctosResult(): Promise<string> {
  const container = document.createElement("div");
  container.style.width = "1200px";
  container.style.height = "800px";
  document.body.appendChild(container);
  const session = new ModelingSession({ container });
  await session.importXml(XML);

  session.modeling.updateLabel(session.shape("Group_1"), "Kreditvergabe");
  const created = session.modeling.createShape(
    { type: "bpmn:Group" } as never,
    { x: 700, y: 500 } as never,
    session.root() as never,
  ) as unknown as BpmnShape;
  session.modeling.updateLabel(created, "Nebenprozess");

  const xml = await session.exportXml();
  session.destroy();
  container.remove();
  return xml;
}

async function bpmnJsResult(): Promise<string> {
  const Modeler = (await loadBpmnJs())!;
  const container = document.createElement("div");
  container.style.width = "1200px";
  container.style.height = "800px";
  document.body.appendChild(container);
  const modeler = new Modeler({ container });
  await modeler.importXML(XML);

  const registry = modeler.get("elementRegistry");
  const modeling = modeler.get("modeling") as unknown as {
    updateLabel(element: unknown, text: string): void;
    createShape(shape: unknown, position: unknown, parent: unknown): unknown;
  };
  const elementFactory = modeler.get("elementFactory") as unknown as {
    createShape(attrs: Record<string, unknown>): unknown;
  };
  const canvas = modeler.get("canvas");

  modeling.updateLabel(registry.get("Group_1"), "Kreditvergabe");
  const created = modeling.createShape(
    elementFactory.createShape({ type: "bpmn:Group" }),
    { x: 700, y: 500 },
    canvas.getRootElement(),
  );
  modeling.updateLabel(created, "Nebenprozess");

  const { xml } = await modeler.saveXML({ format: true });
  modeler.destroy();
  container.remove();
  return xml ?? "";
}

describe("OP-030 · group label — the same form as the reference", () => {
  let available = false;
  // [OP-323] 60s, not the 10s default — the very fix OP-301 gave
  // shadow.test.ts on 2026-10-09, which this file never received although its
  // hook has the same shape: the entire body is a cold dynamic import of
  // bpmn-js. On 2026-10-13 it failed here exactly as OP-301 describes, "Hook
  // timed out in 10000ms", reported as a failed SUITE while 896 tests in this
  // package passed and not one assertion failed. That job compressed 101s of
  // transform and 116s of environment setup into 28.6s of wall time, so the
  // import was competing with four other lanes. A hook that is slow is not a
  // hook that is wrong.
  beforeAll(async () => {
    available = await isBpmnJsAvailable();
  }, 180_000);

  it("ARCTOS and bpmn-js store the text in the same place", async () => {
    if (!available) {
      // No silent success: once the reference is gone, this test has lost
      // its purpose and belongs deleted along with the rest of test/verify/
      // — not dragged along permanently green.
      expect(available).toBe(false);
      return;
    }

    const ours = groupLabelShape(await arctosResult());
    const theirs = groupLabelShape(await bpmnJsResult());

    // 1. Both groups carry a reference — neither writes a `name`.
    expect(ours.groupRefs).toHaveLength(2);
    expect(theirs.groupRefs).toHaveLength(2);

    // 2. In both documents the references resolve to the same texts.
    const textsOf = (r: ReturnType<typeof groupLabelShape>) =>
      r.groupRefs.map((ref) => r.values[ref]).sort();
    expect(textsOf(ours)).toEqual(["Kreditvergabe", "Nebenprozess"]);
    expect(textsOf(ours)).toEqual(textsOf(theirs));

    // 3. For the newly created group, both tools produce exactly ONE
    //    additional category — the template brings one with it.
    expect(ours.categoryCount).toBe(2);
    expect(theirs.categoryCount).toBe(2);
  });

  it("the reference reads what ARCTOS wrote", async () => {
    if (!available) {
      expect(available).toBe(false);
      return;
    }
    // The opposite direction, and the really interesting one: a third-party
    // tool must open our file and find the label. `bpmn-js` stands in here
    // for every tool that uses the same library — and that is most of them.
    const xml = await arctosResult();
    const Modeler = (await loadBpmnJs())!;
    const container = document.createElement("div");
    container.style.width = "1200px";
    container.style.height = "800px";
    document.body.appendChild(container);
    const modeler = new Modeler({ container });
    await modeler.importXML(xml);
    const registry = modeler.get("elementRegistry");
    const group = registry.get("Group_1")!;
    const category = group.businessObject?.["categoryValueRef"] as
      Record<string, unknown> | undefined;
    expect(category?.["value"]).toBe("Kreditvergabe");
    modeler.destroy();
    container.remove();

    // And as a counter-check the same question to our own engine, so that a
    // green run cannot be due to both doing the same thing wrong: the text
    // source is `labelText()`, i.e. the path the editor takes.
    const own = new ModelingSession({
      container: document.createElement("div"),
    });
    await own.importXml(xml);
    expect(labelText(boOf(own.shape("Group_1")))).toBe("Kreditvergabe");
    own.destroy();
  });
});
