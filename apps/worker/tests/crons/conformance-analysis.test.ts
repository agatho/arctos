// [ARCTOS-FULL-2026-08-31 · OP-014] The conformance analysis.
//
// The job's header comment claims a figure: "Measured against the test
// fixture (3 traces: 1→3, 1→2→3, 1→X→3), the rate drops from 66.67 % to
// 33.33 %." This file IS that test fixture. A figure that ends up in an audit
// report must not exist only in a comment.
//
// Why this is a separate test and not a database test: `analyseTraces` is
// pure computation on two lists — modelled steps and observed traces. Until
// OP-014 it sat as a loop in the middle of the database pass, so this job's
// statement could only be checked against a populated database. Extracted,
// it is fully checkable in milliseconds.

import { describe, it, expect } from "vitest";
import {
  analyseTraces,
  type ModelledStep,
  type ObservedTrace,
} from "../../src/crons/process-mining-conformance";

/** Three modelled steps in a chain: 1 → 2 → 3. */
const CHAIN: ModelledStep[] = [
  { name: "Antrag erfassen", bpmnElementId: "Task_1", sequenceOrder: 1 },
  { name: "Antrag prüfen", bpmnElementId: "Task_2", sequenceOrder: 2 },
  { name: "Antrag bescheiden", bpmnElementId: "Task_3", sequenceOrder: 3 },
];

const trace = (id: string, ...activities: string[]): ObservedTrace => ({
  case_id: id,
  activities,
});

describe("analyseTraces — the test fixture from the header comment", () => {
  const traces = [
    // 1 → 3: skips the modelled step 2.
    trace("c1", "Antrag erfassen", "Antrag bescheiden"),
    // 1 → 2 → 3: follows the model.
    trace("c2", "Antrag erfassen", "Antrag prüfen", "Antrag bescheiden"),
    // 1 → X → 3: X is not modelled at all.
    trace("c3", "Antrag erfassen", "Rückfrage stellen", "Antrag bescheiden"),
  ];

  it("reports 33.33 % — exactly the figure the comment states", () => {
    const r = analyseTraces(CHAIN, traces);
    expect(r.totalTraces).toBe(3);
    expect(r.conformantTraces).toBe(1);
    expect(r.score).toBe(33.33);
  });

  it("would have reported 66.67 % without the order check", () => {
    // The OLD notion, rebuilt here: conformant = every activity hits a
    // modelled step. It is the reason OP-014 narrowed the notion — a trace
    // that skips step 2 was "fully conformant" and thus sat above a list of
    // its own deviations.
    const names = new Set(CHAIN.map((s) => s.name!.toLowerCase()));
    const oldConformant = traces.filter((t) =>
      t.activities.every((a) => names.has(a.toLowerCase())),
    ).length;
    expect(Math.round((oldConformant / traces.length) * 10000) / 100).toBe(
      66.67,
    );
  });

  it("reports the jump 1 → 3 as an edge pair, not as a node", () => {
    const r = analyseTraces(CHAIN, traces);
    expect(r.deviationEdges).toEqual([
      {
        fromElementId: "Task_1",
        toElementId: "Task_3",
        frequency: 1,
        share: 1,
      },
    ]);
  });

  it("reports the unmodelled activity as a fitness gap, not as an edge", () => {
    const r = analyseTraces(CHAIN, traces);
    expect(r.fitnessGaps).toHaveLength(1);
    expect(r.fitnessGaps[0]).toMatchObject({
      activity: "Rückfrage stellen",
      type: "unexpected",
      frequency: 1,
    });
    // If one end is not modelled at all, there is no drawable edge pair.
    // That is exactly why c3 produces NO additional edge.
    expect(r.deviationEdges.some((e) => e.fromElementId === "Task_3")).toBe(
      false,
    );
  });
});

