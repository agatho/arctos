/**
 * `shape.replace` — type change of an element.
 *
 * The building block without which the ContextPad cannot be built: "task →
 * user task", "event → timer event", "gateway → parallel gateway".
 * `diagram-js` ships a generic `ReplaceShapeHandler` that creates, re-hangs
 * and deletes. What it **cannot** do is everything that BPMN makes special
 * about it — and that is exactly the list at which the three trees drift
 * apart if you forget it:
 *
 *  1. **Take over properties**, but only those that the *new* type knows at
 *     all according to the metamodel. Whoever copies blindly writes a
 *     property onto an object whose descriptor does not carry it — `moddle`
 *     accepts it in memory and leaves it out on export. That is the same
 *     silent kind of error as a node in `collaboration.flowElements`.
 *  2. **Take `extensionElements` along.** `arctos:grcMetadata` hangs there. A
 *     type change that loses the GRC data is the most expensive data loss
 *     imaginable for this undertaking.
 *  3. **Keep the ID.** ARCTOS references BPMN elements from the database by
 *     their ID (risks, controls, comments, simulation data). `bpmn-js`
 *     assigns a new one on replacing — that is without consequence there and
 *     not here. Whoever wants a new ID says so (`hints.newId`).
 *  4. **Re-hang boundary events.** The generic handler takes `children`
 *     along, but not `attachers`. A host whose attachers disappear on a type
 *     change loses their error paths along with them.
 *  5. **Set the event definition** — in *one* command, not in two (see
 *     `ElementFactory.applyEventDefinition`).
 *
 * Implemented as a composite command: all the work runs in
 * `preExecute`/`postExecute` via existing modelling operations. The inverse
 * is thus the sum of tested inverses, and a single `undo` reverts the type
 * change completely.
 */

import type { BpmnFactory } from "../BpmnFactory";
import type { BpmnElementFactory } from "../ElementFactory";
import type {
  Bounds,
  BpmnConnection,
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ModdleElement,
} from "../types";
import { boOf, is, isModdleElement, isShapeElement } from "../util";

interface ModelingLike {
  createShape(
    shape: Record<string, unknown>,
    position: { x: number; y: number } | Bounds,
    target: BpmnParent,
    hints?: Record<string, unknown>,
  ): BpmnShape;
  moveElements(
    shapes: BpmnElement[],
    delta: { x: number; y: number },
    target?: BpmnParent,
    hints?: Record<string, unknown>,
  ): void;
  removeShape(shape: BpmnShape): void;
  updateAttachment(shape: BpmnShape, host?: BpmnShape): void;
  updateProperties(
    element: BpmnElement,
    properties: Record<string, unknown>,
  ): void;
  reconnectStart(
    connection: BpmnConnection,
    newSource: BpmnElement,
    docking: { x: number; y: number },
    hints?: Record<string, unknown>,
  ): void;
  reconnectEnd(
    connection: BpmnConnection,
    newTarget: BpmnElement,
    docking: { x: number; y: number },
    hints?: Record<string, unknown>,
  ): void;
}

interface RulesLike {
  allowed(action: string, context?: unknown): unknown;
}

export interface ReplaceShapeContext {
  oldShape: BpmnShape;
  /** Target type and optional geometry/event definition. */
  newData: {
    type: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    eventDefinitionType?: string;
    [key: string]: unknown;
  };
  hints?: {
    /** Take children along. Default `true`. */
    moveChildren?: boolean;
    /** Assign a new ID instead of keeping the old one. Default `false`. */
    newId?: boolean;
    [key: string]: unknown;
  };
  newShape?: BpmnShape;
}

/**
 * Properties that are **never** taken over, because they carry structure and
 * not content. They are set by the commands that hang the new node in — a
 * copy would enter them twice.
 */
const STRUCTURAL: ReadonlySet<string> = new Set([
  "id",
  "$type",
  "$parent",
  "$instanceOf",
  "di",
  "flowElements",
  "artifacts",
  "laneSets",
  "lanes",
  "childLaneSet",
  "flowNodeRef",
  "incoming",
  "outgoing",
  "attachedToRef",
  "sourceRef",
  "targetRef",
  "processRef",
  "default",
  "dataInputAssociations",
  "dataOutputAssociations",
  "participants",
  "messageFlows",
]);

