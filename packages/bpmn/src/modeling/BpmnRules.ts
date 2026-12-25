/**
 * `BpmnRules` — what may be connected to what, what may go where (brief,
 * item 3).
 *
 * The rules are the only place in the layer where an error is *not* silent:
 * the user notices a rule that is too strict immediately, one that is too
 * lax produces a model that the invariant checker then complains about. Both
 * are visible. That is why they are deliberately formulated **narrowly**
 * here — when in doubt, forbid — and the exceptions are justified one by one.
 *
 * The basis is BPMN 2.0, §7.3 and §10 (sequence-flow connectivity):
 *
 *  - no incoming sequence flow at the start event, no outgoing one at the
 *    end event;
 *  - sequence flows **only within one pool**, message flows **only between**
 *    pools;
 *  - boundary events only on activities;
 *  - data associations only between activity and data object;
 *  - an event sub-process (`triggeredByEvent`) has neither incoming nor
 *    outgoing sequence flows.
 *
 * `diagram-js` supplies the `RuleProvider` framework; it asks the questions
 * (`canConnect`, `canMove`, …), the answers are here.
 */

import RuleProvider from "diagram-js/lib/features/rules/RuleProvider.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import { DEFAULT_SIZES } from "./BpmnFactory";
import { isCollapsedDi } from "./di";
import { isLaneShape, isParticipantShape } from "./lanes";
import type {
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ModdleElement,
} from "./types";
import {
  boOf,
  is,
  isAny,
  isConnectionElement,
  isEventSubProcess,
  isLabel,
  isShapeElement,
  participantOf,
} from "./util";

export interface ConnectionSuggestion {
  readonly type: string;
  readonly [key: string]: unknown;
}

export type ConnectionRuleResult = ConnectionSuggestion | boolean | null;

/** Types that may be placed in a process at all. */
const PLACEABLE = [
  "bpmn:FlowNode",
  "bpmn:DataObjectReference",
  "bpmn:DataStoreReference",
  "bpmn:TextAnnotation",
  "bpmn:Group",
] as const;

export class BpmnRules extends RuleProvider {
  static $inject = ["eventBus"];

  constructor(eventBus: EventBus) {
    super(eventBus);
  }

