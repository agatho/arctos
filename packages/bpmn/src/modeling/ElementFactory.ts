/**
 * Graphical element factory — the bridge from `diagram-js` to `bpmn-moddle`.
 *
 * `diagram-js` creates shapes and connections with relationships bound via
 * `object-refs` (`parent`/`children`, `host`/`attachers`, `source`/`outgoing`,
 * `target`/`incoming`, `labelTarget`/`labels`). These bindings are
 * bidirectional and are maintained by `diagram-js` — so tree 3 holds itself
 * together. What is added here is the connection to tree 1: every graphical
 * element gets its `businessObject`, and it gets it **before** the first
 * command, so that `BpmnUpdater` never sees an element without a semantic
 * counterpart.
 *
 * The DI (tree 2) is deliberately **not** created here but in the
 * `BpmnUpdater`: bounds and waypoints are only fixed once the command has
 * been executed, and a DI that carries wrong coordinates in the meantime
 * would be an orphaned entry if the command were aborted.
 *
 * Implemented as **composition instead of inheritance**: `diagram-js` provides
 * the element factory as a prototype function whose signatures cannot be
 * cleanly overridden under `strict`+`noUncheckedIndexedAccess`. The factory
 * here therefore uses `model/create` directly — the same function the base
 * factory uses — and fulfils the interface that `Modeling` expects
 * (`createShape`, `createConnection`, `createLabel`, `createRoot`).
 */

import { create as createDiagramElement } from "diagram-js/lib/model/index.js";
import { BpmnFactory, DEFAULT_LABEL_SIZE, defaultSize } from "./BpmnFactory";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnRoot,
  BpmnShape,
  ModdleElement,
} from "./types";
import { is, isConnectionType, isModdleElement } from "./util";

export type ElementKind = "root" | "shape" | "connection" | "label";

export interface BpmnElementAttrs {
  id?: string | undefined;
  /** BPMN type, in case no `businessObject` is passed. */
  type?: string | undefined;
  businessObject?: ModdleElement | undefined;
  di?: ModdleElement | undefined;
  x?: number | undefined;
  y?: number | undefined;
  width?: number | undefined;
  height?: number | undefined;
  isFrame?: boolean | undefined;
  collapsed?: boolean | undefined;
  labelTarget?: BpmnElement | undefined;
  host?: BpmnShape | undefined;
  waypoints?: Array<{ x: number; y: number }> | undefined;
  /** `bpmn:TimerEventDefinition`, … — created along with the element. */
  eventDefinitionType?: string | undefined;
  /** Attributes of the event definition, if it needs any. */
  eventDefinitionAttrs?: Record<string, unknown> | undefined;
  [key: string]: unknown;
}

export class BpmnElementFactory {
  static $inject = ["bpmnFactory"];

  private uid = 12;

  constructor(private readonly bpmnFactory: BpmnFactory) {}

  createRoot(attrs: BpmnElementAttrs = {}): BpmnRoot {
    return this.create("root", attrs) as BpmnRoot;
  }

  createShape(attrs: BpmnElementAttrs = {}): BpmnShape {
    return this.create("shape", attrs) as BpmnShape;
  }

  createConnection(attrs: BpmnElementAttrs = {}): BpmnConnection {
    return this.create("connection", attrs) as BpmnConnection;
  }

  createLabel(attrs: BpmnElementAttrs = {}): BpmnShape {
    return this.create("label", attrs) as BpmnShape;
  }

