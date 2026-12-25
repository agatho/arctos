// bpmn-lanes.ts — read lanes and pools from the BPMN XML and write them to
// `process_lane`.
//
// [ARCTOS-FULL-2026-08-31 · OP-002] **`process_lane` stayed empty on import.**
//
// Measured at `c635a970`: no `INSERT INTO process_lane` and no
// `insert(processLane)` anywhere in production code — the only occurrence in
// the whole tree is `packages/db/tests/rls/process-diagram-grc-isolation.test.ts`.
// Accordingly, the seeded database `welle1_verify` (424 migrations) had
// **0 rows** in `process_lane`, and `process_step.lane_step_id` was NULL in
// **all 17** step rows. Both layers that live off the table
// (`trust-boundary`/F5 and `lane`/F17) therefore never received any data.
//
// ── Why this is a product defect and not just a missing feature ──────────
//
// Without rows, the diagram layer reverts to `laneOf()` from
// `packages/bpmn/src/grc/graph.ts`. That is a purely **geometric** rule:
// "the frame with the smallest area that contains the element's centre
// wins" (`graph.ts:57` — "containment purely geometric"). With neatly stacked
// lanes that is correct. With **overlapping** frames — and every editor that
// lets lanes be moved freely produces them — the smaller frame wins, even if
// the BPMN model explicitly assigns the step to the other lane. Re-measured in
// `src/__tests__/api/process-lane-import.test.ts`, part A.
//
// In a GRC product this is not cosmetic: the lane carries the
// **accountability** (role, organisational unit, service provider, third
// country). A wrongly assigned lane means the wrong role in the SoD fallback
// determination (F3), the wrong trust boundary (F5) and an acknowledgement
// rate (F17) attributed to the wrong unit.
//
// ── The fix: BPMN says it itself ──────────────────────────────────────────
//
// BPMN 2.0 needs no geometry. `bpmn:lane` lists its members explicitly as
// `bpmn:flowNodeRef` child elements, and `bpmn:participant` (the pool) points
// via `processRef` to the process whose elements it contains. That is the
// **modeller's statement**, not a derivation from pixels — and it survives
// any move of a frame.
//
// This reader uses the same XML reader as `packages/shared/bpmn-parser.ts`
// (`parseXml` from `@grc/bpmn/util`) and the same namespace resolution. The
// reason is given there (OP-037): prefix comparisons reject `ns0:` and
// `semantic:` documents that are valid BPMN 2.0.

import { parseXml, XmlParseError, type XmlElement } from "@grc/bpmn/util";

/** The namespace of the BPMN metamodel (OMG formal/2011-01-03). */
const BPMN_MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";

export interface ParsedBpmnLane {
  /** `bpmn:lane` or `bpmn:participant` ID from the XML. */
  bpmnElementId: string;
  name: string | null;
  kind: "lane" | "pool";
  /** ID of the enclosing lane or pool; `null` at the root level. */
  parentBpmnElementId: string | null;
  /** Document order, from 0 — stored as `sequence_order`. */
  sequenceOrder: number;
  /**
   * The BPMN IDs of the elements that **this** lane lists as members.
   *
   * For `bpmn:lane` these are the `flowNodeRef` entries. For a pool the list
   * stays empty: its membership follows indirectly via `processRef` and is
   * resolved in `assignLaneMembership()`, so that a lane that is narrower in
   * content always wins.
   */
  flowNodeRefs: string[];
  /**
   * Only for `kind === "pool"`: the `process` ID that `processRef` points to.
   * `null` if the pool is empty (a "black box pool" in BPMN terms — exactly
   * the form used to model an external participant).
   */
  processRef: string | null;
}

export interface ParsedBpmnLanes {
  lanes: ParsedBpmnLane[];
  /** BPMN ID of the `bpmn:process` → its immediate flow node IDs. */
  flowNodesByProcess: Map<string, string[]>;
}

// ── Namespace resolution (as in packages/shared/src/bpmn-parser.ts) ─────────

type NsScope = ReadonlyMap<string, string>;

function extendScope(element: XmlElement, parent: NsScope): NsScope {
  let scope: Map<string, string> | undefined;
  for (const attribute of element.attributes) {
    if (attribute.qname === "xmlns") {
      scope ??= new Map(parent);
      scope.set("", attribute.value);
    } else if (attribute.prefix === "xmlns") {
      scope ??= new Map(parent);
      scope.set(attribute.local, attribute.value);
    }
  }
  return scope ?? parent;
}

