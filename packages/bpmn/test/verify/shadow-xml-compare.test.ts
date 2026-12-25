/**
 * [ARCTOS-FULL-2026-08-31 · OP-163] The XML comparison of the shadow compare —
 * and the proof that the class `both-lossy` CAN occur at all.
 *
 * The finding. `shadowCompare` compares the exported documents only when
 * `compareXml === true` is set. No caller did that. Since `lossySignatures()`
 * produces exclusively `xml/…` signatures and `classify` assigns the verdict
 * `both-lossy` solely via that set, the verdict could not be assigned: the
 * zero in the report did not mean "bpmn-moddle loses nothing" but "nothing is
 * measured at this level".
 *
 * This file pins down both halves of the repair:
 *
 *   1. the XML comparison is ON by default and filters out the drawing level
 *      (DI/DC), which `compareSnapshots` compares with tolerances anyway;
 *   2. `lossySignatures()` counts only what is really missing — not what the
 *      LCS diff reports twice because of a sort shift;
 *   3. a divergence whose signature is in the loss set really is classified
 *      as `both-lossy`. End to end, through `shadowCompare`, not through a
 *      call of the internal function.
 *
 * The drivers are stubs. Here that is not a substitute but the instrument: to
 * show that a particular divergence class finds its way through the
 * classification, one has to be able to produce that divergence — and with
 * two real engines it could only be observed, not produced.
 */

import { describe, expect, it } from "vitest";
import type { ModelingDriver, OperationResult } from "../../src/verify/driver";
import type { CandidateKind } from "../../src/verify/operations";
import {
  isDiagramInterchange,
  lossySignatures,
  shadowCompare,
  summarize,
} from "../../src/verify/shadow";
import { editableBases } from "./bases";

/** A driver that returns exactly the document it is given. */
class FixedDriver implements ModelingDriver {
  constructor(
    readonly name: string,
    private readonly xml: string,
  ) {}
  async load(): Promise<void> {}
  candidates(_kind: CandidateKind): readonly string[] {
    return [];
  }
  async apply(): Promise<OperationResult> {
    return { outcome: "rejected", resolved: [] };
  }
  async exportXml(): Promise<string> {
    return this.xml;
  }
  liveDefinitions(): undefined {
    return undefined;
  }
  destroy(): void {}
}

/**
 * Smallest possible document with an attribute that bpmn-moddle loses on
 * plain reading and writing. `isCollection="false"` is the property's default
 * value; moddle does not write default values back. Measured on 2026-09-03
 * over the corpus: the same cause lies behind all 13 signatures of the loss
 * set (`cancelActivity`, `instantiate`, `eventGatewayType`, `isSequential`,
 * `expressionLanguage`, `typeLanguage` — plus comments and processing
 * instructions).
 */
const BASE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  id="Defs_OP163" targetNamespace="http://arctos.invalid/op163">
  <bpmn:process id="Process_OP163" isExecutable="false">
    <bpmn:startEvent id="Start_1"/>
    <bpmn:dataObject id="Data_1" name="Beleg" isCollection="false"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_OP163">
      <bpmndi:BPMNShape id="Shape_Start_1" bpmnElement="Start_1">
        <dc:Bounds x="100" y="100" width="36" height="36"/>
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

/** The same document, but without the attribute that moddle loses anyway. */
const WITHOUT_IS_COLLECTION = BASE_XML.replace(' isCollection="false"', "");

/** The same document with a pure geometry deviation (2 px). */
const SHIFTED_BOUNDS = BASE_XML.replace('x="100" y="100"', 'x="102" y="100"');

