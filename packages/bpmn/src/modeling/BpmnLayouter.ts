/**
 * `BpmnLayouter` — edge routing (brief, item 6).
 *
 * The brief here is explicitly to **use** instead of rebuild: `diagram-js`
 * ships Manhattan routing (`layout/ManhattanLayout`) and cropping at the
 * shape boundary (`layout/CroppingConnectionDocking`) ready-made. Both
 * measurement reports rate flow routing as the smallest of the four items —
 * "and the only one where you see the result".
 *
 * The **calculation** therefore stays with `diagram-js`: `repairConnection`,
 * `withoutRedundantPoints`, `getOrientation`, `getMid`. BPMN-specific — and
 * thus our business — is only the **decision table**: which docking sides an
 * edge type prefers.
 *
 *  - sequence flows run horizontally (`h:h`) — processes are read from left
 *    to right; in a vertical pool correspondingly `v:v`;
 *  - edges **out of** a gateway leave it vertically and turn (`v:h`), edges
 *    **into** a gateway arrive horizontally and turn (`h:v`) — this produces
 *    the typical diamond branching;
 *  - edges **out of a boundary event** leave it on the side where it is
 *    attached, and dock horizontally or vertically depending on the position
 *    of the target;
 *  - loops onto the same element run around the shape;
 *  - edges at an expanded sub-process hold on to the docking point of the
 *    opposite end (`preserveDocking`), because otherwise a container re-lays
 *    every adjacent edge as it grows;
 *  - message flows between pools run vertically (`v:v`) — they cross the
 *    pool boundary and should intersect it at a right angle;
 *  - associations to text annotations stay straight.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-020/OP-021/OP-039] **What was here before.**
 * The table consisted of four rows and a default `["straight", "h:h"]` for
 * everything else. In `ManhattanLayout`, `"straight"` is not a refinement but
 * a **precedence**: if source and target overlap on an axis, the edge is
 * pulled onto a common axis and afterwards consists of exactly two
 * waypoints — a hand-laid four-point route is gone as soon as anything
 * touches the edge. The reference therefore uses `"straight"` **only** for
 * message flows and for edges at expanded sub-processes, not for ordinary
 * sequence flows.
 *
 * Measured (shadow compare, 100 sequences of 10 operations each, seed 13337):
 * `waypoints/bpmn:SequenceFlow/count` fell from **34 to 9** just by removing
 * `"straight"` from the default; with the complete table (gateways, boundary
 * events, loops, `preserveDocking`, vertical pools) `count` and `position`
 * together went down from **54 to 4**.
 *
 * The report `STUFE2-D-OFFENE-PUNKTE.md` §2.4 suspected a "relayout on redo"
 * as the cause. That is not the case: the smallest reproducing sequence is
 * **a single** `reparent` operation on `synth-foreign-camunda-extensions`
 * without any undo/redo (FF_1, FF_3: 2 waypoints against 4). The class did
 * not have a state cause but a table cause.
 */

import BaseLayouter from "diagram-js/lib/layout/BaseLayouter.js";
import {
  repairConnection,
  withoutRedundantPoints,
} from "diagram-js/lib/layout/ManhattanLayout.js";
import { getMid, getOrientation } from "diagram-js/lib/layout/LayoutUtil.js";
import type { BpmnConnection, BpmnElement, BpmnShape, Point } from "./types";
import { isHorizontalDi } from "./di";
import { boOf, is, isAny, isExpandedSubProcess } from "./util";

export interface LayoutHints {
  connectionStart?: Point;
  connectionEnd?: Point;
  source?: BpmnElement;
  target?: BpmnElement;
  waypoints?: Point[];
  preferredLayouts?: string[];
  preserveDocking?: "source" | "target" | undefined;
  [key: string]: unknown;
}

/**
 * Edge padding used to determine the side of an attacher.
 *
 * Negative, so that a boundary event sitting in the middle of an edge of the
 * host is unambiguously assigned to that edge and not to the corner. The
 * number is not a matter of taste: it decides whether an edge gets `b:h` or
 * `l:h`, i.e. whether it runs through its own host.
 */
