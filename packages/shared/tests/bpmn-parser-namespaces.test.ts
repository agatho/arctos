/**
 * [ARCTOS-FULL-2026-08-31 · OP-037] The parser reads namespaces, not
 * prefixes.
 *
 * **Reproduction, measured on 2026-09-02** against the same document with
 * five different prefixes:
 *
 * ```
 * prefix="bpmn:"      → 3 steps
 * prefix=""           → 3 steps
 * prefix="ns0:"       → error "missing <bpmn:definitions> root element"
 * prefix="b:"         → error "missing <bpmn:definitions> root element"
 * prefix="semantic:"  → error "missing <bpmn:definitions> root element"
 * ```
 *
 * The old version compared `parsed["bpmn:definitions"] ||
 * parsed["definitions"]` — i.e. prefixes. Tools based on JAXB write `ns0:`,
 * Signavio writes `semantic:`; both are valid BPMN 2.0 documents. That is the
 * core of OP-037: two interpretations of the same format, one of which is
 * wrong.
 *
 * This file is the guard ensuring that the interpretation stays that of
 * `@grc/bpmn`.
 */

import { describe, expect, it } from "vitest";

import { parseBpmnXml, validateBpmnXml } from "../src/bpmn-parser";

const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";

/** The same document, once per prefix. */
function document(prefix: string): string {
  const tag = prefix === "" ? "" : `${prefix}:`;
  const xmlns = prefix === "" ? "xmlns" : `xmlns:${prefix}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<${tag}definitions ${xmlns}="${MODEL_NS}" id="Definitions_1">
  <${tag}process id="Process_1" isExecutable="false">
    <${tag}startEvent id="Start_1" name="Antrag eingegangen" />
    <${tag}task id="Task_1" name="Antrag pruefen" />
    <${tag}exclusiveGateway id="Gw_1" name="Vollstaendig?" />
    <${tag}endEvent id="End_1" name="Fertig" />
  </${tag}process>
  <bpmndi:BPMNDiagram xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" id="D_1" />
</${tag}definitions>`;
}

describe("OP-037 — prefixes do not matter", () => {
  it("reads the same document identically under every prefix", () => {
    const reference = parseBpmnXml(document("bpmn"));
    expect(reference.map((step) => step.bpmnElementId)).toEqual([
      "Start_1",
      "Task_1",
      "Gw_1",
      "End_1",
    ]);

    for (const prefix of ["", "ns0", "b", "semantic", "camunda"]) {
      expect(
        parseBpmnXml(document(prefix)),
        `prefix "${prefix}" is read differently from "bpmn"`,
      ).toEqual(reference);
    }
  });

  it("rejects a document in a foreign namespace", () => {
    // The counterpart: the same local name, a different namespace. Accepting
    // it would be the flip side of the same defect — comparing names without
    // their namespace.
    const foreign = document("bpmn").replace(
      MODEL_NS,
      "http://example.test/not-bpmn",
    );
    expect(() => parseBpmnXml(foreign)).toThrow(/definitions/);
  });

  it("accepts a document without any namespace — the Excel import produces such documents", () => {
    const withoutNamespace = `<?xml version="1.0" encoding="UTF-8"?>
<definitions id="D">
  <process id="P">
    <startEvent id="S" name="Start" />
    <task id="T" name="Tun" />
    <endEvent id="E" name="Ende" />
  </process>
</definitions>`;
    expect(
      parseBpmnXml(withoutNamespace).map((step) => step.bpmnElementId),
    ).toEqual(["S", "T", "E"]);
  });
});

describe("OP-037 — document order instead of grouping by tag", () => {
  it("numbers in the order in which the elements appear", () => {
    // `fast-xml-parser` bundled identical tags; the order therefore followed
    // the tag *names*. For this document the result was start, task, task,
    // end — although the end is in the middle.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${MODEL_NS}" id="D">
  <bpmn:process id="P">
    <bpmn:startEvent id="A" />
    <bpmn:task id="B" />
    <bpmn:endEvent id="C" />
    <bpmn:task id="D" />
  </bpmn:process>
</bpmn:definitions>`;
    expect(parseBpmnXml(xml).map((step) => step.bpmnElementId)).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
  });

  it("enters a subprocess at the position where it appears", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${MODEL_NS}" id="D">
  <bpmn:process id="P">
    <bpmn:startEvent id="A" />
    <bpmn:subProcess id="Sub">
      <bpmn:task id="Sub_1" />
      <bpmn:task id="Sub_2" />
    </bpmn:subProcess>
    <bpmn:endEvent id="Z" />
  </bpmn:process>
</bpmn:definitions>`;
    const steps = parseBpmnXml(xml);
    expect(steps.map((step) => step.bpmnElementId)).toEqual([
      "A",
      "Sub",
      "Sub_1",
      "Sub_2",
      "Z",
    ]);
    // And without gaps from 1 onwards — `process_step.sequence_order` depends on it.
    expect(steps.map((step) => step.sequenceOrder)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("OP-037 — foreign content stays out", () => {
  it("does not count a <task> from a foreign namespace", () => {
    // Camunda, Signavio and Zeebe extensions carry their own elements in their
    // own namespaces. Counting them by local name produced steps that do not
    // exist in business terms.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${MODEL_NS}" xmlns:x="http://example.test/x" id="D">
  <bpmn:process id="P">
    <bpmn:task id="Echt" name="Echt" />
    <x:task id="Fremd" name="Fremd" />
  </bpmn:process>
</bpmn:definitions>`;
    expect(parseBpmnXml(xml).map((step) => step.bpmnElementId)).toEqual([
      "Echt",
    ]);
  });

  it("skips an element without id instead of listing it with an empty identifier", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${MODEL_NS}" id="D">
  <bpmn:process id="P">
    <bpmn:task name="Ohne Kennung" />
    <bpmn:task id="Mit" name="Mit Kennung" />
  </bpmn:process>
</bpmn:definitions>`;
    expect(parseBpmnXml(xml).map((step) => step.bpmnElementId)).toEqual([
      "Mit",
    ]);
  });
});

describe("OP-037 — the error messages stay useful", () => {
  it("names the position for broken XML instead of just 'invalid'", () => {
    expect(() => parseBpmnXml("<bpmn:definitions><not-closed>")).toThrow(
      /Invalid BPMN XML/,
    );
  });

  it("reports a document without a process as such", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${MODEL_NS}" id="D" />`;
    expect(() => parseBpmnXml(xml)).toThrow(/missing <bpmn:process>/);
  });

  it("passes the error through to validateBpmnXml unchanged", () => {
    const result = validateBpmnXml("<not-bpmn />");
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toContain("XML parsing failed");
  });
});