describe("OP-163 · the loss set counts only what is really missing", () => {
  it("reports exactly the one lost property for the test document", async () => {
    const lossy = [...(await lossySignatures(BASE_XML))];
    expect(lossy).toEqual([
      "xml/{http://www.omg.org/spec/BPMN/20100524/MODEL}dataObject/isCollection",
    ]);
  });

  // The measurement on which the old version failed. `diffCanonical` sorts
  // siblings; if ONE attribute disappears, the sort key of its element
  // changes and the whole block moves — the diff reports it as "removed"
  // plus "added". On `synth-boundary-events` one lost attribute thus turned
  // into 23 diff lines and 12 signatures, among them `outgoing/<outgoing>`.
  // Since a signature is deliberately content-free, it then matched EVERY
  // outgoing difference of any other document and would have claimed there
  // "bpmn-moddle loses that anyway" where bpmn-moddle loses nothing.
  it("does not count a moved line as a loss (synth-boundary-events)", async () => {
    const base = editableBases().find(
      (e) => e.name === "synth-boundary-events",
    );
    expect(
      base,
      "corpus document synth-boundary-events is missing",
    ).toBeDefined();
    const lossy = [...(await lossySignatures(base!.xml))];
    expect(lossy).toEqual([
      "xml/{http://www.omg.org/spec/BPMN/20100524/MODEL}boundaryEvent/cancelActivity",
    ]);
  });
});

describe("OP-163 · the XML comparison is on and filters the drawing layer", () => {
  it("recognises the DI/DC namespaces as the drawing layer", () => {
    expect(
      isDiagramInterchange(
        "{http://www.omg.org/spec/DD/20100524/DC}Bounds",
        '@x="435"',
      ),
    ).toBe(true);
    expect(
      isDiagramInterchange(
        "{http://www.omg.org/spec/BPMN/20100524/MODEL}dataObject",
        '@isCollection="false"',
      ),
    ).toBe(false);
  });

  it("does NOT report a pure geometry difference as an XML divergence", async () => {
    // It belongs to `compareSnapshots` — with tolerance there. Reported
    // twice, once of them without tolerance, would be worse than reported
    // once.
    const result = await shadowCompare({
      baseXml: BASE_XML,
      ops: [],
      ours: new FixedDriver("arctos", BASE_XML),
      reference: new FixedDriver("bpmn-js", SHIFTED_BOUNDS),
    });
    expect(result.divergences.filter((d) => d.kind === "xml")).toEqual([]);
  });

  it("reports a semantic difference WITHOUT the switch set", async () => {
    // The core of OP-163: the comparison must run without a caller having to
    // think of it. Before, `compareXml === true` was required, and no caller
    // set it.
    const result = await shadowCompare({
      baseXml: BASE_XML,
      ops: [],
      ours: new FixedDriver("arctos", BASE_XML),
      reference: new FixedDriver("bpmn-js", WITHOUT_IS_COLLECTION),
    });
    expect(
      result.divergences.some((d) => d.kind === "xml"),
      "without the XML comparison the semantic layer stays unchecked",
    ).toBe(true);
  });
});

describe("OP-163 · both-lossy can occur", () => {
  it("assigns the verdict for a divergence from the loss set", async () => {
    const result = await shadowCompare({
      baseXml: BASE_XML,
      ops: [],
      ours: new FixedDriver("arctos", BASE_XML),
      reference: new FixedDriver("bpmn-js", WITHOUT_IS_COLLECTION),
    });

    const bothLossy = result.divergences.filter(
      (d) => d.verdict === "both-lossy",
    );
    expect(
      bothLossy.length,
      "the class both-lossy must be reachable — that is exactly what OP-163 was",
    ).toBeGreaterThan(0);
    expect(bothLossy.map((d) => d.signature)).toContain(
      "xml/{http://www.omg.org/spec/BPMN/20100524/MODEL}dataObject/isCollection",
    );
    expect(summarize(result.divergences)["both-lossy"]).toBe(bothLossy.length);
  });

  // The counter-check, and at the same time the reproduction of the finding:
  // with the XML comparison switched off — the state before this wave — the
  // class stays empty, although the same two documents carry the same
  // difference.
  it("stays empty with the XML comparison switched off — the state before OP-163", async () => {
    const result = await shadowCompare({
      baseXml: BASE_XML,
      ops: [],
      ours: new FixedDriver("arctos", BASE_XML),
      reference: new FixedDriver("bpmn-js", WITHOUT_IS_COLLECTION),
      compareXml: false,
    });
    expect(
      result.divergences.filter((d) => d.verdict === "both-lossy"),
    ).toEqual([]);
    expect(summarize(result.divergences)["both-lossy"]).toBeUndefined();
  });
});