function isBpmn(element: XmlElement, scope: NsScope): boolean {
  const uri = scope.get(element.prefix);
  if (uri === undefined) return scope.size === 0;
  return uri === BPMN_MODEL_NS;
}

function attribute(element: XmlElement, name: string): string | undefined {
  for (const candidate of element.attributes) {
    if (candidate.prefix === "" && candidate.local === name) {
      return candidate.value;
    }
  }
  return undefined;
}

function textOf(element: XmlElement): string {
  let out = "";
  for (const child of element.children) {
    if (child.kind === "text") out += child.value;
  }
  return out.trim();
}

/**
 * Element names that count as a flow node of a process.
 *
 * Deliberately **not** identical to the step list of `parseBpmnXml`: what
 * counts here is what a pool encloses via `processRef`. Edges
 * (`sequenceFlow`), data objects and artefacts carry no lane membership in
 * the sense of accountability and would only bloat the member list.
 */
const FLOW_NODE_LOCALS = new Set([
  "task",
  "userTask",
  "serviceTask",
  "scriptTask",
  "manualTask",
  "businessRuleTask",
  "sendTask",
  "receiveTask",
  "subProcess",
  "transaction",
  "adHocSubProcess",
  "callActivity",
  "startEvent",
  "endEvent",
  "intermediateThrowEvent",
  "intermediateCatchEvent",
  "boundaryEvent",
  "exclusiveGateway",
  "parallelGateway",
  "inclusiveGateway",
  "eventBasedGateway",
  "complexGateway",
]);

/**
 * Reads all lanes and pools of a BPMN document.
 *
 * Throws only if the document as a whole is unreadable — a diagram **without**
 * lanes is not an error but the normal case for a simple process, and returns
 * an empty list.
 */
export function parseBpmnLanes(xml: string): ParsedBpmnLanes {
  let root: XmlElement;
  try {
    root = parseXml(xml).root;
  } catch (error) {
    throw error instanceof XmlParseError
      ? new Error(`Invalid BPMN XML: ${error.message}`)
      : error;
  }

  const rootScope = extendScope(root, new Map<string, string>());
  if (root.local !== "definitions" || !isBpmn(root, rootScope)) {
    throw new Error(
      "Invalid BPMN XML: missing <bpmn:definitions> root element",
    );
  }

  const lanes: ParsedBpmnLane[] = [];
  const flowNodesByProcess = new Map<string, string[]>();
  const counter = { next: 0 };

  for (const child of root.children) {
    if (child.kind !== "element") continue;
    const scope = extendScope(child, rootScope);
    if (!isBpmn(child, scope)) continue;

    if (child.local === "collaboration") {
      collectParticipants(child, scope, lanes, counter);
    } else if (child.local === "process") {
      const processId = attribute(child, "id");
      if (processId) {
        flowNodesByProcess.set(processId, collectFlowNodeIds(child, scope));
      }
      collectLaneSets(child, scope, null, lanes, counter);
    }
  }

  return { lanes, flowNodesByProcess };
}

function collectParticipants(
  collaboration: XmlElement,
  scope: NsScope,
  out: ParsedBpmnLane[],
  counter: { next: number },
): void {
  for (const child of collaboration.children) {
    if (child.kind !== "element") continue;
    const childScope = extendScope(child, scope);
    if (!isBpmn(child, childScope) || child.local !== "participant") continue;
    const id = attribute(child, "id");
    if (!id) continue;
    out.push({
      bpmnElementId: id,
      name: attribute(child, "name") ?? null,
      kind: "pool",
      parentBpmnElementId: null,
      sequenceOrder: counter.next++,
      flowNodeRefs: [],
      processRef: attribute(child, "processRef") ?? null,
    });
  }
}

/**
 * `bpmn:laneSet` → `bpmn:lane` → (`bpmn:flowNodeRef` | `bpmn:childLaneSet`).
 *
 * The parent relationship comes from the model, not from the geometry: a lane
 * below a `childLaneSet` is a child of the lane that carries this
 * `childLaneSet`. Exactly this nesting is what `process_lane.parent_lane_id`
 * represents.
 */
