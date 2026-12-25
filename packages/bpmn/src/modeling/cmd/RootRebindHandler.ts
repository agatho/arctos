/**
 * `root.rebind` — semantically swap the root element of the plane.
 *
 * Plan §2.3.1 names the case: "A pool is deleted: the entire
 * `bpmn:Collaboration` can collapse, the root element changes from
 * `Collaboration` back to `Process`." The way there is the same process in
 * reverse — as soon as the **first** pool is created, the diagram is no
 * longer a process representation but a collaboration representation.
 *
 * ## Why this works without changing the graphical root element
 *
 * The obvious route would be to create a new `diagram-js` root element and
 * pull all children over. That is the expensive route: `Canvas` keeps a
 * separate SVG layer per root, the graphics would have to be re-hung, and
 * the inverse function would have to do the same in reverse.
 *
 * It is not necessary. The graphical root element is a **container without
 * a statement of its own**; what semantic meaning it has is stated solely by
 * its `businessObject`. This command therefore swaps only three references:
 *
 *   1. `root.businessObject` — with which `semanticContainerOf` from now on
 *      finds the collaboration (or the process again);
 *   2. `plane.bpmnElement` — with which the DI points to the new root on
 *      export;
 *   3. `definitions.rootElements` — the collaboration is added or removed.
 *
 * Everything else — pulling the nodes into the pool, the lanes, the
 * edges — are ordinary modelling commands and are triggered by
 * `CreateParticipantBehavior`. This command is the only one with a
 * hand-written way back, and it is so small that one can look at it.
 */

import type { BpmnElement, BpmnRoot, ModdleElement } from "../types";
import { isModdleElement } from "../util";

export interface RootRebindContext {
  root: BpmnRoot;
  plane: ModdleElement;
  definitions: ModdleElement;
  /** The new root business object (`bpmn:Collaboration` or `bpmn:Process`). */
  newBo: ModdleElement;
  /**
   * Root elements that come into or leave `definitions.rootElements` with
   * the change. On the way there the new collaboration, on the way back the
   * same one.
   */
  addToRootElements?: ModdleElement | undefined;
  removeFromRootElements?: ModdleElement | undefined;

  oldBo?: ModdleElement;
  oldPlaneBo?: unknown;
  removedIndex?: number;
  oldId?: string;
}

/** What this command needs from `elementRegistry`. */
interface ElementRegistryLike {
  updateId(element: unknown, newId: string): void;
}

export class RootRebindHandler {
  static $inject = ["elementRegistry"];

  constructor(private readonly elementRegistry: ElementRegistryLike) {}

  execute(context: RootRebindContext): BpmnElement[] {
    const { root, plane, definitions, newBo } = context;

    context.oldBo = root.businessObject;
    context.oldPlaneBo = plane["bpmnElement"];
    context.oldId = root.id;

    root.businessObject = newBo;
    plane["bpmnElement"] = newBo;
    // The **graphical** ID must follow the semantic one: `elementRegistry` is
    // indexed by it, and the invariant checker compares both
    // (`GRAPHIC_ID_MISMATCH`). Without this step the root would still be
    // called `Process_1` while being a collaboration — a state in which
    // `elementRegistry.get(bo.id)` reaches into nothing.
    this.rename(root, newBo);

    if (context.addToRootElements) {
      list(definitions).push(context.addToRootElements);
      context.addToRootElements["$parent"] = definitions;
    }
    if (context.removeFromRootElements) {
      const elements = list(definitions);
      const index = elements.indexOf(context.removeFromRootElements);
      context.removedIndex = index;
      if (index !== -1) elements.splice(index, 1);
    }

    return [root];
  }

  revert(context: RootRebindContext): BpmnElement[] {
    const { root, plane, definitions } = context;

    if (context.removeFromRootElements && context.removedIndex !== undefined) {
      const elements = list(definitions);
      if (context.removedIndex !== -1) {
        elements.splice(
          Math.min(context.removedIndex, elements.length),
          0,
          context.removeFromRootElements,
        );
      }
    }
    if (context.addToRootElements) {
      const elements = list(definitions);
      const index = elements.indexOf(context.addToRootElements);
      if (index !== -1) elements.splice(index, 1);
    }

    if (context.oldBo) {
      root.businessObject = context.oldBo;
      if (context.oldId !== undefined) this.renameTo(root, context.oldId);
    }
    plane["bpmnElement"] = context.oldPlaneBo;

    return [root];
  }

  private rename(root: BpmnRoot, bo: ModdleElement): void {
    const id = bo.id;
    if (typeof id !== "string" || id === "" || id === root.id) return;
    this.renameTo(root, id);
  }

  private renameTo(root: BpmnRoot, id: string): void {
    if (root.id === id) return;
    this.elementRegistry.updateId(root, id);
    root.id = id;
  }
}

function list(definitions: ModdleElement): ModdleElement[] {
  const existing = definitions["rootElements"];
  if (Array.isArray(existing)) return existing as ModdleElement[];
  const created: ModdleElement[] = [];
  definitions["rootElements"] = created;
  return created;
}

export default RootRebindHandler;

/** The `bpmn:Process` behind a participant, if resolved. */
export function processOfParticipant(
  participant: ModdleElement,
): ModdleElement | undefined {
  const process = participant["processRef"];
  return isModdleElement(process) ? process : undefined;
}