const ATTACH_ORIENTATION_PADDING = -10;

/** From which distance a loop edge may dock on the same side. */
const BOUNDARY_TO_HOST_THRESHOLD = 40;

interface LayoutTable {
  readonly default: string[];
  readonly fromGateway: string[];
  readonly toGateway: string[];
  readonly loop: {
    readonly fromTop: string[];
    readonly fromRight: string[];
    readonly fromLeft: string[];
    readonly fromBottom: string[];
  };
  readonly boundaryLoop: {
    readonly alternateHorizontalSide: string;
    readonly alternateVerticalSide: string;
    readonly default: string;
  };
  readonly messageFlow: string[];
  readonly subProcess: string[];
  readonly isHorizontal: boolean;
}

/** Horizontal pool (the normal case): read from left to right. */
export const HORIZONTAL_LAYOUTS: LayoutTable = {
  default: ["h:h"],
  fromGateway: ["v:h"],
  toGateway: ["h:v"],
  loop: {
    fromTop: ["t:r"],
    fromRight: ["r:b"],
    fromLeft: ["l:t"],
    fromBottom: ["b:l"],
  },
  boundaryLoop: {
    alternateHorizontalSide: "b",
    alternateVerticalSide: "l",
    default: "v",
  },
  messageFlow: ["straight", "v:v"],
  subProcess: ["straight", "h:h"],
  isHorizontal: true,
};

/**
 * Vertical pool: the same table with swapped axes, loops the other way
 * round.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-039] This half did not exist before. The lane
 * geometry has always known `isHorizontal` and computes for both axes — the
 * edge routing did not, and in a vertical pool laid every edge horizontally,
 * i.e. across the reading direction of the diagram.
 */
export const VERTICAL_LAYOUTS: LayoutTable = {
  default: ["v:v"],
  fromGateway: ["h:v"],
  toGateway: ["v:h"],
  loop: {
    fromTop: ["t:l"],
    fromRight: ["r:t"],
    fromLeft: ["l:b"],
    fromBottom: ["b:r"],
  },
  boundaryLoop: {
    alternateHorizontalSide: "t",
    alternateVerticalSide: "r",
    default: "h",
  },
  messageFlow: ["straight", "h:h"],
  subProcess: ["straight", "v:v"],
  isHorizontal: false,
};

const OPPOSITE: Record<string, string> = {
  top: "bottom",
  "top-right": "bottom-left",
  "top-left": "bottom-right",
  right: "left",
  bottom: "top",
  "bottom-right": "top-left",
  "bottom-left": "top-right",
  left: "right",
};

const DIRECTION: Record<string, string> = {
  top: "t",
  right: "r",
  bottom: "b",
  left: "l",
};

/**
 * Is the reading direction at this element horizontal?
 *
 * The pool determines it, not the element: an activity in a vertical pool is
 * connected vertically. An element under a pure process root is always
 * horizontal — there is no `isHorizontal` there on which to decide.
 */
export function isDirectionHorizontal(
  element: BpmnElement | undefined,
): boolean {
  for (
    let node: BpmnElement | undefined = element?.parent as
      BpmnElement | undefined;
    node;
    node = node.parent as BpmnElement | undefined
  ) {
    const bo = boOf(node);
    // The process first: if an element hangs under a process root, there is
    // no pool that could dictate a direction.
    if (is(bo, "bpmn:Process")) return true;
    if (isAny(bo, ["bpmn:Participant", "bpmn:Lane"])) {
      return isHorizontalDi((node as BpmnShape).di);
    }
  }
  if (element && isAny(boOf(element), ["bpmn:Participant", "bpmn:Lane"])) {
    return isHorizontalDi((element as BpmnShape).di);
  }
  return true;
}

