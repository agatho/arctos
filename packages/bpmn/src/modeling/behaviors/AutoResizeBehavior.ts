/**
 * Containers grow with their content.
 *
 * **What was missing here.** Placing an element on the edge of a sub-process
 * — or creating it there — did not enlarge the sub-process. The element then
 * lay half over the outline, in the worst case completely outside, while the
 * semantic tree correctly holds it as a child: a picture that contradicts the
 * model. `STUFE2-B1-EDITOR.md` §7 and `STUFE2-C-ABSCHLUSS.md` §5 list this as
 * an open item; the comparison run against `bpmn-js` reported the same gap
 * from the other side as `bounds/bpmn:SubProcess` and
 * `bounds/bpmn:Participant` — after the same sequence of operations the
 * containers were of different sizes (measured 300 px against 390 px width).
 *
 * **Why the generic module and not one of our own.** `diagram-js` ships
 * `features/auto-resize`: triggers (`shape.create`, `elements.move`,
 * `shape.resize`, `shape.toggleCollapse`), the calculation of the new bounds
 * from padding and trigger threshold, the recursion upwards and the question
 * to the rule `element.autoResize`. Rebuilding it would produce a second
 * truth about the same geometry — and the numbers of the comparison run
 * would then match at best by chance. `diagram-js` is a dependency in its own
 * right (Plan §2.2); it is used, not copied.
 *
 * This file therefore only supplies the **BPMN answers**:
 *
 *  1. *who* may grow (`AutoResizeRules`) — and
 *  2. *how* a pool grows whose lanes have to be pulled along
 *     (`BpmnAutoResize.resize`).
 *
 * **The one deliberate restriction.** A lane does not trigger growth and
 * does not grow on its own: lanes divide the area of their pool completely;
 * enlarging a single lane would mean shrinking a neighbouring lane or leaving
 * a gap. If the **pool** grows, `resize()` distributes the new height across
 * the lanes so that the division stays gapless.
 */

import AutoResize from "diagram-js/lib/features/auto-resize/AutoResize.js";
import RuleProvider from "diagram-js/lib/features/rules/RuleProvider.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import {
  childLanes,
  isLaneShape,
  isParticipantShape,
  lanesRootOf,
  nodesInLane,
} from "../lanes";
import type { Bounds, BpmnElement, BpmnShape } from "../types";
import { boOf, isAny } from "../util";
import { isHorizontalDi } from "../di";

/** Containers that grow along at all. */
const GROWABLE = [
  "bpmn:SubProcess",
  "bpmn:Transaction",
  "bpmn:AdHocSubProcess",
  "bpmn:Participant",
];

/**
 * May `target` grow because of `elements`?
 *
 * As a free function, so that a test can check it without an editor
 * instance — and so that the answer lives in **one** place, as with all other
 * rules of this layer.
 */
export function canAutoResize(
  elements: readonly BpmnElement[],
  target: BpmnElement | undefined,
): boolean {
  const bo = boOf(target);
  if (!bo || !isAny(bo, GROWABLE)) return false;

  // A collapsed sub-process does not show its content at all; letting it
  // grow because someone placed an element in it would be a reaction to
  // something nobody sees.
  if ((target as BpmnShape).collapsed === true) return false;

  for (const element of elements) {
    // Lanes and labels do not trigger growth: the lane *is* the area of the
    // pool, and a label has no extent of its own in terms of content.
    if (isLaneShape(element)) return false;
    if ((element as BpmnShape).labelTarget !== undefined) return false;
  }
  return true;
}

class AutoResizeRules extends RuleProvider {
  static override $inject = ["eventBus"];

  constructor(eventBus: EventBus) {
    super(eventBus);
  }

  override init(): void {
    this.addRule("element.autoResize", (context: unknown) => {
      const c = context as {
        elements?: BpmnElement[];
        target?: BpmnElement;
      };
      return canAutoResize(c.elements ?? [], c.target);
    });
  }
}

export interface ModelingLike {
  resizeShape(
    shape: BpmnShape,
    newBounds: Bounds,
    minBounds?: unknown,
    hints?: Record<string, unknown>,
  ): void;
  moveElements(
    shapes: BpmnShape[],
    delta: { x: number; y: number },
    target?: unknown,
    hints?: Record<string, unknown>,
  ): void;
}

/**
 * `diagram-js`' `AutoResize` with **one** overridden method.
 *
 * `resize()` is exactly the point where BPMN knows more than `diagram-js`: a
 * pool is not merely a rectangle but a rectangle whose area its lanes divide
 * completely. If it grows, they must grow along — otherwise a strip appears
 * below the last lane that belongs to no lane, and a node that lands there
 * has no `flowNodeRef`.
 */
