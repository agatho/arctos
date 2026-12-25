/**
 * Boundary attachment (brief, item 5).
 *
 * What `diagram-js` ships (`features/attach-support`):
 *  - attachers are moved with the host,
 *  - attachers are deleted along with the host,
 *  - when the host is shrunk, they are moved along.
 *
 * What is missing and is created here:
 *  1. **Staying on the edge.** `attach-support` moves attachers by the same
 *     delta as the host. If the host is *shrunk*, the event afterwards sits
 *     inside or outside. A boundary event that does not sit on the edge is
 *     wrong notation — and, unlike most errors of this layer, visible.
 *  2. **Type change on attaching.** An intermediate event that is dragged
 *     onto an activity becomes, semantically, a `bpmn:BoundaryEvent`.
 *     Conversely, a detached boundary event has no valid state — which is
 *     why the rules forbid detaching instead of producing an invalid model.
 *
 * Regarding (2): the type change itself (`shape.replace`) is not part of the
 * brief and remains open; only the case where a `bpmn:BoundaryEvent` already
 * exists is handled here.
 */

import CommandInterceptor from "diagram-js/lib/command/CommandInterceptor.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import type { BpmnShape } from "../types";
import { boOf, is } from "../util";

interface ModelingLike {
  moveShape(
    shape: BpmnShape,
    delta: { x: number; y: number },
    newParent?: unknown,
  ): void;
}

/**
 * The position an attacher should take on the edge of its host — the
 * projection of its centre onto the nearest edge.
 */
export function snapToHostBorder(
  attacher: { x: number; y: number; width: number; height: number },
  host: { x: number; y: number; width: number; height: number },
): { x: number; y: number } {
  const cx = attacher.x + attacher.width / 2;
  const cy = attacher.y + attacher.height / 2;

  const left = host.x;
  const right = host.x + host.width;
  const top = host.y;
  const bottom = host.y + host.height;

  // Clamp to the host area, then pull onto the nearest edge.
  const clampedX = Math.min(Math.max(cx, left), right);
  const clampedY = Math.min(Math.max(cy, top), bottom);

  const distances = {
    left: clampedX - left,
    right: right - clampedX,
    top: clampedY - top,
    bottom: bottom - clampedY,
  };
  let side: keyof typeof distances = "bottom";
  let best = Number.POSITIVE_INFINITY;
  for (const candidate of ["left", "right", "top", "bottom"] as const) {
    if (distances[candidate] < best) {
      best = distances[candidate];
      side = candidate;
    }
  }

  const targetX = side === "left" ? left : side === "right" ? right : clampedX;
  const targetY = side === "top" ? top : side === "bottom" ? bottom : clampedY;

  return {
    x: targetX - attacher.width / 2,
    y: targetY - attacher.height / 2,
  };
}

/**
 * Prevents a move from silently releasing the attachment.
 *
 * `features/attach-support` of `diagram-js` reads the field `context.newHost`
 * after every `elements.move`. If it is empty, it considers every attacher
 * moved along whose host was **not** moved along to be detached, and calls
 * `modeling.updateAttachment(attacher, undefined)`. That hits exactly the most
 * common case of all: `moveElements([boundaryEvent], delta)` — moving a
 * boundary event on its host. After a drag of **zero pixels** the event is
 * left without `attachedToRef`; `moddle` silently discards the attribute on
 * the next save, and the event cannot be placed in any tool.
 *
 * `bpmn-js` resolves the same conflict differently: its `DetachEventBehavior`
 * replaces the boundary event with an intermediate event on detaching. This
 * layer does not know detaching at all — `canMove` allows a boundary event
 * only movement **within its container** (`BpmnRules.canMove`), a change of
 * container is forbidden. So there is no permissible detach case here that
 * would have to be interpreted: the attachment stays.
 *
 * This is implemented by setting `context.newHost` to the **previous** host,
 * instead of working around `attach-support`. For a single shape that means
 * "attach to the same host" (without effect, but stated explicitly); with
 * several shapes `attach-support` leaves the attachments untouched of its own
 * accord. An explicit `newHost` (including `null` from
 * `hints.attach === false`) is not overwritten — whoever wants to detach says
 * so, and then the invariant reports the state instead of hiding it.
 */
export function keepAttachment(context: Record<string, unknown>): void {
  if (context["newHost"] !== undefined) return;
  const shapes = context["shapes"];
  if (!Array.isArray(shapes)) return;
  const moved = shapes as BpmnShape[];
  const detaching = moved.find(
    (shape) =>
      is(boOf(shape), "bpmn:BoundaryEvent") &&
      shape.host !== undefined &&
      !moved.includes(shape.host as BpmnShape),
  );
  if (!detaching) return;
  context["newHost"] = detaching.host;
}

export class BoundaryEventBehavior extends CommandInterceptor {
  static $inject = ["eventBus", "modeling"];

  constructor(
    eventBus: EventBus,
    private readonly modeling: ModelingLike,
  ) {
    super(eventBus);

    // A move without explicit intent must not release the attachment — see
    // {@link keepAttachment}.
    this.preExecute(
      "elements.move",
      (event: { context?: Record<string, unknown> }) => {
        if (event.context) keepAttachment(event.context);
      },
    );

    // After shrinking/enlarging the host: attachers back onto the edge.
    this.postExecuted(
      "shape.resize",
      (event: { context?: Record<string, unknown> }) => {
        const host = event.context?.["shape"] as BpmnShape | undefined;
        if (!host) return;
        this.realignAttachers(host);
      },
    );
  }

  private realignAttachers(host: BpmnShape): void {
    const attachers = Array.isArray(host.attachers) ? [...host.attachers] : [];
    for (const attacher of attachers) {
      if (!is(boOf(attacher), "bpmn:BoundaryEvent")) continue;
      const target = snapToHostBorder(attacher, host);
      const delta = { x: target.x - attacher.x, y: target.y - attacher.y };
      if (delta.x === 0 && delta.y === 0) continue;
      this.modeling.moveShape(attacher, delta, attacher.parent);
    }
  }
}

export default BoundaryEventBehavior;