/**
 * The property names that the descriptor of the target type knows.
 *
 * `moddle` attaches a `$descriptor` with the complete property list of the
 * type to every element it creates. That is the only reliable information
 * about what the new type can carry at all — and without it, only guessing
 * remains.
 */
function knownProperties(bo: ModdleElement): Set<string> | undefined {
  const descriptor = (bo as { $descriptor?: unknown }).$descriptor;
  if (typeof descriptor !== "object" || descriptor === null) return undefined;
  const properties = (descriptor as { properties?: unknown }).properties;
  if (!Array.isArray(properties)) return undefined;
  const out = new Set<string>();
  for (const property of properties) {
    const name = (property as { name?: unknown }).name;
    if (typeof name === "string") out.add(name);
  }
  return out;
}

/**
 * Transfers content from the old to the new semantic object.
 *
 * `$attrs` (unknown attributes of third-party tools) moves along flat — Z-C
 * requires that nothing is lost, and a type change is no reason to throw
 * away a `camunda:` entry that we cannot interpret.
 */
export function copySemanticProperties(
  oldBo: ModdleElement,
  newBo: ModdleElement,
  clone: CloneFn,
): void {
  const known = knownProperties(newBo);

  for (const key of Object.keys(oldBo)) {
    if (STRUCTURAL.has(key)) continue;
    if (key === "$attrs") continue;
    if (key.startsWith("$")) continue;
    if (known && !known.has(key)) continue;
    // An event definition is only taken over if the caller has not specified
    // one of their own; the caller decides that, not this copy.
    if (key === "eventDefinitions" && newBo["eventDefinitions"] !== undefined) {
      continue;
    }
    const value = oldBo[key];
    if (value === undefined) continue;
    newBo[key] = copyValue(value, newBo, clone);
  }

  // `$attrs` is a pure getter on `moddle`'s `Base` — assigning does not
  // work, writing into it does. The content has to go along: that is where
  // the attributes of third-party tools are, which this engine does not
  // interpret and, according to Z-C, must nevertheless not lose.
  const attrs = oldBo["$attrs"];
  const target = newBo["$attrs"];
  if (
    typeof attrs === "object" &&
    attrs !== null &&
    typeof target === "object" &&
    target !== null
  ) {
    Object.assign(target, attrs);
  }
}

export type CloneFn = (type: string) => ModdleElement;

/**
 * Copies a property value — subtrees as **a copy of their own**, not as a
 * shared reference.
 *
 * That is not caution but the consequence of a finding of our own invariant
 * checker: if `extensionElements` is shared and its `$parent` is bent over
 * to the new object, then after an **undo** it points to an object that is
 * no longer in the tree (`PARENT_LINK_BROKEN`). The forward path looked
 * right, the way back did not — exactly the asymmetry that this layer
 * otherwise counters with ways back and that here, in a composite command,
 * can only be avoided by copying.
 *
 * The price is object identity: after the type change `arctos:grcMetadata`
 * is an equivalent but different object. For the export that is without
 * consequence (content is compared), and for the database too — what counts
 * there is the **element ID**, and that stays.
 */
function copyValue(
  value: unknown,
  parent: ModdleElement,
  clone: CloneFn,
): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => copyValue(entry, parent, clone));
  }
  if (!isModdleElement(value)) return value;

  const copy = clone(value.$type);
  for (const key of Object.keys(value)) {
    if (key === "$parent" || key === "$type" || key === "$attrs") continue;
    if (key.startsWith("$")) continue;
    const inner = value[key];
    if (inner === undefined) continue;
    copy[key] = copyValue(inner, copy, clone);
  }
  const attrs = value["$attrs"];
  const target = copy["$attrs"];
  if (
    typeof attrs === "object" &&
    attrs !== null &&
    typeof target === "object" &&
    target !== null
  ) {
    Object.assign(target, attrs);
  }
  copy["$parent"] = parent;
  return copy;
}

export class ReplaceShapeHandler {
  static $inject = ["modeling", "rules", "elementFactory", "bpmnFactory"];

  constructor(
    private readonly modeling: ModelingLike,
    private readonly rules: RulesLike,
    private readonly elementFactory: BpmnElementFactory,
    private readonly bpmnFactory: BpmnFactory,
  ) {}

