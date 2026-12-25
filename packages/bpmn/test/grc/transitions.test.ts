/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-012] Edge metrics from the event log.
 *
 * `MISSING_TODAY` listed `edges` with the rationale that frequency per edge
 * needs a mapping to transitions. That now exists
 * (`process_event_transition_map`, migration 0476) — as a **node pair**,
 * because edge identifiers are in no table of the schema. This file checks
 * the resolution: pairs become edges, and where that is not unambiguous,
 * nothing happens rather than something wrong.
 */

import { describe, expect, it } from "vitest";

import { resolveTransitions } from "../../src/grc/analysis";
import { buildGrcGraph } from "../../src/grc/graph";
import { buildOverlayModel } from "../../src/grc/engine";
import { viewById } from "../../src/grc/views";
import type { Scene } from "../../src/draw/scene";
import { largeProcessData } from "./fixtures";
import { corpusScene } from "./helpers";

/** Two nodes, two connections between them — the ambiguous case. */
function duplicateConnection(): Scene {
  return {
    id: "s",
    shapes: [
      { id: "A", type: "bpmn:Task", x: 0, y: 0, width: 100, height: 80 },
      { id: "B", type: "bpmn:Task", x: 200, y: 0, width: 100, height: 80 },
    ],
    connections: [
      {
        id: "F1",
        type: "bpmn:SequenceFlow",
        waypoints: [
          { x: 100, y: 40 },
          { x: 200, y: 40 },
        ],
        source: { id: "A" },
        target: { id: "B" },
      },
      {
        id: "F2",
        type: "bpmn:SequenceFlow",
        waypoints: [
          { x: 100, y: 60 },
          { x: 200, y: 60 },
        ],
        source: { id: "A" },
        target: { id: "B" },
      },
    ],
  } as unknown as Scene;
}

describe("OP-012 — resolving transitions onto edges", () => {
  it("maps an unambiguous pair to its connection", async () => {
    const scene = await corpusScene("repo-prd-sales-with-gateway");
    const graph = buildGrcGraph(scene);
    const first = scene.connections.find(
      (connection) => connection.source && connection.target,
    );
    const result = resolveTransitions(graph, [
      {
        fromElementId: first!.source!.id,
        toElementId: first!.target!.id,
        frequency: 42,
        probability: 0.75,
      },
    ]);
    expect(result.byEdge.get(first!.id)?.frequency).toBe(42);
    expect(result.unresolved).toHaveLength(0);
  });

  it("maps an ambiguous pair to NO connection", () => {
    // Giving both the same frequency would double the number in the picture;
    // splitting it would be guesswork. The transition stays unresolved —
    // visible, but not wrongly quantified.
    const graph = buildGrcGraph(duplicateConnection());
    const result = resolveTransitions(graph, [
      { fromElementId: "A", toElementId: "B", frequency: 10 },
    ]);
    expect(result.byEdge.size).toBe(0);
    expect(result.unresolved).toHaveLength(1);
  });

  it("does not map a pair without a connection in the model", () => {
    const graph = buildGrcGraph(duplicateConnection());
    const result = resolveTransitions(graph, [
      { fromElementId: "B", toElementId: "A", frequency: 3 },
    ]);
    expect(result.byEdge.size).toBe(0);
    expect(result.unresolved).toHaveLength(1);
  });

  it("colours the edge in the diagram as soon as a transition exists", async () => {
    const scene = await corpusScene("synth-large-flat-process");
    const data = largeProcessData();
    const edge = scene.connections.find((c) => c.source && c.target)!;
    const model = buildOverlayModel(
      scene,
      {
        ...data,
        // Without `edges` — exactly the state the endpoint delivers.
        edges: {},
        diagram: {
          ...data.diagram,
          transitions: [
            {
              fromElementId: edge.source!.id,
              toElementId: edge.target!.id,
              frequency: 1234,
              probability: 0.42,
              isModelled: true,
            },
          ],
        },
      },
      { view: viewById("operations") },
    );
    const decoration = model.edges.get(edge.id);
    expect(decoration).toBeDefined();
    expect(decoration?.descriptions.join(" ")).toContain("1,234");
  });

  it("lets a recorded edge value beat the observed one", async () => {
    // A measured quantity must not overwrite a recorded fact.
    const scene = await corpusScene("synth-large-flat-process");
    const data = largeProcessData();
    const edge = scene.connections.find((c) => c.source && c.target)!;
    const model = buildOverlayModel(
      scene,
      {
        ...data,
        edges: { [edge.id]: { frequency: 7, probability: 0.1 } },
        diagram: {
          ...data.diagram,
          transitions: [
            {
              fromElementId: edge.source!.id,
              toElementId: edge.target!.id,
              frequency: 9999,
              probability: 0.99,
            },
          ],
        },
      },
      { view: viewById("operations") },
    );
    expect(model.edges.get(edge.id)?.descriptions.join(" ")).toContain("7");
  });
});