class BpmnAutoResize extends (AutoResize as unknown as {
  new (...args: unknown[]): {
    resize(shape: BpmnShape, newBounds: Bounds, hints?: unknown): void;
  };
}) {
  static $inject = ["eventBus", "elementRegistry", "modeling", "rules"];

  private readonly bpmnModeling: ModelingLike;

  constructor(
    eventBus: EventBus,
    elementRegistry: unknown,
    modeling: ModelingLike,
    rules: unknown,
  ) {
    super(eventBus, elementRegistry, modeling, rules);
    this.bpmnModeling = modeling;
  }

  override resize(
    shape: BpmnShape,
    newBounds: Bounds,
    hints?: Record<string, unknown>,
  ): void {
    const lanes = isParticipantShape(shape) ? childLanes(shape) : [];
    const previous = {
      x: shape.x,
      y: shape.y,
      width: shape.width,
      height: shape.height,
    };
    // [ARCTOS-FULL-2026-08-31 · OP-041] `laneRedistribution: true` means here
    // "this size change takes care of the redistribution itself" — the line
    // below does it. Without the hint the `LaneResizeBehavior`, which hangs
    // on every unflagged `shape.resize` of a pool, would also kick in: the
    // lanes would be distributed **twice**, the second time against bounds
    // already distributed. Measured on `synth-collaboration-pools-lanes`, this
    // led to negative lane heights and the exception "width and height cannot
    // be less than 10px" in the middle of the auto-resize.
    this.bpmnModeling.resizeShape(shape, newBounds, null, {
      ...(hints ?? {}),
      autoResize: (hints ?? {})["autoResize"] ?? false,
      laneRedistribution: true,
    });
    if (lanes.length === 0) return;
    redistributeLanes(this.bpmnModeling, previous, newBounds, lanes);
  }
}

/**
 * Distributes the new area of a container across its lanes — recursively.
 *
 * Horizontal lanes (the normal case) take over the width of the container
 * and divide its height in the previous ratio; the **last** lane gets the
 * rounding remainder so that the sum comes out exactly. That is the property
 * everything depends on: if one pixel were left over, a strip without a lane
 * would appear, and a node there would lose its `flowNodeRef`.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-039] **Vertical pools compute along the other
 * axis.** Until now this function *always* divided the height and *always*
 * took over the width. In a vertical pool the lanes are columns: they are as
 * tall as the pool and divide its width. The old calculation gave each column
 * the full pool height **and** a height from the height ratio — the last
 * column got a negative height as the remainder.
 *
 * This was not noticed in the picture but as an exception: as soon as the
 * corpus contained a vertical pool (`synth-vertical-pool-lanes`, OP-039), the
 * property run with seed 20260901, sequence 50, threw the diagram-js check
 * "width and height cannot be less than 10px" in
 * `createShape(bpmn:SubProcess, in Participant_Amt)`. Without the corpus
 * document there was no run that would ever have executed the line.
 */
export function redistributeLanes(
  modeling: ModelingLike,
  previous: Bounds,
  next: Bounds,
  lanes: readonly BpmnShape[],
): void {
  if (lanes.length === 0 || previous.height <= 0 || previous.width <= 0) return;

  // The orientation is read from the lanes themselves and not from the
  // pool: here the recursion receives child lanes of a lane, and their DI
  // carries the same `isHorizontal`. If the DI is missing, the BPMN default
  // "horizontal" applies.
  const horizontal = isHorizontalDi(lanes[0]?.di);

  const sorted = [...lanes].sort((a, b) =>
    horizontal ? a.y - b.y : a.x - b.x,
  );
  const scale = horizontal
    ? next.height / previous.height
    : next.width / previous.width;
  let cursor = horizontal ? next.y : next.x;

  for (const [index, lane] of sorted.entries()) {
    const isLast = index === sorted.length - 1;
    const extent = isLast
      ? (horizontal ? next.y + next.height : next.x + next.width) - cursor
      : Math.round((horizontal ? lane.height : lane.width) * scale);
    const bounds: Bounds = horizontal
      ? {
          x: lane.x + (next.x - previous.x),
          y: cursor,
          width: lane.width + (next.width - previous.width),
          height: extent,
        }
      : {
          x: cursor,
          y: lane.y + (next.y - previous.y),
          width: extent,
          height: lane.height + (next.height - previous.height),
        };
    const inner = childLanes(lane);
    const laneBefore = {
      x: lane.x,
      y: lane.y,
      width: lane.width,
      height: lane.height,
    };
    // [ARCTOS-FULL-2026-08-31 · OP-041] The hint tells the
    // `LaneResizeBehavior` that this size change already *is* a
    // redistribution — otherwise it would distribute the same children once
    // more, and the second time with the wrong initial ratio. The recursion
    // into the child lanes is below and is the only one that should happen
    // here.
    modeling.resizeShape(lane, bounds, null, {
      autoResize: false,
      laneRedistribution: true,
    });
    if (inner.length > 0) {
      redistributeLanes(modeling, laneBefore, bounds, inner);
    } else {
      moveLaneContents(modeling, lane, laneBefore, bounds, horizontal);
    }
    cursor += extent;
  }
}