describe("analyseTraces — the edge cases", () => {
  it("reports 0 % instead of NaN when there is no trace", () => {
    const r = analyseTraces(CHAIN, []);
    expect(r.score).toBe(0);
    expect(r.totalTraces).toBe(0);
    expect(r.fitnessGaps).toEqual([]);
    expect(r.deviationEdges).toEqual([]);
  });

  it("reports 100 % when every trace follows the model", () => {
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Antrag prüfen", "Antrag bescheiden"),
      trace("c2", "Antrag erfassen", "Antrag prüfen"),
    ]);
    expect(r.score).toBe(100);
    expect(r.deviationEdges).toEqual([]);
  });

  it("compares activity names case-insensitively", () => {
    // The event import gets its names from external systems; a difference
    // in spelling is not a process deviation.
    const r = analyseTraces(CHAIN, [
      trace("c1", "ANTRAG ERFASSEN", "antrag prüfen", "Antrag Bescheiden"),
    ]);
    expect(r.score).toBe(100);
    expect(r.fitnessGaps).toEqual([]);
  });

  it("counts a repetition as a loop without turning it into an edge", () => {
    const r = analyseTraces(CHAIN, [
      trace(
        "c1",
        "Antrag erfassen",
        "Antrag prüfen",
        "Antrag erfassen",
        "Antrag prüfen",
        "Antrag bescheiden",
      ),
    ]);
    expect(r.reworkLoops).toEqual([
      { activity: "Antrag erfassen", repeatOccurrences: 1 },
      { activity: "Antrag prüfen", repeatOccurrences: 1 },
    ]);
    // 2 → 1 is a jump back: in the model they are not adjacent in this
    // direction, so this IS a deviation edge.
    expect(
      r.deviationEdges.some(
        (e) => e.fromElementId === "Task_2" && e.toElementId === "Task_1",
      ),
    ).toBe(true);
  });

  it("does not count an immediate repetition as a transition", () => {
    // `vorher !== a` — the same step twice in a row is not an edge between
    // two elements.
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Antrag erfassen", "Antrag prüfen"),
    ]);
    expect(r.deviationEdges).toEqual([]);
    expect(r.score).toBe(100);
  });

  it("creates no edge when a step has no BPMN identifier", () => {
    // Without an identifier the edge could not be drawn in the diagram. An
    // edge with an invented endpoint would be worse than none.
    const withoutIdentifier: ModelledStep[] = [
      { name: "Antrag erfassen", bpmnElementId: null, sequenceOrder: 1 },
      { name: "Antrag prüfen", bpmnElementId: "Task_2", sequenceOrder: 2 },
      { name: "Antrag bescheiden", bpmnElementId: "Task_3", sequenceOrder: 3 },
    ];
    const r = analyseTraces(withoutIdentifier, [
      trace("c1", "Antrag erfassen", "Antrag bescheiden"),
    ]);
    expect(r.deviationEdges).toEqual([]);
    // And the trace then also counts as conformant — the deviation cannot
    // be established, so it is not claimed.
    expect(r.score).toBe(100);
  });

  it("tolerates a step without a name without listing it as an empty activity", () => {
    const withGap: ModelledStep[] = [
      ...CHAIN,
      { name: null, bpmnElementId: "Task_4", sequenceOrder: 4 },
    ];
    const r = analyseTraces(withGap, [
      trace("c1", "Antrag erfassen", "Antrag prüfen"),
    ]);
    expect(r.score).toBe(100);
    expect(r.fitnessGaps).toEqual([]);
  });

  it("distributes the share across all deviation edges and sums to 1", () => {
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Antrag bescheiden"),
      trace("c2", "Antrag erfassen", "Antrag bescheiden"),
      trace("c3", "Antrag bescheiden", "Antrag erfassen"),
    ]);
    const sum = r.deviationEdges.reduce((a, e) => a + e.share, 0);
    expect(sum).toBeCloseTo(1, 4);
    // The more frequent edge comes first.
    expect(r.deviationEdges[0]!.frequency).toBe(2);
  });

  it("states the share of fitness gaps among the observed events", () => {
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Fremdschritt", "Antrag prüfen"),
    ]);
    expect(r.observedEvents).toBe(3);
    expect(r.fitnessGaps[0]!.percentage).toBe(33.33);
  });
});

