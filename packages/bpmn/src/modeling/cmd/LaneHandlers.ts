/**
 * Add, split, remove a lane — with resizing of the siblings and of the pool
 * (brief, item 4).
 *
 * **Design decision: composite commands instead of inverses of our own.**
 * Each of these handlers does all its work in `preExecute` and only calls
 * existing modelling operations in doing so (`createShape`, `resizeShape`,
 * `moveShape`, `removeShape`). The `commandStack` of `diagram-js` combines
 * everything triggered during a command into **one** undo step. The inverse
 * of a lane restructuring is thus the sum of the inverses of its parts — and
 * those are already tested.
 *
 * The price for this is intermediate states in which the geometry is briefly
 * inconsistent (the pool is already larger, the lanes not yet moved). That
 * is acceptable because no intermediate state becomes visible to the
 * outside: the invariant checker runs after the command, and the invariants
 * of this layer are reference invariants, not geometry invariants.
 */

import { isHorizontalDi } from "../di";
import {
  childLanes,
  isLaneShape,
  isParticipantShape,
  LANE_HEADER,
  MIN_LANE_SIZE,
  type LaneLocation,
} from "../lanes";
import type { Bounds, BpmnElement, BpmnParent, BpmnShape } from "../types";
import { boOf, is, isShapeElement, participantOf } from "../util";

interface ModelingLike {
  createShape(
    shape: Record<string, unknown>,
    position: Bounds | { x: number; y: number },
    target: BpmnParent,
    hints?: Record<string, unknown>,
  ): BpmnShape;
  resizeShape(
    shape: BpmnShape,
    newBounds: Bounds,
    minBounds?: unknown,
    hints?: unknown,
  ): void;
  moveShape(
    shape: BpmnShape,
    delta: { x: number; y: number },
    newParent?: BpmnParent,
  ): void;
  moveElements(
    shapes: BpmnElement[],
    delta: { x: number; y: number },
    target?: BpmnParent,
    hints?: Record<string, unknown>,
  ): void;
  removeShape(shape: BpmnShape): void;
}

function sortByAxis(lanes: BpmnShape[], horizontal: boolean): BpmnShape[] {
  return [...lanes].sort((a, b) => (horizontal ? a.y - b.y : a.x - b.x));
}

/** Pool under which the lanes of an element hang. */
function poolOf(element: BpmnShape): BpmnShape | undefined {
  if (isParticipantShape(element)) return element;
  return participantOf(element);
}

/** Movable siblings: lanes and nodes of the pool. */
function movableChildren(pool: BpmnParent): BpmnShape[] {
  const children = (pool as BpmnShape).children ?? [];
  return children.filter((child): child is BpmnShape => isShapeElement(child));
}

// ---------------------------------------------------------------------------
// lane.add
// ---------------------------------------------------------------------------

export interface AddLaneContext {
  shape: BpmnShape;
  location: LaneLocation;
}

export class AddLaneHandler {
  static $inject = ["modeling"];

  constructor(private readonly modeling: ModelingLike) {}

  preExecute(context: AddLaneContext): void {
    const { shape, location } = context;
    const pool = poolOf(shape);
    if (!pool) return;

    const horizontal = isHorizontalDi(pool.di);
    const lanes = sortByAxis(childLanes(pool), horizontal);

    if (lanes.length === 0) {
      // A pool without lanes gets two at once: a single lane filling the whole
      // pool would be pure noise in the XML.
      addFirstLanes(this.modeling, pool, horizontal, 2);
      return;
    }

    const reference = isLaneShape(shape)
      ? shape
      : location === "top" || location === "left"
        ? lanes[0]
        : lanes[lanes.length - 1];
    if (!reference) return;

    const size = horizontal
      ? Math.max(MIN_LANE_SIZE, Math.round(reference.height))
      : Math.max(MIN_LANE_SIZE, Math.round(reference.width));

    const insertAt =
      location === "top"
        ? reference.y
        : location === "bottom"
          ? reference.y + reference.height
          : location === "left"
            ? reference.x
            : reference.x + reference.width;

    // 1. Enlarge the pool
    this.modeling.resizeShape(pool, {
      x: pool.x,
      y: pool.y,
      width: horizontal ? pool.width : pool.width + size,
      height: horizontal ? pool.height + size : pool.height,
    });

    // 2. Move everything behind the insertion point
    //
    // `moveElements`, not `moveShape`: only the composite command triggers
    // `label-support` and `attach-support`, which pull labels and boundary
    // events along. With `moveShape` the label of an event would stay at the
    // old place — visible, but easy to overlook, and permanently wrong in the
    // DI.
    const delta = horizontal ? { x: 0, y: size } : { x: size, y: 0 };
    const moving = movableChildren(pool).filter(
      (child) => (horizontal ? child.y : child.x) >= insertAt,
    );
    if (moving.length > 0) {
      this.modeling.moveElements(moving, delta, pool);
    }

    // 3. Insert the new lane
    const bounds: Bounds = horizontal
      ? { x: reference.x, y: insertAt, width: reference.width, height: size }
      : { x: insertAt, y: reference.y, width: size, height: reference.height };
    this.modeling.createShape(
      { type: "bpmn:Lane" },
      bounds,
      (reference.parent ?? pool) as BpmnParent,
    );
  }

  execute(): BpmnElement[] {
    return [];
  }

  revert(): BpmnElement[] {
    return [];
  }
}