  override init(): void {
    this.addRule("connection.create", (context: unknown) => {
      const c = context as { source?: BpmnElement; target?: BpmnElement };
      return canConnect(c.source, c.target);
    });

    this.addRule("connection.reconnect", (context: unknown) => {
      const c = context as {
        connection?: BpmnElement;
        source?: BpmnElement;
        target?: BpmnElement;
      };
      return canReconnect(c.connection, c.source, c.target);
    });

    this.addRule("connection.updateWaypoints", () => true);

    // [ARCTOS-FULL-2026-08-31 · OP-023/OP-025] Before `canDrop` there used to
    // be a shortcut here: `if (canAttach([c.shape], target) === "attach")
    // return true;`. It was wrong twice over.
    //
    // (a) **`diagram-js` asks about attaching first anyway.**
    // `features/create/Create.js` checks `shape.attach` and only when that
    // refuses, `shape.create`. The shortcut thus answered a question that is
    // not asked of this rule at all.
    //
    // (b) **It allowed dropping where only attaching would be permissible.**
    // A `bpmn:IntermediateThrowEvent` is an attach candidate; every activity
    // is a permissible host. So `shape.create` returned `true` for
    // "intermediate event onto an activity", but the caller called
    // `modeling.createShape(shape, position, parent)` **without** `isAttach` —
    // the event ended up as an ordinary child *inside* the sub-process instead
    // of on its edge, and the actual check `canDrop` never ran. Its
    // prohibition "a collapsed sub-process accepts nothing" was thereby
    // ineffective.
    //
    // Measured in the comparison run: `createShape(bpmn:IntermediateThrowEvent,
    // in Sub_Pruefung)` on `synth-boundary-events` — ARCTOS executed it,
    // the reference refused (`outcome/createShape/applied-vs-rejected`, 2×).
    // The `IntermediateThrowEvent_1` created this way then sat inside a
    // collapsed sub-process, was visible on no level and reappeared as
    // `candidate-set/*/more-ours` (2×) — the one element too many that the
    // report `STUFE2-D` §2.5 attributed to a `connect`+`undo`.
    this.addRule("shape.create", (context: unknown) => {
      const c = context as {
        shape?: BpmnShape;
        parent?: BpmnParent;
        target?: BpmnParent;
        source?: BpmnElement;
      };
      const target = c.target ?? c.parent;
      if (!c.shape || !target) return false;
      return canDrop(c.shape, target);
    });

    this.addRule("shape.attach", (context: unknown) => {
      const c = context as { shape?: BpmnShape; target?: BpmnParent };
      if (!c.shape || !c.target) return false;
      return canAttach([c.shape], c.target);
    });

    this.addRule("elements.create", (context: unknown) => {
      const c = context as { elements?: BpmnElement[]; target?: BpmnParent };
      if (!c.elements || !c.target) return false;
      return c.elements.every((element) =>
        isConnectionElement(element) || isLabel(element)
          ? true
          : canDrop(element as BpmnShape, c.target as BpmnParent) === true,
      );
    });

    this.addRule("elements.move", (context: unknown) => {
      const c = context as {
        shapes?: BpmnElement[];
        target?: BpmnParent;
        position?: { x: number; y: number };
      };
      return canMove(c.shapes ?? [], c.target);
    });

    this.addRule("shape.resize", (context: unknown) => {
      const c = context as { shape?: BpmnShape; newBounds?: unknown };
      if (!c.shape) return false;
      return canResize(c.shape);
    });

    // Align, distribute, copy.
    //
    // They are here because `CommandStack.canExecute` hard-returns `false`
    // for a command **without a handler**: a rule that is not formulated
    // forbids the function, it does not allow it. Without these three lines
    // "align", "distribute" and the **entire clipboard** remain silently
    // ineffective (Finding 1 from `STUFE2-B1-EDITOR.md` §6).
    this.addRule("elements.align", (context: unknown) => {
      const c = context as { elements?: BpmnElement[] };
      return (c.elements ?? []).filter(canAlign);
    });
    this.addRule("elements.distribute", (context: unknown) => {
      const c = context as { elements?: BpmnElement[] };
      return (c.elements ?? []).filter(canAlign);
    });
    this.addRule("element.copy", (context: unknown) => {
      const c = context as { element?: BpmnElement };
      return canCopy(c.element);
    });

    this.addRule("elements.delete", (context: unknown) => {
      const c = context as { elements?: BpmnElement[] };
      // Everything may be deleted **except** the root; deleting the cascade
      // (edges, labels, boundary events) is done by the handlers, not the
      // rules.
      return (c.elements ?? []).filter(
        (element) => element.parent !== undefined,
      );
    });

    this.addRule("shape.replace", (context: unknown) => {
      const c = context as {
        element?: BpmnShape;
        oldShape?: BpmnShape;
        newData?: { type?: string };
      };
      return canReplace(c.oldShape ?? c.element, c.newData?.type);
    });

    this.addRule("shape.toggleCollapse", (context: unknown) => {
      const c = context as { shape?: BpmnShape };
      return isAny(boOf(c.shape), ["bpmn:SubProcess", "bpmn:Transaction"]);
    });
  }
}

export default BpmnRules;

// ---------------------------------------------------------------------------
// Connecting
// ---------------------------------------------------------------------------

/** Is the element a node at which an edge may end? */
function isConnectable(element: BpmnElement | undefined): boolean {
  if (!element || isLabel(element) || isConnectionElement(element))
    return false;
  return true;
}

/**
 * May a **sequence flow** run from `source` to `target`?
 *
 * The five prohibitions of the specification, each checked individually, so
 * that a regression test can show *which* one applied.
 */