/** On which side of the host does a boundary event sit? */
export function attachOrientation(
  boundary: BpmnShape,
  host: BpmnShape,
): "top" | "bottom" | "left" | "right" {
  const bx = boundary.x + boundary.width / 2;
  const by = boundary.y + boundary.height / 2;
  const distances = {
    left: Math.abs(bx - host.x),
    right: Math.abs(bx - (host.x + host.width)),
    top: Math.abs(by - host.y),
    bottom: Math.abs(by - (host.y + host.height)),
  };
  let best: "top" | "bottom" | "left" | "right" = "bottom";
  let bestValue = Number.POSITIVE_INFINITY;
  for (const side of ["top", "bottom", "left", "right"] as const) {
    if (distances[side] < bestValue) {
      bestValue = distances[side];
      best = side;
    }
  }
  return best;
}

/**
 * The side of the host including corners — finer than `attachOrientation()`,
 * because an attacher in a corner needs a different edge routing than one in
 * the middle of an edge.
 */
function attachOrientationOf(boundary: BpmnShape): string {
  const host = boundary.host;
  if (!host) return "bottom";
  return getOrientation(
    getMid(boundary as never) as never,
    host as never,
    ATTACH_ORIENTATION_PADDING as never,
  ) as string;
}

function horizontalPart(orientation: string): string | undefined {
  return /right|left/.exec(orientation)?.[0];
}

function verticalPart(orientation: string): string | undefined {
  return /top|bottom/.exec(orientation)?.[0];
}

function isSide(orientation: string): boolean {
  return (
    orientation === "top" ||
    orientation === "right" ||
    orientation === "bottom" ||
    orientation === "left"
  );
}

function isHorizontalOrientation(orientation: string): boolean {
  return orientation === "right" || orientation === "left";
}

/** Loop onto the same element: around the shape, from the previous side. */
function loopLayout(
  source: BpmnShape,
  connection: BpmnConnection,
  table: LayoutTable,
): string[] {
  const first = connection.waypoints?.[0];
  const orientation = first
    ? // Padding 0: `getOrientation` is declared in JS with default 0, in the
      // types without — so the value has to be given, and 0 is exactly the
      // default.
      (getOrientation(first as never, source as never, 0) as string)
    : undefined;
  if (orientation === "top") return table.loop.fromTop;
  if (orientation === "right") return table.loop.fromRight;
  if (orientation === "left") return table.loop.fromLeft;
  return table.loop.fromBottom;
}

function closeOnAxis(
  axis: "x" | "y",
  a: Point,
  b: Point,
  threshold: number,
): boolean {
  return Math.abs(a[axis] - b[axis]) < threshold;
}

/** May a loop to the host dock on the same side? */
function connectsToSameSide(
  axis: "x" | "y",
  source: BpmnShape,
  target: BpmnShape,
  end: Point,
): boolean {
  const threshold = BOUNDARY_TO_HOST_THRESHOLD;
  return !(
    closeOnAxis(axis, end, target, threshold) ||
    closeOnAxis(
      axis,
      end,
      { x: target.x + target.width, y: target.y + target.height },
      threshold,
    ) ||
    closeOnAxis(axis, end, getMid(source as never) as Point, threshold)
  );
}

function boundaryLoopLayout(
  attach: string,
  attachedToSide: boolean,
  source: BpmnShape,
  target: BpmnShape,
  end: Point,
  table: LayoutTable,
): string[] {
  const orientation = attachedToSide
    ? attach
    : ((table.isHorizontal ? verticalPart(attach) : horizontalPart(attach)) ??
      "bottom");
  const sourceLayout = DIRECTION[orientation] ?? "b";
  let targetLayout: string;
  if (attachedToSide) {
    if (isHorizontalOrientation(attach)) {
      targetLayout = connectsToSameSide("y", source, target, end)
        ? "h"
        : table.boundaryLoop.alternateHorizontalSide;
    } else {
      targetLayout = connectsToSameSide("x", source, target, end)
        ? "v"
        : table.boundaryLoop.alternateVerticalSide;
    }
  } else {
    targetLayout = table.boundaryLoop.default;
  }
  return [`${sourceLayout}:${targetLayout}`];
}