/** Places the first `count` lanes into a pool that has had no lanes so far. */
function addFirstLanes(
  modeling: ModelingLike,
  pool: BpmnShape,
  horizontal: boolean,
  count: number,
): void {
  const body: Bounds = horizontal
    ? {
        x: pool.x + LANE_HEADER,
        y: pool.y,
        width: pool.width - LANE_HEADER,
        height: pool.height,
      }
    : {
        x: pool.x,
        y: pool.y + LANE_HEADER,
        width: pool.width,
        height: pool.height - LANE_HEADER,
      };
  for (const bounds of sliceBounds(body, count, horizontal)) {
    modeling.createShape({ type: "bpmn:Lane" }, bounds, pool);
  }
}

/** `count` equally sized strips over `bounds`, rounding remainder in the last. */
export function sliceBounds(
  bounds: Bounds,
  count: number,
  horizontal: boolean,
): Bounds[] {
  const n = Math.max(1, Math.min(count, 8));
  const out: Bounds[] = [];
  const total = horizontal ? bounds.height : bounds.width;
  const step = Math.floor(total / n);
  for (let index = 0; index < n; index += 1) {
    const offset = index * step;
    const size = index === n - 1 ? total - offset : step;
    out.push(
      horizontal
        ? {
            x: bounds.x,
            y: bounds.y + offset,
            width: bounds.width,
            height: size,
          }
        : {
            x: bounds.x + offset,
            y: bounds.y,
            width: size,
            height: bounds.height,
          },
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// lane.split
// ---------------------------------------------------------------------------

export interface SplitLaneContext {
  shape: BpmnShape;
  count: number;
}

export class SplitLaneHandler {
  static $inject = ["modeling"];

  constructor(private readonly modeling: ModelingLike) {}

  /**
   * Splits a lane (or a pool without lanes) into `count` strips.
   *
   * For a lane, the lane itself remains as the **first** strip and is
   * shrunk; the others are created new. That preserves the ID of the
   * existing lane and thus every reference to it — a lane restructuring must
   * not break any external reference.
   */
  preExecute(context: SplitLaneContext): void {
    const { shape } = context;
    const count = Math.max(2, Math.min(context.count, 8));
    const pool = poolOf(shape);
    if (!pool) return;
    const horizontal = isHorizontalDi(pool.di);

    if (isParticipantShape(shape)) {
      if (childLanes(shape).length > 0) return;
      addFirstLanes(this.modeling, shape, horizontal, count);
      return;
    }
    if (!isLaneShape(shape)) return;

    const slices = sliceBounds(shape, count, horizontal);
    const first = slices[0];
    if (!first) return;

    this.modeling.resizeShape(shape, first);
    for (const bounds of slices.slice(1)) {
      this.modeling.createShape(
        { type: "bpmn:Lane" },
        bounds,
        (shape.parent ?? pool) as BpmnParent,
      );
    }
  }

  execute(): BpmnElement[] {
    return [];
  }

  revert(): BpmnElement[] {
    return [];
  }
}

// ---------------------------------------------------------------------------
// lane.remove
// ---------------------------------------------------------------------------

export interface RemoveLaneContext {
  shape: BpmnShape;
}

export class RemoveLaneHandler {
  static $inject = ["modeling"];

  constructor(private readonly modeling: ModelingLike) {}

  /**
   * Removes a lane and closes the gap.
   *
   * The nodes that lay in it remain — they belong to the process, not to the
   * lane. Their `flowNodeRef` moves automatically to the enlarged
   * neighbouring lane, because the updater recomputes membership after every
   * size change. That is exactly why `syncLaneMembership` is also hooked onto
   * `shape.resize`.
   */
  preExecute(context: RemoveLaneContext): void {
    const lane = context.shape;
    const pool = poolOf(lane);
    if (!pool || !isLaneShape(lane)) return;
    const horizontal = isHorizontalDi(pool.di);
    const parent = (lane.parent ?? pool) as BpmnParent;
    const siblings = sortByAxis(
      childLanes(parent).filter((candidate) => candidate !== lane),
      horizontal,
    );

    this.modeling.removeShape(lane);

    if (siblings.length === 0) {
      // **Last lane on its level: nothing is shrunk.**
      //
      // Until now the pool shrank by the height of the lane. That was wrong,
      // and clearly so: a single lane fills its container almost
      // completely — the pool would have collapsed to its minimum height and
      // pushed its own content off the canvas. For a nested lane it also hit
      // the wrong container: the pool was shrunk although the lane lay in a
      // parent lane.
      //
      // The right statement is the simpler one: the container loses its
      // subdivision, not its size. The content stays where it is, and the
      // updater recomputes membership.
      return;
    }

    // The neighbour before grows into the gap; if there is none, the one after.
    const before = siblings
      .filter((candidate) =>
        horizontal ? candidate.y < lane.y : candidate.x < lane.x,
      )
      .pop();
    const grow = before ?? siblings[0];
    if (!grow) return;

    if (before) {
      this.modeling.resizeShape(grow, {
        x: grow.x,
        y: grow.y,
        width: horizontal ? grow.width : grow.width + lane.width,
        height: horizontal ? grow.height + lane.height : grow.height,
      });
    } else {
      this.modeling.resizeShape(grow, {
        x: horizontal ? grow.x : lane.x,
        y: horizontal ? lane.y : grow.y,
        width: horizontal ? grow.width : grow.width + lane.width,
        height: horizontal ? grow.height + lane.height : grow.height,
      });
    }
  }

  execute(): BpmnElement[] {
    return [];
  }

  revert(): BpmnElement[] {
    return [];
  }
}

/** Is this element a lane or a pool on which lane commands run? */
export function isLaneTarget(element: BpmnElement | undefined): boolean {
  return (
    is(boOf(element), "bpmn:Lane") || is(boOf(element), "bpmn:Participant")
  );
}