export function canConnectSequenceFlow(
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): boolean {
  const sourceBo = boOf(source);
  const targetBo = boOf(target);
  if (!sourceBo || !targetBo) return false;
  if (source === target) return false;

  // (1) both must be flow nodes
  if (!is(sourceBo, "bpmn:FlowNode") || !is(targetBo, "bpmn:FlowNode")) {
    return false;
  }

  // (2) the end event has no outgoing flow, the start event no incoming one
  if (is(sourceBo, "bpmn:EndEvent")) return false;
  if (is(targetBo, "bpmn:StartEvent")) return false;

  // (3) boundary events are only the source, never the target of a sequence flow
  if (is(targetBo, "bpmn:BoundaryEvent")) return false;

  // (4) event sub-processes are attached to no sequence flow
  if (isEventSubProcess(sourceBo) || isEventSubProcess(targetBo)) return false;

  // (5) only within the same pool and the same container
  if (participantOf(source) !== participantOf(target)) return false;
  if (containerOf(source) !== containerOf(target)) return false;

  return true;
}

/** The graphical container whose `flowElements` a node belongs to. */
function containerOf(element: BpmnElement | undefined): BpmnParent | undefined {
  let current: BpmnParent | undefined = element?.parent;
  while (current) {
    if (isLaneShape(current)) {
      current = current.parent;
      continue;
    }
    return current;
  }
  return undefined;
}

/**
 * May a **message flow** run? Only between different pools, and only from/to
 * elements that can send or receive messages.
 */
export function canConnectMessageFlow(
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): boolean {
  const sourceBo = boOf(source);
  const targetBo = boOf(target);
  if (!sourceBo || !targetBo || source === target) return false;

  const sourcePool = isParticipantShape(source)
    ? source
    : participantOf(source);
  const targetPool = isParticipantShape(target)
    ? target
    : participantOf(target);
  if (!sourcePool || !targetPool) return false;
  if (sourcePool === targetPool) return false;

  return isMessageFlowSource(sourceBo) && isMessageFlowTarget(targetBo);
}

/**
 * A message flow has a **direction**, and so does an event.
 *
 * Until the divergence work there was a single function here,
 * `isMessageEndpoint`, which allowed start, end, intermediate catch and
 * intermediate throw events on **both** sides. With that, `Task → EndEvent`
 * across the pool boundary went through — measured in the comparison run
 * (`Task_Bank_Entscheiden → End_Kunde` in `synth-collaboration-pools-lanes`),
 * refused by `bpmn-js`.
 *
 * **The verdict does not come from the reference but from the metamodel.**
 * BPMN 2.0 only lets a message flow run between elements that process
 * messages in the respective direction: a *throwing* event (end,
 * intermediate throw) may send, a *catching* one (start, intermediate catch)
 * may receive. A message flow **onto** an end event would mean "this event
 * receives a message" — an end event receives nothing, it terminates.
 * Reference and specification agree; ARCTOS was the outlier.
 *
 * A boundary event is excluded on both sides: it hangs on an activity and is
 * triggered by its course, not by a message across the pool boundary.
 *
 * What was **not** adopted is the additional strictness of `bpmn-js` of
 * requiring a `bpmn:MessageEventDefinition`: it also allows an event
 * **without** any event definition (`hasEventDefinitionOrNone`), and a
 * freshly drawn intermediate event does not have one yet. Whoever creates the
 * message afterwards should be allowed to draw the edge first.
 */
function isMessageFlowSource(bo: ModdleElement): boolean {
  if (is(bo, "bpmn:Participant")) return true;
  if (is(bo, "bpmn:BoundaryEvent")) return false;
  // Throwing: EndEvent and IntermediateThrowEvent.
  if (is(bo, "bpmn:Event")) return is(bo, "bpmn:ThrowEvent");
  return is(bo, "bpmn:Activity");
}

function isMessageFlowTarget(bo: ModdleElement): boolean {
  if (is(bo, "bpmn:Participant")) return true;
  if (is(bo, "bpmn:BoundaryEvent")) return false;
  // Catching: StartEvent and IntermediateCatchEvent.
  if (is(bo, "bpmn:Event")) return is(bo, "bpmn:CatchEvent");
  return is(bo, "bpmn:Activity");
}

/** Association to/from a text annotation. */
export function canConnectAssociation(
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): boolean {
  const sourceBo = boOf(source);
  const targetBo = boOf(target);
  if (!sourceBo || !targetBo || source === target) return false;
  return (
    is(sourceBo, "bpmn:TextAnnotation") || is(targetBo, "bpmn:TextAnnotation")
  );
}

