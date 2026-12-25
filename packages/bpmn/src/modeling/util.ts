/**
 * Semantic helper functions of the modelling layer.
 *
 * Deliberately separate from `src/model/access.ts`: there it is *read* access
 * to a finished tree, here it is the questions an operation has to ask
 * before it writes ("which container does this node belong in?", "which list
 * carries this edge?"). `access.ts` belongs to another work strand and is not
 * changed from here.
 */

import type {
  BpmnConnection,
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ModdleElement,
} from "./types";
import { isConnectionElement, isShapeElement } from "./types";

export { isConnectionElement, isShapeElement };

export function isModdleElement(value: unknown): value is ModdleElement {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { $type?: unknown }).$type === "string"
  );
}

/** `$instanceOf` with a fallback to an exact `$type` comparison. */
export function is(element: ModdleElement | undefined, type: string): boolean {
  if (!element) return false;
  const fn = (element as { $instanceOf?: unknown }).$instanceOf;
  if (typeof fn === "function") {
    return (fn as (t: string) => boolean).call(element, type);
  }
  return element.$type === type;
}

export function isAny(
  element: ModdleElement | undefined,
  types: readonly string[],
): boolean {
  return types.some((type) => is(element, type));
}

/** The businessObject of a graphical element, or `undefined`. */
export function boOf(
  element: BpmnElement | undefined,
): ModdleElement | undefined {
  const bo = element?.businessObject;
  return isModdleElement(bo) ? bo : undefined;
}

/** Like {@link boOf}, but throws — for places where a missing bo is an error. */
export function requireBo(element: BpmnElement): ModdleElement {
  const bo = boOf(element);
  if (!bo) {
    throw new Error(
      `Graphical element ${element.id} has no businessObject — the modeling layer cannot work with it.`,
    );
  }
  return bo;
}

export function elementType(element: BpmnElement | undefined): string {
  if (!element) return "";
  const bo = boOf(element);
  return bo?.$type ?? (typeof element.type === "string" ? element.type : "");
}

/**
 * Is this graphical element a label?
 *
 * The check for `type === "label"` is **not** redundant: `label-support`
 * from `diagram-js` already sets `labelTarget` to `null` in the `execute` of
 * `shape.delete`. An updater that only looks in `executed` would then take
 * the label for an ordinary node and remove its `businessObject` — that is,
 * the one of the *labelled* element — from `flowElements`. The invariant
 * checker found exactly this defect during construction
 * (`GRAPHIC_SEMANTIC_NOT_IN_DOCUMENT`), and it would not have been visible in
 * the picture.
 */
export function isLabel(element: BpmnElement | undefined): boolean {
  if (element === undefined) return false;
  if (element.type === "label") return true;
  const target = (element as BpmnShape).labelTarget;
  return target !== undefined && target !== null;
}

export function isRoot(element: BpmnElement | undefined): boolean {
  return element !== undefined && element.parent === undefined;
}

export function asArray(value: unknown): ModdleElement[] {
  return Array.isArray(value) ? value.filter(isModdleElement) : [];
}

// ---------------------------------------------------------------------------
// Typgruppen
// ---------------------------------------------------------------------------

export const EVENT_TYPES = [
  "bpmn:StartEvent",
  "bpmn:EndEvent",
  "bpmn:IntermediateCatchEvent",
  "bpmn:IntermediateThrowEvent",
  "bpmn:BoundaryEvent",
] as const;

export const CONNECTION_TYPES = [
  "bpmn:SequenceFlow",
  "bpmn:MessageFlow",
  "bpmn:Association",
  "bpmn:DataInputAssociation",
  "bpmn:DataOutputAssociation",
] as const;

export function isConnectionType(type: string): boolean {
  return (CONNECTION_TYPES as readonly string[]).includes(type);
}

export function isFlowNodeBo(bo: ModdleElement | undefined): boolean {
  return is(bo, "bpmn:FlowNode");
}