function boundarySourceSide(
  attach: string,
  targetOrientation: string,
  attachedToSide: boolean,
  horizontal: boolean,
): string {
  if (attachedToSide) return DIRECTION[attach] ?? "b";

  const va = verticalPart(attach);
  const ha = horizontalPart(attach);
  const vt = verticalPart(targetOrientation);
  const ht = horizontalPart(targetOrientation);

  if (horizontal) {
    if ((va && va === vt) || (ha && ht && OPPOSITE[ha] === ht)) {
      return DIRECTION[va ?? ""] ?? "b";
    }
  } else if ((ha && ha === ht) || (va && vt && OPPOSITE[va] === vt)) {
    return DIRECTION[ha ?? ""] ?? "l";
  }
  return DIRECTION[(horizontal ? ha : va) ?? ""] ?? (horizontal ? "r" : "b");
}

function boundaryTargetSide(
  attach: string,
  targetOrientation: string,
  attachedToSide: boolean,
  horizontal: boolean,
): string {
  if (attachedToSide) {
    if (isHorizontalOrientation(attach)) {
      const opposite = OPPOSITE[horizontalPart(attach) ?? ""];
      if (
        (opposite && targetOrientation.includes(opposite)) ||
        attach === targetOrientation
      ) {
        return "h";
      }
      return "v";
    }
    const opposite = OPPOSITE[verticalPart(attach) ?? ""];
    if (
      (opposite && targetOrientation.includes(opposite)) ||
      attach === targetOrientation
    ) {
      return "v";
    }
    return "h";
  }

  const va = verticalPart(attach);
  const ha = horizontalPart(attach);
  const vt = verticalPart(targetOrientation);
  const ht = horizontalPart(targetOrientation);

  // Target exactly above/below or exactly left/right: then there is no
  // second axis to argue about.
  if (vt && !ht) return "v";
  if (ht && !vt) return "h";

  if (horizontal) return va === vt ? "h" : "v";
  return ha === ht ? "v" : "h";
}

function boundaryLayouts(
  source: BpmnShape,
  target: BpmnShape,
  end: Point,
  table: LayoutTable,
): string[] {
  const attach = attachOrientationOf(source);
  const attachedToSide = isSide(attach);

  if (source.host && (source.host as BpmnElement) === (target as BpmnElement)) {
    return boundaryLoopLayout(
      attach,
      attachedToSide,
      source,
      target,
      end,
      table,
    );
  }

  const targetOrientation = getOrientation(
    getMid(target as never) as never,
    getMid(source as never) as never,
    {
      x: source.width / 2 + target.width / 2,
      y: source.height / 2 + target.height / 2,
    } as never,
  ) as string;

  const sourceSide = boundarySourceSide(
    attach,
    targetOrientation,
    attachedToSide,
    table.isHorizontal,
  );
  const targetSide = boundaryTargetSide(
    attach,
    targetOrientation,
    attachedToSide,
    table.isHorizontal,
  );
  return [`${sourceSide}:${targetSide}`];
}

/** Compensation association: boundary event to a compensation activity. */
function isCompensationAssociation(
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): boolean {
  return (
    is(boOf(target), "bpmn:Activity") &&
    is(boOf(source), "bpmn:BoundaryEvent") &&
    boOf(target)?.["isForCompensation"] === true
  );
}

/** Is this an association whose intermediate points were laid by hand? */
function isAssociation(connection: BpmnConnection): boolean {
  const bo = boOf(connection);
  return (
    is(bo, "bpmn:Association") ||
    is(bo, "bpmn:DataInputAssociation") ||
    is(bo, "bpmn:DataOutputAssociation")
  );
}

export interface ManhattanOptions {
  readonly preferredLayouts: string[];
  readonly preserveDocking?: "source" | "target" | undefined;
}