function isDataElement(bo: ModdleElement | undefined): boolean {
  return isAny(bo, ["bpmn:DataObjectReference", "bpmn:DataStoreReference"]);
}

/** Data association: activity ↔ data object, in both directions. */
export function canConnectDataAssociation(
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): "bpmn:DataInputAssociation" | "bpmn:DataOutputAssociation" | false {
  const sourceBo = boOf(source);
  const targetBo = boOf(target);
  if (!sourceBo || !targetBo || source === target) return false;
  if (isDataElement(sourceBo) && is(targetBo, "bpmn:Activity")) {
    return "bpmn:DataInputAssociation";
  }
  if (is(sourceBo, "bpmn:Activity") && isDataElement(targetBo)) {
    return "bpmn:DataOutputAssociation";
  }
  return false;
}

/**
 * The answer to `connection.create`: the edge type that would be created
 * here, or `false`.
 *
 * The order is significant — sequence flow before message flow, otherwise a
 * sequence flow would never be proposed between two tasks of the same pool.
 */
export function canConnect(
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): ConnectionRuleResult {
  if (!isConnectable(source) || !isConnectable(target)) return false;

  if (canConnectSequenceFlow(source, target)) {
    return { type: "bpmn:SequenceFlow" };
  }
  const dataAssociation = canConnectDataAssociation(source, target);
  if (dataAssociation) return { type: dataAssociation };
  if (canConnectMessageFlow(source, target))
    return { type: "bpmn:MessageFlow" };
  if (canConnectAssociation(source, target))
    return { type: "bpmn:Association" };
  return false;
}

/** Reconnecting is allowed if the new combination carries the same edge type. */
export function canReconnect(
  connection: BpmnElement | undefined,
  source: BpmnElement | undefined,
  target: BpmnElement | undefined,
): boolean {
  const bo = boOf(connection);
  if (!bo) return false;
  const suggestion = canConnect(source, target);
  if (suggestion === false || suggestion === null || suggestion === true) {
    return false;
  }
  return suggestion.type === bo.$type;
}

// ---------------------------------------------------------------------------
// Placing and moving
// ---------------------------------------------------------------------------

/** May `shape` be dropped into `target`? */
export function canDrop(
  shape: BpmnShape | undefined,
  target: BpmnParent | undefined,
): boolean {
  const bo = boOf(shape);
  const targetBo = boOf(target);
  if (!shape || !bo || !target) return false;
  if (isLabel(shape)) return true;

  // Boundary events only get to their place via `attach`.
  if (is(bo, "bpmn:BoundaryEvent")) return false;

  // Pools lie exclusively on the root — **and** only if the root is already
  // a `bpmn:Collaboration`.
  //
  // The transition "process becomes a collaboration as soon as the first
  // pool is created" (and the reverse collapse when the last pool is
  // deleted, Plan §2.3.1) changes the **root element of the level**. That is
  // an operation across all three trees and is not built in this stage.
  // Forbidding it here is the honest option: the user gets a "not possible"
  // instead of a pool that appears in the editor and is missing from the
  // file.
  if (is(bo, "bpmn:Participant")) {
    // On the root — and on both kinds of root. If there is still a
    // `bpmn:Process` there, `ParticipantBehavior` converts it into a
    // `bpmn:Collaboration` when the first pool is created.
    if (target.parent !== undefined) return false;
    return is(targetBo, "bpmn:Collaboration") || is(targetBo, "bpmn:Process");
  }

  // Lanes lie in a pool or in a lane.
  if (is(bo, "bpmn:Lane")) {
    return isParticipantShape(target) || isLaneShape(target);
  }

  if (!isAny(bo, PLACEABLE)) return false;

  // Anything that may go into the pool may also go into a lane.
  if (isLaneShape(target)) return true;
  if (isParticipantShape(target)) return true;

  if (targetBo && isAny(targetBo, ["bpmn:SubProcess", "bpmn:Transaction"])) {
    // A collapsed sub-process accepts nothing — otherwise elements would arise
    // that are visible on no level.
    if ((target as BpmnShape).collapsed === true) return false;
    if (isCollapsedDi(target.di)) return false;
    return true;
  }

  if (targetBo && isAny(targetBo, ["bpmn:Process", "bpmn:Collaboration"])) {
    // Only pools belong in a collaboration.
    return !is(targetBo, "bpmn:Collaboration");
  }

  // Root without businessObject (implicit root): allowed.
  return target.parent === undefined;
}