/* ------------------------------------------------------------------ *
 * [ARCTOS-FULL-2026-08-31 · OP-012] Edge metrics
 * ------------------------------------------------------------------ */

describe("analyseTraces — observed transitions (OP-012)", () => {
  it("ALSO counts the transitions that conform to the model", () => {
    // The deviation counter (OP-014) only carries what the model does not
    // connect. An edge frequency needs the others as well — otherwise every
    // edge that was followed would have frequency zero, and the stroke width
    // in the diagram would say the opposite of reality.
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Antrag prüfen", "Antrag bescheiden"),
      trace("c2", "Antrag erfassen", "Antrag prüfen", "Antrag bescheiden"),
    ]);
    const t12 = r.transitions.find(
      (t) => t.fromElementId === "Task_1" && t.toElementId === "Task_2",
    );
    expect(t12?.frequency).toBe(2);
    expect(t12?.isModelled).toBe(true);
    expect(r.deviationEdges).toHaveLength(0);
  });

  it("computes the branching rate over the outgoing edges of the same node", () => {
    // Three cases from Task_1: twice to Task_2, once to Task_3.
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Antrag prüfen"),
      trace("c2", "Antrag erfassen", "Antrag prüfen"),
      trace("c3", "Antrag erfassen", "Antrag bescheiden"),
    ]);
    const fromTask1 = r.transitions.filter((t) => t.fromElementId === "Task_1");
    const sum = fromTask1.reduce((a, t) => a + t.probability, 0);
    // The rates from one node sum to 1 — that is the assertion by which
    // you can tell that the denominator is right.
    expect(Math.round(sum * 100000) / 100000).toBe(1);
    expect(
      fromTask1.find((t) => t.toElementId === "Task_2")?.probability,
    ).toBeCloseTo(2 / 3, 5);
  });

  it("lists a deviating transition as observed AND as a deviation", () => {
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Antrag bescheiden"),
    ]);
    const t13 = r.transitions.find(
      (t) => t.fromElementId === "Task_1" && t.toElementId === "Task_3",
    );
    expect(t13?.frequency).toBe(1);
    expect(t13?.isModelled).toBe(false);
    expect(r.deviationEdges).toHaveLength(1);
  });

  it("creates no transition when one end is not modelled", () => {
    // A transition with one end that does not appear in the diagram at all
    // cannot be drawn. It is a fitness gap, not an edge.
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Rückfrage stellen"),
    ]);
    expect(r.transitions).toHaveLength(0);
    expect(r.fitnessGaps.map((g) => g.activity)).toEqual(["Rückfrage stellen"]);
  });

  it("does not count the same step twice in a row as a transition", () => {
    const r = analyseTraces(CHAIN, [
      trace("c1", "Antrag erfassen", "Antrag erfassen", "Antrag prüfen"),
    ]);
    expect(
      r.transitions.filter((t) => t.fromElementId === t.toElementId),
    ).toHaveLength(0);
    expect(
      r.transitions.find((t) => t.toElementId === "Task_2")?.frequency,
    ).toBe(1);
  });

  it("is order-stable — same traces, same list", () => {
    // Otherwise the stroke width in the diagram would depend on the order in
    // which the database returns the cases.
    const traces = [
      trace("c1", "Antrag erfassen", "Antrag prüfen"),
      trace("c2", "Antrag erfassen", "Antrag bescheiden"),
    ];
    const a = analyseTraces(CHAIN, traces);
    const b = analyseTraces(CHAIN, [...traces].reverse());
    expect(JSON.stringify(a.transitions)).toBe(JSON.stringify(b.transitions));
  });

  it("returns an empty list instead of a zero rate when there are no traces", () => {
    expect(analyseTraces(CHAIN, []).transitions).toEqual([]);
  });
});