  preExecute(context: ReplaceShapeContext): void {
    const oldShape = context.oldShape;
    const hints = context.hints ?? {};
    const oldBo = boOf(oldShape);
    if (!oldBo) return;

    const parent = oldShape.parent;
    if (!parent) return;

    const oldBounds: Bounds = {
      x: oldShape.x,
      y: oldShape.y,
      width: oldShape.width,
      height: oldShape.height,
    };

    // (1) new semantic object including graphics — one command.
    const attrs: Record<string, unknown> = {
      type: context.newData.type,
      width: context.newData.width ?? oldBounds.width,
      height: context.newData.height ?? oldBounds.height,
    };
    if (context.newData.eventDefinitionType !== undefined) {
      attrs["eventDefinitionType"] = context.newData.eventDefinitionType;
    }
    const template = this.elementFactory.createShape(attrs);
    const newBo = boOf(template);
    if (newBo) {
      copySemanticProperties(oldBo, newBo, (type) =>
        this.bpmnFactory.moddle.create(type, {}),
      );
    }

    const position = {
      x: (context.newData.x ?? oldBounds.x) + (attrs["width"] as number) / 2,
      y: (context.newData.y ?? oldBounds.y) + (attrs["height"] as number) / 2,
    };

    const host = oldShape.host;
    const newShape = this.modeling.createShape(
      template as unknown as Record<string, unknown>,
      position,
      host ? host : parent,
      host ? { ...hints, attach: true } : hints,
    );
    context.newShape = newShape;

    // (2) Take over children — only if the new type carries any at all.
    if (hints.moveChildren !== false) {
      const children = [...(oldShape.children ?? [])].filter(
        (child) => !isAttacher(child, oldShape),
      );
      if (children.length > 0 && acceptsChildren(newShape)) {
        this.modeling.moveElements(children, { x: 0, y: 0 }, newShape, hints);
      }
    }

    // (3) Re-hang boundary events. The generic handler does not do that, and
    //     an attacher that stays on the old host is deleted with it.
    const attachers = [...(oldShape.attachers ?? [])];
    for (const attacher of attachers) {
      const allowed = this.rules.allowed("shape.attach", {
        shape: attacher,
        target: newShape,
      });
      if (allowed === "attach" || allowed === true) {
        this.modeling.updateAttachment(attacher, newShape);
      }
    }

    // (4) Take over edges, as far as the rules allow. What is not allowed
    //     disappears with the old node — that is intended and visible.
    for (const connection of [...oldShape.incoming]) {
      if (!this.canReconnect(connection, connection.source, newShape)) continue;
      this.modeling.reconnectEnd(connection, newShape, midOf(newShape), hints);
    }
    for (const connection of [...oldShape.outgoing]) {
      if (!this.canReconnect(connection, newShape, connection.target)) continue;
      this.modeling.reconnectStart(
        connection,
        newShape,
        midOf(newShape),
        hints,
      );
    }
  }

  /**
   * Remove the old node — and then take over its ID.
   *
   * The order is mandatory: as long as the old node exists, its ID is taken,
   * and `elementRegistry` manages elements by exactly this ID.
   */
  postExecute(context: ReplaceShapeContext): void {
    const { oldShape, newShape } = context;
    const oldId = oldShape.id;
    this.modeling.removeShape(oldShape);

    if (newShape && context.hints?.newId !== true) {
      this.modeling.updateProperties(newShape, { id: oldId });
    }
  }

  execute(): BpmnElement[] {
    return [];
  }

  revert(): BpmnElement[] {
    return [];
  }

  private canReconnect(
    connection: BpmnConnection,
    source: BpmnElement | undefined,
    target: BpmnElement | undefined,
  ): boolean {
    if (!source || !target) return false;
    return (
      this.rules.allowed("connection.reconnect", {
        connection,
        source,
        target,
      }) === true
    );
  }
}

export default ReplaceShapeHandler;

function midOf(shape: BpmnShape): { x: number; y: number } {
  return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
}

function isAttacher(child: BpmnElement, host: BpmnShape): boolean {
  return (host.attachers ?? []).includes(child as BpmnShape);
}

/** Does the new type accept children? A task does not, a SubProcess does. */
function acceptsChildren(shape: BpmnShape): boolean {
  if (!isShapeElement(shape)) return false;
  const bo = boOf(shape);
  return (
    is(bo, "bpmn:SubProcess") ||
    is(bo, "bpmn:Transaction") ||
    is(bo, "bpmn:AdHocSubProcess") ||
    is(bo, "bpmn:Participant")
  );
}