/**
 * May `shapes` be attached to `target`? The answer `"attach"` is the
 * convention of `diagram-js`: it means "yes, and as an attachment".
 */
export function canAttach(
  shapes: readonly BpmnElement[],
  target: BpmnParent | undefined,
): "attach" | false {
  if (shapes.length !== 1) return false;
  const shape = shapes[0];
  if (!shape || !isShapeElement(shape) || !target) return false;

  const bo = boOf(shape);
  const targetBo = boOf(target);
  if (!bo || !targetBo) return false;

  // Only boundary events (and intermediate events that become them in the
  // process) attach — and only to activities.
  if (
    !isAny(bo, [
      "bpmn:BoundaryEvent",
      "bpmn:IntermediateThrowEvent",
      "bpmn:IntermediateCatchEvent",
    ])
  ) {
    return false;
  }
  if (!is(targetBo, "bpmn:Activity")) return false;
  if (shape === target) return false;

  // Three activities to which **no** boundary event belongs. The rule
  // "target is an activity" alone is too coarse; the comparison run against
  // `bpmn-js` showed the gap (verification report §3.7), and the
  // specification sides with the reference — so it is not an imitation but
  // a correction.
  //
  // (1) **Event sub-process.** It is triggered by its start event, not by a
  //     sequence flow, and has neither edge nor boundary contact.
  if (isEventSubProcess(targetBo)) return false;

  // (2) **Compensation activity.** It runs outside the normal flow; an event
  //     on its edge would have no triggering context.
  if (targetBo["isForCompensation"] === true) return false;

  // (3) **Receive task behind an event-based gateway.** There the gateway
  //     already decides on the incoming event; an additional boundary event
  //     would be a second, contradictory trigger.
  if (is(targetBo, "bpmn:ReceiveTask") && followsEventBasedGateway(target)) {
    return false;
  }

  return "attach";
}

/** Does this element have an incoming flow from an event-based gateway? */
function followsEventBasedGateway(element: BpmnParent): boolean {
  const incoming = (element as { incoming?: unknown }).incoming;
  if (!Array.isArray(incoming)) return false;
  return incoming.some((connection) => {
    const source = (connection as { source?: BpmnElement }).source;
    return is(boOf(source), "bpmn:EventBasedGateway");
  });
}

/**
 * `elements.move`: all moved elements must be permissible in the target.
 *
 * Lanes are the special case — they must not leave their pool, because their
 * `flowNodeRef` would otherwise point to nodes of a foreign process
 * (`LANE_REF_FOREIGN_PROCESS`).
 */
export function canMove(
  elements: readonly BpmnElement[],
  target: BpmnParent | undefined,
): boolean {
  if (elements.length === 0) return false;
  if (!target) return true; // Moving within the previous container

  for (const element of elements) {
    if (isLabel(element)) continue;
    if (isConnectionElement(element)) continue;
    if (!isShapeElement(element)) return false;

    const bo = boOf(element);
    if (is(bo, "bpmn:Lane")) {
      const pool = participantOf(element);
      const targetPool = isParticipantShape(target)
        ? target
        : participantOf(target);
      if (pool !== targetPool) return false;
      continue;
    }
    if (is(bo, "bpmn:BoundaryEvent")) {
      // A boundary event moves only with its host or via `attach`.
      if (element.parent === target) continue;
      return false;
    }
    if (!canDrop(element, target)) return false;
  }
  return true;
}

/**
 * May this element be replaced by the given type?
 *
 * The structural carriers are forbidden: "replacing" a pool or a lane would
 * mean re-hanging the process behind it, its lane hierarchy and the
 * `flowNodeRef` assignments of all nodes — that is not a type change but a
 * restructuring of the diagram, and it is not part of this stage.
 */