export function isActivityBo(bo: ModdleElement | undefined): boolean {
  return is(bo, "bpmn:Activity");
}

export function isEventBo(bo: ModdleElement | undefined): boolean {
  return is(bo, "bpmn:Event");
}

export function isGatewayBo(bo: ModdleElement | undefined): boolean {
  return is(bo, "bpmn:Gateway");
}

export function isDataBo(bo: ModdleElement | undefined): boolean {
  return isAny(bo, [
    "bpmn:DataObjectReference",
    "bpmn:DataStoreReference",
    "bpmn:DataInput",
    "bpmn:DataOutput",
  ]);
}

/**
 * Event subprocess: `bpmn:SubProcess` with `triggeredByEvent`.
 * According to the specification it may have neither incoming nor outgoing
 * sequence flows.
 */
export function isEventSubProcess(bo: ModdleElement | undefined): boolean {
  return is(bo, "bpmn:SubProcess") && bo?.["triggeredByEvent"] === true;
}

export function isExpandedSubProcess(element: BpmnShape): boolean {
  const bo = boOf(element);
  if (!is(bo, "bpmn:SubProcess") && !is(bo, "bpmn:Transaction")) return false;
  return element.collapsed !== true;
}

/** Containers that carry `flowElements`. */
export function isFlowElementContainerBo(
  bo: ModdleElement | undefined,
): boolean {
  return isAny(bo, [
    "bpmn:Process",
    "bpmn:SubProcess",
    "bpmn:AdHocSubProcess",
    "bpmn:Transaction",
  ]);
}

// ---------------------------------------------------------------------------
// Container resolution — the core of §2.3.1
// ---------------------------------------------------------------------------

/**
 * The semantic container whose `flowElements` take in a node under `parent`.
 *
 * This is the function the distinction from plan §2.3.1 hinges on:
 *
 *   - target is a **lane** → the container is the process *behind* the lane;
 *     `flowElements` does not change, only `flowNodeRef`.
 *   - target is a **participant** → the container is its `processRef`.
 *   - target is a **SubProcess** → the container is the SubProcess itself;
 *     `flowElements` actually changes.
 *   - target is the **root** → process or collaboration.
 */
export function semanticContainerOf(
  parent: BpmnParent | undefined,
): ModdleElement | undefined {
  let current: BpmnParent | undefined = parent;
  while (current) {
    const bo = boOf(current);
    if (bo) {
      if (isFlowElementContainerBo(bo)) return bo;
      if (is(bo, "bpmn:Participant")) {
        const process = bo["processRef"];
        if (isModdleElement(process)) return process;
      }
      if (is(bo, "bpmn:Collaboration")) return bo;
    }
    current = current.parent;
  }
  return undefined;
}

/** The `bpmn:Participant` a graphical element lies in, if there is one. */
export function participantOf(
  element: BpmnElement | undefined,
): BpmnShape | undefined {
  let current: BpmnParent | undefined = element?.parent;
  while (current) {
    if (is(boOf(current), "bpmn:Participant")) return current as BpmnShape;
    current = current.parent;
  }
  return undefined;
}

/** The enclosing `bpmn:Collaboration`, if the diagram has one. */
export function collaborationOf(
  definitions: ModdleElement,
): ModdleElement | undefined {
  return asArray(definitions["rootElements"]).find((e) =>
    is(e, "bpmn:Collaboration"),
  );
}

/**
 * Which list of the container does an element belong in?
 *
 * `flowElements` for nodes and sequence flows, `artifacts` for annotations
 * and groups, `messageFlows`/`participants` for the collaboration.
 */
export function containmentProperty(bo: ModdleElement): string {
  if (is(bo, "bpmn:MessageFlow")) return "messageFlows";
  if (is(bo, "bpmn:Participant")) return "participants";
  if (is(bo, "bpmn:Artifact")) return "artifacts";
  if (is(bo, "bpmn:FlowElement")) return "flowElements";
  return "flowElements";
}