function collectLaneSets(
  container: XmlElement,
  scope: NsScope,
  parentLaneId: string | null,
  out: ParsedBpmnLane[],
  counter: { next: number },
): void {
  for (const child of container.children) {
    if (child.kind !== "element") continue;
    const childScope = extendScope(child, scope);
    if (!isBpmn(child, childScope)) continue;
    if (child.local !== "laneSet" && child.local !== "childLaneSet") continue;

    for (const laneNode of child.children) {
      if (laneNode.kind !== "element") continue;
      const laneScope = extendScope(laneNode, childScope);
      if (!isBpmn(laneNode, laneScope) || laneNode.local !== "lane") continue;
      const id = attribute(laneNode, "id");
      if (!id) continue;

      const flowNodeRefs: string[] = [];
      for (const ref of laneNode.children) {
        if (ref.kind !== "element") continue;
        const refScope = extendScope(ref, laneScope);
        if (!isBpmn(ref, refScope) || ref.local !== "flowNodeRef") continue;
        // `flowNodeRef` is an IDREF in the text content, not an attribute.
        const value = textOf(ref);
        if (value) flowNodeRefs.push(value);
      }

      out.push({
        bpmnElementId: id,
        name: attribute(laneNode, "name") ?? null,
        kind: "lane",
        parentBpmnElementId: parentLaneId,
        sequenceOrder: counter.next++,
        flowNodeRefs,
        processRef: null,
      });

      collectLaneSets(laneNode, laneScope, id, out, counter);
    }
  }
}

/** The immediate flow node IDs of a `bpmn:process` (without recursion). */
function collectFlowNodeIds(process: XmlElement, scope: NsScope): string[] {
  const ids: string[] = [];
  for (const child of process.children) {
    if (child.kind !== "element") continue;
    const childScope = extendScope(child, scope);
    if (!isBpmn(child, childScope)) continue;
    if (!FLOW_NODE_LOCALS.has(child.local)) continue;
    const id = attribute(child, "id");
    if (id) ids.push(id);
  }
  return ids;
}

/**
 * Assigns **exactly one** lane to every flow node.
 *
 * Order of precedence, and it is the actual domain decision of this file:
 *
 *  1. The **deepest** lane that lists the element as a `flowNodeRef`. A child
 *     lane ("Case handling team North") is the more precise statement than the
 *     parent lane ("Case handling"), and the accountability attaches to the
 *     more precise one.
 *  2. Only if no lane names the element: the pool whose `processRef` points to
 *     the process the element is in. A pool without lanes is the usual form
 *     for an external participant — there the pool is the accountability
 *     statement.
 *
 * An element named by **several** lanes of the same depth is a contradiction
 * in the model (BPMN allows a flow node exactly one lane per LaneSet). Here
 * the first one documented wins — and `syncProcessLanes` reports the case in
 * `ambiguous` instead of swallowing it.
 */
export function assignLaneMembership(parsed: ParsedBpmnLanes): {
  laneByFlowNode: Map<string, string>;
  ambiguous: string[];
} {
  const depthOf = new Map<string, number>();
  const byId = new Map(parsed.lanes.map((l) => [l.bpmnElementId, l]));
  for (const lane of parsed.lanes) {
    let depth = 0;
    let cursor = lane.parentBpmnElementId;
    const guard = new Set<string>([lane.bpmnElementId]);
    while (cursor && !guard.has(cursor)) {
      guard.add(cursor);
      depth++;
      cursor = byId.get(cursor)?.parentBpmnElementId ?? null;
    }
    depthOf.set(lane.bpmnElementId, depth);
  }

  const laneByFlowNode = new Map<string, string>();
  const chosenDepth = new Map<string, number>();
  const ambiguous: string[] = [];

  for (const lane of parsed.lanes) {
    if (lane.kind !== "lane") continue;
    const depth = depthOf.get(lane.bpmnElementId) ?? 0;
    for (const node of lane.flowNodeRefs) {
      const previous = chosenDepth.get(node);
      if (previous === undefined || depth > previous) {
        laneByFlowNode.set(node, lane.bpmnElementId);
        chosenDepth.set(node, depth);
      } else if (previous === depth) {
        ambiguous.push(node);
      }
    }
  }

  for (const pool of parsed.lanes) {
    if (pool.kind !== "pool" || !pool.processRef) continue;
    for (const node of parsed.flowNodesByProcess.get(pool.processRef) ?? []) {
      if (laneByFlowNode.has(node)) continue;
      laneByFlowNode.set(node, pool.bpmnElementId);
    }
  }

  return { laneByFlowNode, ambiguous: [...new Set(ambiguous)] };
}
