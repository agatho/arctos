/**
 * Graph and geometry helpers of the GRC layer.
 *
 * Everything the functions from §3.12 need to know about the *structure* of
 * the diagram: what is inside a sub-process, which lane carries an element,
 * what is reachable from a step. The traversal runs in the client on the
 * scene — no backend needed (§3.10).
 */

import type { Scene } from "../draw/scene";
import type { BpmnConnection, BpmnShape, Point } from "../draw/types";

const FLOW_TYPES = new Set(["bpmn:SequenceFlow", "bpmn:MessageFlow"]);

const CONTAINER_TYPES = new Set([
  "bpmn:SubProcess",
  "bpmn:Transaction",
  "bpmn:AdHocSubProcess",
  "bpmn:Lane",
  "bpmn:Participant",
]);

export interface GrcGraph {
  readonly scene: Scene;
  readonly shapes: ReadonlyMap<string, BpmnShape>;
  readonly outgoing: ReadonlyMap<string, readonly BpmnConnection[]>;
  readonly incoming: ReadonlyMap<string, readonly BpmnConnection[]>;
  /** Direct children of a container (sub-process, lane, pool). */
  readonly children: ReadonlyMap<string, readonly BpmnShape[]>;
  /** The innermost container of an element. */
  readonly parentOf: ReadonlyMap<string, BpmnShape>;
}

/** Builds the lookup structures once per scene. */
export function buildGrcGraph(scene: Scene): GrcGraph {
  const shapes = new Map<string, BpmnShape>();
  for (const shape of scene.shapes) {
    if (shape.type !== "label") {
      shapes.set(shape.id, shape);
    }
  }

  const outgoing = new Map<string, BpmnConnection[]>();
  const incoming = new Map<string, BpmnConnection[]>();
  for (const connection of scene.connections) {
    if (!FLOW_TYPES.has(connection.type)) {
      continue;
    }
    if (connection.source) {
      push(outgoing, connection.source.id, connection);
    }
    if (connection.target) {
      push(incoming, connection.target.id, connection);
    }
  }

  // Containment purely geometric: BPMN DI knows no parent relationship, and
  // the scene is flat. The innermost enclosing container wins — the same
  // rule that `viewer/order.ts` uses for the lane assignment.
  const parentOf = new Map<string, BpmnShape>();
  const children = new Map<string, BpmnShape[]>();
  for (const shape of shapes.values()) {
    let best: BpmnShape | undefined;
    for (const candidate of shapes.values()) {
      if (candidate.id === shape.id || !CONTAINER_TYPES.has(candidate.type)) {
        continue;
      }
      if (!contains(candidate, shape)) {
        continue;
      }
      if (!best || area(candidate) < area(best)) {
        best = candidate;
      }
    }
    if (best) {
      parentOf.set(shape.id, best);
      push(children, best.id, shape);
    }
  }

  return { scene, shapes, outgoing, incoming, children, parentOf };
}

/** All descendants of a container (transitive). */
export function descendants(
  graph: GrcGraph,
  containerId: string,
): readonly BpmnShape[] {
  const out: BpmnShape[] = [];
  const stack = [...(graph.children.get(containerId) ?? [])];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const shape = stack.pop();
    if (!shape || seen.has(shape.id)) {
      continue;
    }
    seen.add(shape.id);
    out.push(shape);
    stack.push(...(graph.children.get(shape.id) ?? []));
  }
  return out;
}

/** Is `containerId` a container (sub-process, lane, pool)? */
export function isContainer(shape: BpmnShape): boolean {
  return CONTAINER_TYPES.has(shape.type);
}

/**
 * Reachability along the flows.
 *
 * Needed for two things: the SoD check ("do the two activities lie in the
 * same process path?", §3.11) and the outage simulation ("which steps depend
 * on the failed one?", §3.10).
 */
export function reachableFrom(
  graph: GrcGraph,
  startId: string,
  options: { readonly includeStart?: boolean } = {},
): ReadonlySet<string> {
  const seen = new Set<string>();
  const stack = [startId];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined || seen.has(current)) {
      continue;
    }
    seen.add(current);
    for (const connection of graph.outgoing.get(current) ?? []) {
      const target = connection.target;
      if (target && !seen.has(target.id)) {
        stack.push(target.id);
      }
    }
  }
  if (!options.includeStart) {
    seen.delete(startId);
  }
  return seen;
}

/** Do two elements lie on a common path (in either direction)? */
export function onCommonPath(graph: GrcGraph, a: string, b: string): boolean {
  return reachableFrom(graph, a).has(b) || reachableFrom(graph, b).has(a);
}

/** Centre of a shape. */
export function centerOf(shape: BpmnShape): Point {
  return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
}

/** Centre of a polyline (point at half its length). */
export function midpointOf(connection: BpmnConnection): Point {
  const points = connection.waypoints;
  const first = points[0];
  if (!first) {
    return { x: 0, y: 0 };
  }
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) {
      total += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) {
      continue;
    }
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (walked + length >= total / 2) {
      const t = length === 0 ? 0 : (total / 2 - walked) / length;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    walked += length;
  }
  return first;
}

/** The lane or pool of an element (innermost container of that kind). */
export function laneOf(
  graph: GrcGraph,
  shapeId: string,
): BpmnShape | undefined {
  let current = graph.parentOf.get(shapeId);
  while (current) {
    if (current.type === "bpmn:Lane" || current.type === "bpmn:Participant") {
      return current;
    }
    current = graph.parentOf.get(current.id);
  }
  return undefined;
}

/** Elements that can carry a GRC link (no edges, no labels). */
export function isAnnotatable(shape: BpmnShape): boolean {
  return shape.type !== "label";
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const existing = map.get(key);
  if (existing) {
    existing.push(value);
    return;
  }
  map.set(key, [value]);
}

function contains(outer: BpmnShape, inner: BpmnShape): boolean {
  const cx = inner.x + inner.width / 2;
  const cy = inner.y + inner.height / 2;
  return (
    cx >= outer.x &&
    cx <= outer.x + outer.width &&
    cy >= outer.y &&
    cy <= outer.y + outer.height
  );
}

function area(shape: BpmnShape): number {
  return shape.width * shape.height;
}