/**
 * The complete decision for an edge: preferred routings and, where it
 * matters, which docking point is preserved.
 *
 * `undefined` means "no Manhattan routing" — then the existing intermediate
 * points stay in place and only the ends follow.
 */
export function manhattanOptions(
  connection: BpmnConnection,
  source: BpmnShape | undefined,
  target: BpmnShape | undefined,
  connectionEnd: Point,
): ManhattanOptions | undefined {
  const bo = boOf(connection);
  const table = isDirectionHorizontal(source ?? connection)
    ? HORIZONTAL_LAYOUTS
    : VERTICAL_LAYOUTS;

  if (is(bo, "bpmn:MessageFlow")) {
    return {
      preferredLayouts: table.messageFlow,
      preserveDocking: messageFlowDocking(source, target),
    };
  }

  const compensation = isCompensationAssociation(source, target);
  if (!is(bo, "bpmn:SequenceFlow") && !compensation) return undefined;
  if (!source || !target) return { preferredLayouts: table.default };

  if ((source as BpmnElement) === (target as BpmnElement)) {
    return { preferredLayouts: loopLayout(source, connection, table) };
  }
  if (is(boOf(source), "bpmn:BoundaryEvent")) {
    return {
      preferredLayouts: boundaryLayouts(source, target, connectionEnd, table),
    };
  }
  if (isExpandedSubProcess(source) || isExpandedSubProcess(target)) {
    return {
      preferredLayouts: table.subProcess,
      preserveDocking: isExpandedSubProcess(source) ? "target" : "source",
    };
  }
  if (is(boOf(source), "bpmn:Gateway")) {
    return { preferredLayouts: table.fromGateway };
  }
  if (is(boOf(target), "bpmn:Gateway")) {
    return { preferredLayouts: table.toGateway };
  }
  return { preferredLayouts: table.default };
}

/**
 * Which docking point of a message flow is preserved.
 *
 * The pool wins against everything, then the expanded sub-process, then the
 * event: an edge that docks at a pool edge must not wander along the pool
 * edge when the opposite end is moved.
 */
function messageFlowDocking(
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): "source" | "target" | undefined {
  if (is(boOf(target), "bpmn:Participant")) return "source";
  if (is(boOf(source), "bpmn:Participant")) return "target";
  if (target && isExpandedSubProcess(target as BpmnShape)) return "source";
  if (source && isExpandedSubProcess(source as BpmnShape)) return "target";
  if (is(boOf(target), "bpmn:Event")) return "target";
  if (is(boOf(source), "bpmn:Event")) return "source";
  return undefined;
}

/**
 * Preferred layouts for an edge — the narrow, still exported view onto
 * `manhattanOptions()`. Existing tests and the editor strand query through
 * this; the decision itself is above.
 */
export function preferredLayouts(connection: BpmnConnection): string[] {
  if (isAssociation(connection)) return ["straight"];
  const source = connection.source as BpmnShape | undefined;
  const target = connection.target as BpmnShape | undefined;
  const end =
    connection.waypoints?.[connection.waypoints.length - 1] ??
    (target ? (getMid(target as never) as Point) : { x: 0, y: 0 });
  return (
    manhattanOptions(connection, source, target, end)?.preferredLayouts ?? [
      "straight",
    ]
  );
}

/**
 * The docking point that an existing waypoint describes.
 *
 * After cropping at the outline a waypoint carries its original along
 * (`original`) — the point the routing meant before it was pulled onto the
 * edge. Exactly that one is the right input again when re-laying; the cropped
 * point would make the edge wander a little further inwards on every run.
 * Without a waypoint the shape centre remains.
 */
function dockingOf(waypoint: Point | undefined, shape: BpmnShape): Point {
  if (!waypoint) return getMid(shape) as Point;
  const original = asPoint((waypoint as { original?: unknown }).original);
  return original ?? waypoint;
}

/** A hint value that really is a point — `false` and `undefined` are not. */
function asPoint(value: unknown): Point | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const point = value as { x?: unknown; y?: unknown };
  if (typeof point.x !== "number" || typeof point.y !== "number")
    return undefined;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return undefined;
  return { x: point.x, y: point.y };
}