  /**
   * Creates a graphical element and, if necessary, its semantic counterpart.
   *
   * `attrs.type` carries the BPMN type (`bpmn:UserTask`), `attrs.businessObject`
   * an already existing semantic object — on import it is always the latter,
   * when creating from the palette the former.
   */
  create(kind: ElementKind, attrs: BpmnElementAttrs = {}): BpmnElement {
    const next: BpmnElementAttrs = { ...attrs };

    if (kind === "label") {
      next.width ??= DEFAULT_LABEL_SIZE.width;
      next.height ??= DEFAULT_LABEL_SIZE.height;
      next.x ??= 0;
      next.y ??= 0;
      const target = next.labelTarget;
      if (!next.businessObject && target) {
        next.businessObject = target.businessObject;
      }
      if (next.id === undefined && target) next.id = `${target.id}_label`;
      next.type = "label";
      return this.instantiate(kind, next);
    }

    let bo = next.businessObject;
    const type = next.type ?? bo?.$type;

    if (!isModdleElement(bo)) {
      if (type === undefined || type === "") {
        throw new Error(
          "To create an element the factory needs either a businessObject or a BPMN type.",
        );
      }
      bo = this.bpmnFactory.create(
        type,
        this.semanticAttrsFrom(next),
        next.id !== undefined ? { id: next.id } : {},
      );
      this.applyEventDefinition(bo, next);
      next.businessObject = bo;
    }
    delete next["eventDefinitionType"];

    next.type = type ?? bo.$type;
    if (next.id === undefined && typeof bo.id === "string") next.id = bo.id;

    if (kind === "shape") {
      const size = defaultSize(next.type);
      next.width ??= size.width;
      next.height ??= size.height;
      next.x ??= 0;
      next.y ??= 0;
      if (
        is(bo, "bpmn:Participant") ||
        is(bo, "bpmn:Lane") ||
        is(bo, "bpmn:Group")
      ) {
        next.isFrame ??= true;
      }
    }

    // **No** default value for `waypoints`: `diagram-js`'s
    // `CreateConnectionHandler` only calls the layouter if
    // `connection.waypoints` is falsy. An empty array is truthy — the edge
    // would remain without waypoints and thus without drawable geometry.

    return this.instantiate(kind, next);
  }

  /**
   * Attributes that belong in the semantic object out of the graphics
   * attributes. Everything geometric stays out — coordinates live in the DI,
   * not in the semantic model. Exactly this separation is the reason there are
   * two trees.
   */
  private semanticAttrsFrom(attrs: BpmnElementAttrs): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (typeof attrs["name"] === "string") out["name"] = attrs["name"];
    return out;
  }

  /**
   * Pass the event definition at creation time — `bpmn:TimerEventDefinition`,
   * `bpmn:ErrorEventDefinition`, …
   *
   * Why this belongs in the factory and not in a subsequent
   * `updateProperties`: an event **is** defined by its definition. Building
   * it in two steps produces two entries on the command stack — and then one
   * undo per user step no longer restores the document, because one user step
   * needs two undos. The verification strand measured exactly that (report
   * §3.5 and §3.6): it was not the inverse function that was wrong but the
   * number of commands. `bpmn-js` creates event and definition in one step;
   * for comparability and for a predictable Ctrl-Z this layer has to do the
   * same.
   */
  private applyEventDefinition(
    bo: ModdleElement,
    attrs: BpmnElementAttrs,
  ): void {
    const type = attrs["eventDefinitionType"];
    if (typeof type !== "string" || type === "") return;
    const values = attrs["eventDefinitionAttrs"];
    const definition = this.bpmnFactory.create(
      type,
      typeof values === "object" && values !== null
        ? (values as Record<string, unknown>)
        : {},
      { parent: bo },
    );
    bo["eventDefinitions"] = [definition];
  }

  private instantiate(kind: string, attrs: BpmnElementAttrs): BpmnElement {
    const finalAttrs = { ...attrs };
    if (finalAttrs.id === undefined) {
      finalAttrs.id = `${kind}_${String(this.uid++)}`;
    }
    const factory = createDiagramElement as unknown as (
      type: string,
      attrs: unknown,
    ) => BpmnElement;
    return factory(kind, finalAttrs);
  }

  createShapeFor(bo: ModdleElement, attrs: BpmnElementAttrs = {}): BpmnShape {
    return this.createShape({ ...attrs, businessObject: bo });
  }

  createConnectionFor(
    bo: ModdleElement,
    attrs: BpmnElementAttrs = {},
  ): BpmnConnection {
    return this.createConnection({ ...attrs, businessObject: bo });
  }

  createRootFor(bo: ModdleElement, attrs: BpmnElementAttrs = {}): BpmnRoot {
    return this.createRoot({ ...attrs, businessObject: bo });
  }

  /** `bpmn:SequenceFlow` & co. are created as a connection, everything else as a shape. */
  createFor(bo: ModdleElement, attrs: BpmnElementAttrs = {}): BpmnElement {
    return isConnectionType(bo.$type)
      ? this.createConnectionFor(bo, attrs)
      : this.createShapeFor(bo, attrs);
  }
}

export default BpmnElementFactory;
