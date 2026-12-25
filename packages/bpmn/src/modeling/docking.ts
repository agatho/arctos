/**
 * Docking points of imported edges — the *logical* end point behind the
 * drawn one.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-021] **Why this file exists.**
 *
 * A waypoint of an edge has two meanings at once. What is drawn is the point
 * on the outline of the shape (`{x, y}`); what is computed with is the point
 * the edge *meant* before it was pulled onto the outline — in `diagram-js`
 * that sits alongside as `waypoint.original`. Every recomputation of an edge
 * (`repairConnection`, `getDockingPoint`, `getMovedSourceAnchor`) works with
 * `original ?? point`.
 *
 * An imported BPMN DI only provides the drawn half: `di:waypoint` has no
 * `original`. Without a substitute, every later computation takes the
 * cropped point as the logical anchor — and that anchor then wanders a bit
 * further along the outline with every edit, because the point on the
 * outline becomes the template for the next point on the outline.
 *
 * **Measured.** `synth-foreign-camunda-extensions`, a single `reparent`
 * operation. `FF_1` starts at the start event (152…188 × 102…138,
 * centre 170/120), the DI puts the point at `(188,120)` — the right edge.
 * After the target is moved down, the edge wants to leave the event
 * *downwards*. `getDockingPoint` keeps the x coordinate of the anchor while
 * doing so:
 *
 *   - without `original`: anchor `(188,120)` → exit `(188,138)` — the lower
 *     **right corner** of the bounding box, so not on the circle at all;
 *   - with `original` `(170,120)`: exit `(170,138)` — the bottom of the
 *     circle, where an edge leaves a start event.
 *
 * The reference has a dedicated building block for exactly this
 * (`ImportDockingFix`); ARCTOS did not. This file is the BPMN-independent
 * computation for it, with the same rules:
 *
 *  1. `original` is the intersection of the first edge segment with the
 *     **centre cross** of the shape (horizontal or vertical centre line);
 *  2. if the segment intersects both centre lines, the one *closer* to the
 *     shape's centre wins — otherwise an edge approaching at an angle would
 *     pull its anchor far out of the shape;
 *  3. if it intersects neither, the point stays without `original` and the
 *     computation falls back to the drawn point as before.
 *
 * Effect in the comparison run (100 sequences of 10 operations, seed 13337):
 * `waypoints/bpmn:SequenceFlow/position` 25 → 4,
 * `waypoints/bpmn:MessageFlow/position` 2 → 0.
 */

import type { BpmnConnection, BpmnShape, Point } from "./types";

/** Half length of the centre lines used for the intersection. */
const CENTRE_CROSS_REACH = 50;

/**
 * Intersection of two lines through the given segments.
 *
 * The segments are extended **infinitely** — what we want is the point where
 * the edge would hit the centre line, even if it ends before that. Parallel
 * lines return `undefined`. Rounded, because these become DI coordinates and
 * an anchor with sixteen decimal places produces a different diff on every
 * export.
 */
export function lineIntersect(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): Point | undefined {
  const denominator =
    (b2.y - b1.y) * (a2.x - a1.x) - (b2.x - b1.x) * (a2.y - a1.y);
  if (denominator === 0) return undefined;
  const numerator =
    (b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x);
  const c = numerator / denominator;
  const x = Math.round(a1.x + c * (a2.x - a1.x));
  const y = Math.round(a1.y + c * (a2.y - a1.y));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return { x, y };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midOf(shape: BpmnShape): Point {
  return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
}

/** Sets `original` on an end point if one can be computed. */
function adjustDocking(
  endpoint: Point & { original?: Point },
  next: Point | undefined,
  mid: Point,
): void {
  if (!next) return;
  const vertical = lineIntersect(endpoint, next, mid, {
    x: mid.x,
    y: mid.y - CENTRE_CROSS_REACH,
  });
  const horizontal = lineIntersect(endpoint, next, mid, {
    x: mid.x - CENTRE_CROSS_REACH,
    y: mid.y,
  });

  let centre: Point | undefined;
  if (vertical && horizontal) {
    centre =
      distance(vertical, mid) > distance(horizontal, mid)
        ? horizontal
        : vertical;
  } else {
    centre = vertical ?? horizontal;
  }
  if (centre) endpoint.original = centre;
}

/**
 * Adds the logical docking points of a freshly imported edge.
 *
 * Idempotent and non-overwriting: an end point that already carries an
 * `original` is left untouched — that value then came from a real
 * computation and is better than any reconstruction.
 */
export function fixImportDockings(connection: BpmnConnection): void {
  const waypoints = connection.waypoints as (Point & { original?: Point })[];
  if (!Array.isArray(waypoints) || waypoints.length < 2) return;
  const source = connection.source as BpmnShape | undefined;
  const target = connection.target as BpmnShape | undefined;

  const first = waypoints[0];
  if (first && !first.original && isSized(source)) {
    adjustDocking(first, waypoints[1], midOf(source));
  }
  const last = waypoints[waypoints.length - 1];
  if (last && !last.original && isSized(target)) {
    adjustDocking(last, waypoints[waypoints.length - 2], midOf(target));
  }
}

/** Only shapes with geometry have a centre; roots have none. */
function isSized(shape: BpmnShape | undefined): shape is BpmnShape {
  return (
    !!shape &&
    Number.isFinite(shape.x) &&
    Number.isFinite(shape.y) &&
    Number.isFinite(shape.width) &&
    Number.isFinite(shape.height)
  );
}
