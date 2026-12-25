/**
 * Lane geometry when changing the size.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-041] **What was missing.** The area of a pool
 * is divided completely by its lanes, and the area of a lane is divided
 * completely by its child lanes. The first statement was built —
 * `AutoResizeBehavior` calls `redistributeLanes` when a pool grows. The
 * second was not: whoever enlarged a lane **with** child lanes by hand got a
 * lane whose children stayed at their old height.
 *
 * `STUFE2-A1-MODELING.md` §7.9 calls this "visible and therefore the more
 * harmless remainder of this item". Visible it is; harmless it is not. The
 * strip that afterwards belongs to no child lane is exactly the area in which
 * a node loses its `flowNodeRef` — `BpmnUpdater.syncLaneMembership`
 * recomputes membership from the **geometry** after every size change, and a
 * node in a gap belongs to nothing.
 *
 * Measured on the test fixture `NESTED_LANES`: `Lane_Aussen` enlarged from
 * 200 to 300 px, `Lane_Innen1`/`Lane_Innen2` stayed at 100+100 — 100 px of
 * the parent lane without a child lane.
 *
 * **Why a `postExecuted` interceptor and not a line in the handler.** The
 * size change itself is `shape.resize` from `diagram-js`, and it should stay
 * that way (Plan §2.2: do not rebuild the command stack). The additional BPMN
 * rule hooks onto it, with its own `shape.resize` commands for the
 * children — that makes it automatically part of the same undo step, without
 * any rollback having to be written by hand here.
 */

import CommandInterceptor from "diagram-js/lib/command/CommandInterceptor.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import type { Bounds, BpmnShape } from "../types";
import { childLanes, isLaneShape, isParticipantShape } from "../lanes";
import { redistributeLanes, type ModelingLike } from "./AutoResizeBehavior";

/**
 * Hint with which a redistribution marks its own commands.
 *
 * Without it, the redistribution of one level would immediately run back
 * into this behaviour and distribute the same children a second time — the
 * first time onto the new area, the second time onto an area that already is
 * the new one, with a different initial ratio. `redistributeLanes` sets it,
 * this behaviour sees it and keeps still.
 */
export const LANE_REDISTRIBUTION_HINT = "laneRedistribution";

export class LaneResizeBehavior extends CommandInterceptor {
  static $inject = ["eventBus", "modeling"];

  constructor(eventBus: EventBus, modeling: ModelingLike) {
    super(eventBus);

    this.postExecuted(
      "shape.resize",
      (event: { context?: Record<string, unknown> }) => {
        const context = event.context;
        if (!context) return;
        const hints = context["hints"] as Record<string, unknown> | undefined;
        if (hints?.[LANE_REDISTRIBUTION_HINT] === true) return;

        const shape = context["shape"] as BpmnShape | undefined;
        if (!shape) return;
        // Pools are handled by `AutoResizeBehavior` when *it* changes the size.
        // If a pool is changed by hand, the same rule applies — hence both
        // kinds of container.
        if (!isLaneShape(shape) && !isParticipantShape(shape)) return;

        const lanes = childLanes(shape);
        if (lanes.length === 0) return;

        const oldBounds = context["oldBounds"] as Bounds | undefined;
        const newBounds = context["newBounds"] as Bounds | undefined;
        if (!oldBounds || !newBounds) return;
        if (
          oldBounds.width === newBounds.width &&
          oldBounds.height === newBounds.height &&
          oldBounds.x === newBounds.x &&
          oldBounds.y === newBounds.y
        ) {
          return;
        }

        redistributeLanes(modeling, oldBounds, newBounds, lanes);
      },
    );
  }
}

export const laneResizeModule = {
  __init__: ["laneResizeBehavior"],
  laneResizeBehavior: ["type", LaneResizeBehavior],
};

export default LaneResizeBehavior;