export class BpmnLayouter extends BaseLayouter {
  override layoutConnection(
    connection: BpmnConnection,
    hints: LayoutHints = {},
  ): Point[] {
    const source = (hints.source ?? connection.source) as BpmnShape | undefined;
    const target = (hints.target ?? connection.target) as BpmnShape | undefined;

    if (!source || !target) {
      return connection.waypoints.length >= 2
        ? connection.waypoints
        : [
            { x: 0, y: 0 },
            { x: 0, y: 0 },
          ];
    }

    // **`??` is not enough here.** `MoveHelper` from `diagram-js` passes
    // `connectionStart: sourceMoved && getMovedSourceAnchor(...)` — for an
    // end point that was not moved along, that is `false`, not `undefined`.
    // With `??` this `false` would pass through as the start point and the
    // edge would get `NaN` waypoints. That hits exactly the case "a pool is
    // being restructured while a message flow points into the other pool".
    // `?? []`: a **new** edge has no waypoints at all yet —
    // `CreateConnectionHandler` only creates them from the result of this
    // call. Without the fallback value the access below would reach into
    // nothing and the operation would throw instead of drawing.
    const waypoints: readonly (Point | undefined)[] = Array.isArray(
      hints.waypoints,
    )
      ? hints.waypoints
      : (connection.waypoints ?? []);

    // **Without a hint the previous docking point applies, not the shape
    // centre.**
    //
    // `getMid(source)` used to be here. That is the right fallback for a
    // *new* edge, but the wrong one for an existing one: `repairConnection`
    // decides on the basis of the two end points whether the existing route
    // is still usable. If it gets the shape centre instead of the previous
    // docking point, the route appears to need repair every time and is
    // re-laid — four waypoints became two. In the comparison run that was
    // the class `waypoints/bpmn:SequenceFlow/count` (measured
    // `FF_1: 2 against 4`), and in domain terms it is a loss: a hand-laid
    // edge routing does not survive the moving of *another* node.
    const start =
      asPoint(hints.connectionStart) ?? dockingOf(waypoints[0], source);
    const end =
      asPoint(hints.connectionEnd) ??
      dockingOf(waypoints[waypoints.length - 1], target);

    // [ARCTOS-FULL-2026-08-31 · OP-021] Associations no longer get any
    // Manhattan routing at all: the intermediate points stay in place, only
    // the two ends follow. Previously an association went through
    // `repairConnection` with `preferredLayouts: ["straight"]` and lost every
    // hand-laid intermediate station in the process. An association to a
    // text annotation is always laid by hand.
    if (
      isAssociation(connection) &&
      waypoints.length >= 2 &&
      !isCompensationAssociation(source, target)
    ) {
      const middle = waypoints.slice(1, -1).filter((p): p is Point => !!p);
      return [start, ...middle, end];
    }

    const options = manhattanOptions(connection, source, target, end);
    if (!options) return [start, end];

    const repaired = repairConnection(
      source as never,
      target as never,
      start as never,
      end as never,
      waypoints as never,
      {
        ...hints,
        // The caller's preference wins, but only if they really have one: `hints`
        // regularly carries `preferredLayouts: undefined`, and a plain spread
        // would overwrite the table with it.
        preferredLayouts: hints.preferredLayouts ?? options.preferredLayouts,
        preserveDocking: hints.preserveDocking ?? options.preserveDocking,
      } as never,
    ) as Point[];

    const cleaned = withoutRedundantPoints(repaired as never) as Point[];
    // Last safeguard: an edge with `NaN` is invisible in the picture but
    // permanent in the DI — and no third-party tool reads
    // `dc:Point/@x="NaN"`. Better to connect the centres than to write
    // something unusable.
    if (cleaned.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
      return [getMid(source) as Point, getMid(target) as Point];
    }
    return cleaned;
  }
}

export default BpmnLayouter;