/**
 * Shifts the content of a lane by the same amount that its leading edge has
 * moved.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-024] **The finding behind "5 px".** The report
 * `STUFE2-D-OFFENE-PUNKTE.md` §2.6 lists the class `bounds/bpmn:EndEvent` as
 * a cosmetic difference: "Neither side loses data, both documents are valid"
 * (End_Bank y=255 against y=275). Measured, it is not cosmetic.
 * `synth-collaboration-pools-lanes`, `Participant_Bank` enlarged from 260 to
 * 390 px:
 *
 * ```
 * before : Lane_Sachbearbeitung y= 80 h=130  → Start_Bank, Task_Bank_Pruefen
 *          Lane_Genehmigung      y=210 h=130  → Task_Bank_Entscheiden, End_Bank
 * after  : Lane_Sachbearbeitung y= 80 h=195  → Start_Bank, Task_Bank_Pruefen,
 *                                              **Task_Bank_Entscheiden**
 *          Lane_Genehmigung      y=275 h=195  → End_Bank
 * ```
 *
 * The lane edge moves away from under the node, `syncLaneMembership`
 * recomputes membership from the geometry — and `Task_Bank_Entscheiden`
 * afterwards belongs to the case-handling lane (Sachbearbeitung). In this
 * product that is not cosmetic: the lane says **who** performs the step;
 * `flowNodeRef` carries the role assignment on which RACI and line of defence
 * depend. A size change at a completely different place in the diagram thus
 * silently changes responsibility. On top of that, `End_Bank` (y=252) then
 * lay **above** the top edge of its own lane (y=275).
 *
 * The reference does it differently and correctly: its
 * `ResizeLaneBehavior` makes room via the `SpaceTool` and takes the content
 * along. Here is the simpler version of the same statement — every node keeps
 * its distance to the leading edge of its lane. Only leaf lanes move their
 * content; a lane with child lanes leaves that to the children, otherwise a
 * node would move twice.
 */
function moveLaneContents(
  modeling: ModelingLike,
  lane: BpmnShape,
  before: Bounds,
  after: Bounds,
  horizontal: boolean,
): void {
  const delta = horizontal
    ? { x: 0, y: after.y - before.y }
    : { x: after.x - before.x, y: 0 };
  if (delta.x === 0 && delta.y === 0) return;

  // The content is determined **before** the size change — `nodesInLane`
  // reads the geometry, and the lane already has its new one. That is why
  // the query is made against the old bounds.
  const probe = { ...lane, ...before } as BpmnShape;
  const nodes = nodesInLane(probe, lanesRootOf(lane)).filter(
    (node) =>
      // Attachers come with their host; moving them themselves would tear them
      // off the edge.
      node.host === undefined &&
      // **Only those that would otherwise fall out.** A node whose centre also
      // lies in the new lane stays where it is. That is the difference
      // between "preserving membership" and "pushing everything along", and
      // it is measured: `shape.resize` on `Sub_A` in `COLLABORATION` makes
      // the pool grow; if the lane pulled its entire content along, the
      // sub-process just placed by the user at y=230 would move to y=275 —
      // the size change would shift its own cause.
      !containsMid(after, node),
  );
  if (nodes.length === 0) return;

  // `autoResize: false` — the container is growing itself right now;
  // letting it grow again out of this movement would be a feedback loop.
  modeling.moveElements(nodes, delta, undefined, { autoResize: false });
}

/** Does the centre of the shape lie within these bounds? */
function containsMid(bounds: Bounds, shape: BpmnShape): boolean {
  const x = shape.x + shape.width / 2;
  const y = shape.y + shape.height / 2;
  return (
    x >= bounds.x &&
    x <= bounds.x + bounds.width &&
    y >= bounds.y &&
    y <= bounds.y + bounds.height
  );
}

export const autoResizeModule = {
  __init__: ["autoResize", "autoResizeRules"],
  autoResize: ["type", BpmnAutoResize],
  autoResizeRules: ["type", AutoResizeRules],
};

export { BpmnAutoResize, AutoResizeRules };
export default autoResizeModule;