export function canReplace(
  element: BpmnShape | undefined,
  newType: string | undefined,
): boolean {
  const bo = boOf(element);
  if (!bo || typeof newType !== "string" || newType === "") return false;
  if (isAny(bo, ["bpmn:Participant", "bpmn:Lane"])) return false;
  // The target type must itself be placeable — a `bpmn:Participant` as
  // target would be the same restructuring from the other side.
  if (newType === "bpmn:Participant" || newType === "bpmn:Lane") return false;
  return true;
}

const RESIZABLE = [
  "bpmn:SubProcess",
  "bpmn:Transaction",
  "bpmn:AdHocSubProcess",
  "bpmn:Participant",
  "bpmn:Lane",
  "bpmn:Group",
  "bpmn:TextAnnotation",
] as const;

/**
 * What can be resized — and how small may it become?
 *
 * The answer is deliberately **not** a bare `true`: `diagram-js` reads the
 * lower limit from `context.minDimensions` and assumes 10 × 10 if none is
 * given. A pool of 10 × 10 is no longer a pool — it shows neither its name
 * nor its lanes, and the lane assignment then computes every node out of it.
 * The lower limit is therefore a **rule** and not a question of the user
 * interface; until now it was in the editor layer (`STUFE2-B1-EDITOR.md` §6,
 * Finding 2), and it belongs here.
 *
 * The result can be used as a truth value (`false` or an object), just as
 * `canConnect` already does with its edge proposal.
 */
export type ResizeRuleResult = false | { readonly minDimensions: Dimensions };

export interface Dimensions {
  readonly width: number;
  readonly height: number;
}

export function canResize(shape: BpmnShape | undefined): ResizeRuleResult {
  const bo = boOf(shape);
  if (!bo || !isAny(bo, RESIZABLE)) return false;
  return { minDimensions: minDimensionsFor(shape as BpmnShape) };
}

/**
 * Minimum dimensions per type.
 *
 * Containers are limited to a fraction of their default size: small enough
 * that restructuring remains possible, large enough that label and content
 * still have room. Derived from {@link DEFAULT_SIZES} of the same layer, so
 * that there is no second truth about element sizes.
 */
export function minDimensionsFor(shape: BpmnShape | undefined): Dimensions {
  const bo = boOf(shape);
  const type = bo?.$type ?? shape?.type ?? "";
  if (isAny(bo, ["bpmn:Participant", "bpmn:Lane"])) {
    return { width: 300, height: 60 };
  }
  if (is(bo, "bpmn:TextAnnotation")) return { width: 50, height: 30 };
  if (
    isAny(bo, [
      "bpmn:Group",
      "bpmn:SubProcess",
      "bpmn:Transaction",
      "bpmn:AdHocSubProcess",
    ])
  ) {
    return { width: 140, height: 120 };
  }
  const fallback = DEFAULT_SIZES[type];
  if (fallback) {
    return {
      width: Math.max(36, Math.round(fallback.width / 2)),
      height: Math.max(36, Math.round(fallback.height / 2)),
    };
  }
  return { width: 50, height: 50 };
}

// ---------------------------------------------------------------------------
// Align, distribute, copy
// ---------------------------------------------------------------------------

/**
 * What can be aligned and distributed.
 *
 * Purely structural: no edges (their geometry follows the nodes), no labels
 * (they follow their target), no frames (pools, lanes, groups — they *are*
 * the grid that things are aligned to; an aligned pool would shift the lane
 * assignment of all nodes inside it).
 */
export function canAlign(element: BpmnElement | undefined): boolean {
  if (!element || element.parent === undefined) return false;
  const shape = element as BpmnShape;
  if (typeof shape.width !== "number") return false;
  if (shape.labelTarget !== undefined) return false;
  if (shape.isFrame === true) return false;
  return !isAny(boOf(element), ["bpmn:Participant", "bpmn:Lane", "bpmn:Group"]);
}

/**
 * Everything except the root is copied.
 *
 * What may happen to a copied element afterwards is decided by
 * `elements.create` on pasting — formulating a second opinion about it here
 * would be the beginning of two truths.
 */
export function canCopy(element: BpmnElement | undefined): boolean {
  return element !== undefined && element.parent !== undefined;
}