/**
 * Inserts `child` into the matching list of `container` and sets `$parent`.
 * Returns a function that undoes exactly that — the basis of this layer's
 * undo correctness (see `BpmnUpdater`).
 */
export function addToContainer(
  container: ModdleElement,
  child: ModdleElement,
  property = containmentProperty(child),
  index?: number,
): () => void {
  const existing = container[property];
  const list: unknown[] = Array.isArray(existing) ? existing : [];
  if (!Array.isArray(existing)) container[property] = list;

  if (list.includes(child)) {
    // Already in — nothing to do, but the way back must still be right.
    const previousParent = child["$parent"];
    child["$parent"] = container;
    return () => {
      child["$parent"] = previousParent;
    };
  }

  const at =
    index === undefined
      ? list.length
      : Math.max(0, Math.min(index, list.length));
  list.splice(at, 0, child);
  const previousParent = child["$parent"];
  child["$parent"] = container;

  return () => {
    const position = list.indexOf(child);
    if (position !== -1) list.splice(position, 1);
    child["$parent"] = previousParent;
  };
}

/** Removes `child` from the list; the return value restores position and `$parent`. */
export function removeFromContainer(
  container: ModdleElement,
  child: ModdleElement,
  property = containmentProperty(child),
): () => void {
  const list = container[property];
  if (!Array.isArray(list)) return () => undefined;
  const index = list.indexOf(child);
  if (index === -1) return () => undefined;
  list.splice(index, 1);
  const previousParent = child["$parent"];
  child["$parent"] = undefined;
  return () => {
    list.splice(Math.min(index, list.length), 0, child);
    child["$parent"] = previousParent;
  };
}

/** Inserts into a reference list (`incoming`, `outgoing`, `flowNodeRef`). */
export function addRef(
  owner: ModdleElement,
  property: string,
  target: ModdleElement,
): () => void {
  const existing = owner[property];
  const list: unknown[] = Array.isArray(existing) ? existing : [];
  if (!Array.isArray(existing)) owner[property] = list;
  if (list.includes(target)) return () => undefined;
  list.push(target);
  return () => {
    const index = list.indexOf(target);
    if (index !== -1) list.splice(index, 1);
  };
}

export function removeRef(
  owner: ModdleElement,
  property: string,
  target: ModdleElement,
): () => void {
  const list = owner[property];
  if (!Array.isArray(list)) return () => undefined;
  const index = list.indexOf(target);
  if (index === -1) return () => undefined;
  list.splice(index, 1);
  return () => {
    list.splice(Math.min(index, list.length), 0, target);
  };
}

/** Sets a property and returns the way back. */
export function setProperty(
  owner: ModdleElement,
  property: string,
  value: unknown,
): () => void {
  const previous = owner[property];
  const existed = property in owner;
  owner[property] = value;
  return () => {
    if (existed) {
      owner[property] = previous;
    } else {
      delete owner[property];
    }
  };
}

// ---------------------------------------------------------------------------
// Graphics
// ---------------------------------------------------------------------------

export function connectionsOf(element: BpmnElement): BpmnConnection[] {
  return [...element.incoming, ...element.outgoing];
}

/** All descendants of a graphical element, leaves first. */
export function descendants(element: BpmnElement): BpmnElement[] {
  const out: BpmnElement[] = [];
  const visit = (node: BpmnElement): void => {
    const children = (node as BpmnShape).children;
    if (Array.isArray(children)) {
      for (const child of children) visit(child);
    }
    const attachers = (node as BpmnShape).attachers;
    if (Array.isArray(attachers)) {
      for (const attacher of attachers) {
        if (!out.includes(attacher)) visit(attacher);
      }
    }
    if (node !== element) out.push(node);
  };
  visit(element);
  return out;
}
