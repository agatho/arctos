/**
 * Lane handling (item 4 of the brief).
 *
 * Why this is a building block of its own and not a line in the updater:
 * in BPMN, lane membership is **not on the node** but on the lane as
 * `bpmn:Lane/flowNodeRef` — and `flowElements` stays unchanged on the
 * process. This is the case that plan §2.3.1 and both measurement protocols
 * name as the textbook example of "two rules that feel the same from the
 * outside and run in opposite directions internally":
 *
 *   - drag a node into a **lane** → only `flowNodeRef` moves.
 *   - drag a node into a **SubProcess** → `flowElements` moves.
 *
 * On top of that comes nesting: with `childLaneSet` the node must hang on the
 * **innermost** lane that contains it geometrically, and on no other. The
 * invariant checker enforces both (`LANE_REF_DUPLICATE`,
 * `LANE_REF_FOREIGN_PROCESS`).
 */

import type { BpmnFactory } from "./BpmnFactory";
import type {
  Bounds,
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ModdleElement,
} from "./types";
import {
  addRef,
  addToContainer,
  asArray,
  boOf,
  is,
  isModdleElement,
  isShapeElement,
  removeRef,
  semanticContainerOf,
} from "./util";

/** Minimum height of a lane; below this it can no longer carry a label. */
export const MIN_LANE_SIZE = 60;
/** Width of the header bar of pool and lane. */
export const LANE_HEADER = 30;

// ---------------------------------------------------------------------------
// Graphical lane structure
// ---------------------------------------------------------------------------

export function isLaneShape(element: BpmnElement | undefined): boolean {
  return is(boOf(element), "bpmn:Lane");
}

export function isParticipantShape(element: BpmnElement | undefined): boolean {
  return is(boOf(element), "bpmn:Participant");
}

/** Direct lane children of an element. */
export function childLanes(parent: BpmnParent | undefined): BpmnShape[] {
  const children = (parent as BpmnShape | undefined)?.children ?? [];
  return children.filter(
    (child): child is BpmnShape => isShapeElement(child) && isLaneShape(child),
  );
}

/** All lanes below an element, outer ones first. */
export function allLanes(parent: BpmnParent | undefined): BpmnShape[] {
  const out: BpmnShape[] = [];
  const visit = (node: BpmnParent | undefined): void => {
    for (const lane of childLanes(node)) {
      out.push(lane);
      visit(lane);
    }
  };
  visit(parent);
  return out;
}

/**
 * The `bpmn:Participant` or root shape below which an element's lanes hang.
 */
export function lanesRootOf(
  element: BpmnElement | undefined,
): BpmnParent | undefined {
  let current: BpmnParent | undefined =
    element && isShapeElement(element) && isLaneShape(element)
      ? element.parent
      : ((element as BpmnShape | undefined)?.parent ?? undefined);
  while (current) {
    if (isParticipantShape(current) || current.parent === undefined)
      return current;
    if (!isLaneShape(current)) return current;
    current = current.parent;
  }
  return undefined;
}

function midOf(shape: BpmnShape): { x: number; y: number } {
  return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
}

