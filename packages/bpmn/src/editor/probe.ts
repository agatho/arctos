/**
 * Dummies for rule queries.
 *
 * Palette, context menu and paste must ask the rules **before** the element
 * exists: "may a task go here at all?", "may an edge run from here to a
 * gateway?". A menu entry that fails when clicked is worse than a missing
 * one.
 *
 * Two traps lie in this, and both are expensive if overlooked:
 *
 * **(1) An object with a bare `$type` is not enough.** `BpmnRules` asks via
 * `is(bo, "bpmn:FlowNode")`, i.e. via the **type hierarchy**. Only a real
 * moddle object knows it (`$instanceOf`); a `{ $type: "bpmn:Task" }` falls
 * back to the name comparison and is therefore *not* a `bpmn:FlowNode`. A
 * palette that checks this way offers nothing at all — and the error looks
 * like an overly strict rule.
 *
 * **(2) It must not be the element factory.** `BpmnFactory.create` assigns an
 * ID from the document-wide counter (`src/modeling/ids.ts`). A dummy would
 * therefore burn an ID, and two identical operation sequences would produce
 * different files — exactly the property the model strand secures under
 * "Z-B". `moddle.create` assigns none.
 *
 * Hence: real moddle objects, without ID, cached.
 */

import type { BpmnModdleInstance } from "bpmn-moddle";
import type { BpmnShape } from "./types";

export class ProbeFactory {
  static $inject = ["moddle"];

  private readonly cache = new Map<string, BpmnShape>();

  constructor(private readonly moddle: BpmnModdleInstance) {}

  /**
   * An element that does not exist — with the correct type hierarchy,
   * dimensions and the lists that `diagram-js` expects on every element.
   */
  shape(type: string): BpmnShape {
    const cached = this.cache.get(type);
    if (cached) return cached;
    const bo = this.moddle.create(type, {});
    const probe = {
      id: `__probe_${type}`,
      type,
      businessObject: bo,
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      children: [],
      attachers: [],
      incoming: [],
      outgoing: [],
      labels: [],
    } as unknown as BpmnShape;
    this.cache.set(type, probe);
    return probe;
  }

  /**
   * Like {@link ProbeFactory.shape}, but with a container.
   *
   * Necessary because several rules decide based on the container — a
   * sequence flow only runs "within the same pool **and** the same
   * container" (`BpmnRules.canConnectSequenceFlow`, prohibition 5). A dummy
   * without a container has the container `undefined` and is therefore
   * **never** connectable; a palette that asks this way offers nothing to
   * append. The error looks like an overly strict rule and is not one.
   */
  shapeIn(type: string, parent: unknown): BpmnShape {
    return { ...this.shape(type), parent } as unknown as BpmnShape;
  }
}

export default ProbeFactory;