function containsPoint(
  bounds: Bounds,
  point: { x: number; y: number },
): boolean {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

/**
 * The **innermost** lane that geometrically contains `shape` — or
 * `undefined` if the node lies in no lane.
 *
 * Geometrically, not via `parent`: `diagram-js` hangs nodes on the
 * participant, not on the lane (lanes are siblings of the nodes, not
 * containers). That is exactly why membership has to be computed — the
 * finding that `access.ts:getLaneOf` already forced when reading.
 */
export function laneFor(
  shape: BpmnShape,
  root: BpmnParent | undefined = lanesRootOf(shape),
): BpmnShape | undefined {
  if (!root) return undefined;
  const point = midOf(shape);
  let found: BpmnShape | undefined;
  const visit = (parent: BpmnParent): void => {
    for (const lane of childLanes(parent)) {
      if (containsPoint(lane, point)) {
        found = lane;
        visit(lane);
      }
    }
  };
  visit(root);
  return found;
}

// ---------------------------------------------------------------------------
// Semantic lane maintenance
// ---------------------------------------------------------------------------

/** All `bpmn:Lane`s of a process, nested ones included. */
export function semanticLanesOf(container: ModdleElement): ModdleElement[] {
  const out: ModdleElement[] = [];
  const visitSet = (laneSet: ModdleElement): void => {
    for (const lane of asArray(laneSet["lanes"])) {
      out.push(lane);
      const child = lane["childLaneSet"];
      if (isModdleElement(child)) visitSet(child);
    }
  };
  for (const laneSet of asArray(container["laneSets"])) visitSet(laneSet);
  return out;
}

/**
 * Re-hangs a node on `flowNodeRef`: first remove it from **every** lane of
 * the process, then add it to the target lane.
 *
 * The "remove everywhere first" is not convenience but the invariant
 * `LANE_REF_DUPLICATE`: a node that stays in the old lane when moved is in
 * two lanes — and that is exactly the defect you cannot see in the picture.
 */
export function reassignLaneRefs(
  container: ModdleElement | undefined,
  nodeBo: ModdleElement,
  targetLaneBo: ModdleElement | undefined,
): Array<() => void> {
  const reverts: Array<() => void> = [];
  if (!container) return reverts;
  for (const lane of semanticLanesOf(container)) {
    if (lane === targetLaneBo) continue;
    if (asArray(lane["flowNodeRef"]).includes(nodeBo)) {
      reverts.push(removeRef(lane, "flowNodeRef", nodeBo));
    }
  }
  if (targetLaneBo) {
    reverts.push(addRef(targetLaneBo, "flowNodeRef", nodeBo));
  }
  return reverts;
}

/** Removes a node from all lanes — when the node is deleted. */
export function dropLaneRefs(
  container: ModdleElement | undefined,
  nodeBo: ModdleElement,
): Array<() => void> {
  return reassignLaneRefs(container, nodeBo, undefined);
}

/**
 * The `bpmn:LaneSet` in which a new lane below `parent` ends up.
 * Creates it if it is missing (processes without lanes have none).
 */
export function ensureLaneSet(
  factory: BpmnFactory,
  container: ModdleElement,
  parentLaneBo: ModdleElement | undefined,
  reverts: Array<() => void>,
): ModdleElement {
  if (parentLaneBo) {
    const existing = parentLaneBo["childLaneSet"];
    if (isModdleElement(existing)) return existing;
    const created = factory.create(
      "bpmn:LaneSet",
      {},
      { parent: parentLaneBo },
    );
    const previous = parentLaneBo["childLaneSet"];
    parentLaneBo["childLaneSet"] = created;
    reverts.push(() => {
      parentLaneBo["childLaneSet"] = previous;
    });
    return created;
  }
  const sets = asArray(container["laneSets"]);
  const first = sets[0];
  if (first) return first;
  const created = factory.create("bpmn:LaneSet", {}, { parent: container });
  reverts.push(addToContainer(container, created, "laneSets"));
  return created;
}

/**
 * All nodes of the process that lie geometrically in `laneShape` — the set
 * that has to be reassigned after a lane restructuring.
 */
export function nodesInLane(
  laneShape: BpmnShape,
  root: BpmnParent | undefined = lanesRootOf(laneShape),
): BpmnShape[] {
  if (!root) return [];
  const children = (root as BpmnShape).children ?? [];
  return children.filter((child): child is BpmnShape => {
    if (!isShapeElement(child) || isLaneShape(child)) return false;
    const bo = boOf(child);
    if (!is(bo, "bpmn:FlowNode")) return false;
    return containsPoint(laneShape, midOf(child));
  });
}

/**
 * The semantic container (process) behind a lane or a lane-carrying element.
 */
export function processOfLaneShape(
  laneShape: BpmnShape,
): ModdleElement | undefined {
  return semanticContainerOf(laneShape.parent);
}

// ---------------------------------------------------------------------------
// Geometry for add / split / remove
// ---------------------------------------------------------------------------

export type LaneLocation = "top" | "bottom" | "left" | "right";

/** Bounds of a new lane relative to an existing one. */
export function newLaneBounds(
  reference: BpmnShape,
  location: LaneLocation,
  horizontal: boolean,
): Bounds {
  if (horizontal) {
    const height = Math.max(MIN_LANE_SIZE, Math.round(reference.height / 2));
    return location === "top"
      ? {
          x: reference.x,
          y: reference.y - height,
          width: reference.width,
          height,
        }
      : {
          x: reference.x,
          y: reference.y + reference.height,
          width: reference.width,
          height,
        };
  }
  const width = Math.max(MIN_LANE_SIZE, Math.round(reference.width / 2));
  return location === "left"
    ? {
        x: reference.x - width,
        y: reference.y,
        width,
        height: reference.height,
      }
    : {
        x: reference.x + reference.width,
        y: reference.y,
        width,
        height: reference.height,
      };
}

/**
 * Splits a lane into `count` equally sized child lanes. Returns the bounds;
 * the implementation as a command sequence is done by `SplitLaneHandler`, so
 * that undo runs via the `commandStack` and does not have to be built
 * separately.
 */
export function splitBounds(
  lane: BpmnShape,
  count: number,
  horizontal: boolean,
): Bounds[] {
  const n = Math.max(2, Math.min(count, 8));
  const out: Bounds[] = [];
  if (horizontal) {
    const height = lane.height / n;
    for (let index = 0; index < n; index += 1) {
      out.push({
        x: lane.x + LANE_HEADER,
        y: Math.round(lane.y + index * height),
        width: lane.width - LANE_HEADER,
        height: Math.round(
          index === n - 1
            ? lane.y + lane.height - (lane.y + index * height)
            : height,
        ),
      });
    }
    return out;
  }
  const width = lane.width / n;
  for (let index = 0; index < n; index += 1) {
    out.push({
      x: Math.round(lane.x + index * width),
      y: lane.y + LANE_HEADER,
      width: Math.round(
        index === n - 1
          ? lane.x + lane.width - (lane.x + index * width)
          : width,
      ),
      height: lane.height - LANE_HEADER,
    });
  }
  return out;
}
