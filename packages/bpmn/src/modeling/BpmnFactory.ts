/**
 * `BpmnFactory` — creation of semantic objects **and their DI counterparts**.
 *
 * Item 1 of the brief. Two things about it are not obvious:
 *
 *  1. **Semantics and DI are created together.** A `bpmn:Task` without a
 *     `bpmndi:BPMNShape` is invisible to every third-party tool; a
 *     `BPMNShape` without `bpmnElement` is silently dropped by `moddle` on
 *     writing (SPIKE-ENTSCHEIDUNG, cause 2). The factory therefore never
 *     delivers one without the other.
 *  2. **`$parent` is set as soon as there is a container.** `moddle.create`
 *     does not do that. The invariant checker reports a missing `$parent` as
 *     `PARENT_LINK_BROKEN`, because a tree without parent references silently
 *     falls apart on the next re-hang.
 */

import type { BpmnModdleInstance } from "bpmn-moddle";
import { BpmnIds } from "./ids";
import type { Bounds, ModdleElement, Point } from "./types";
import { is, isAny, isModdleElement } from "./util";

/** Default sizes per type — the same dimensions that `src/draw/theme.ts` draws. */
export const DEFAULT_SIZES: Readonly<
  Record<string, { width: number; height: number }>
> = {
  "bpmn:StartEvent": { width: 36, height: 36 },
  "bpmn:EndEvent": { width: 36, height: 36 },
  "bpmn:IntermediateCatchEvent": { width: 36, height: 36 },
  "bpmn:IntermediateThrowEvent": { width: 36, height: 36 },
  "bpmn:BoundaryEvent": { width: 36, height: 36 },
  "bpmn:ExclusiveGateway": { width: 50, height: 50 },
  "bpmn:InclusiveGateway": { width: 50, height: 50 },
  "bpmn:ParallelGateway": { width: 50, height: 50 },
  "bpmn:EventBasedGateway": { width: 50, height: 50 },
  "bpmn:ComplexGateway": { width: 50, height: 50 },
  "bpmn:Task": { width: 100, height: 80 },
  "bpmn:UserTask": { width: 100, height: 80 },
  "bpmn:ServiceTask": { width: 100, height: 80 },
  "bpmn:ScriptTask": { width: 100, height: 80 },
  "bpmn:BusinessRuleTask": { width: 100, height: 80 },
  "bpmn:ManualTask": { width: 100, height: 80 },
  "bpmn:SendTask": { width: 100, height: 80 },
  "bpmn:ReceiveTask": { width: 100, height: 80 },
  "bpmn:CallActivity": { width: 100, height: 80 },
  "bpmn:SubProcess": { width: 350, height: 200 },
  "bpmn:Transaction": { width: 350, height: 200 },
  "bpmn:Participant": { width: 600, height: 250 },
  "bpmn:Lane": { width: 570, height: 125 },
  "bpmn:DataObjectReference": { width: 36, height: 50 },
  "bpmn:DataStoreReference": { width: 50, height: 50 },
  "bpmn:TextAnnotation": { width: 100, height: 30 },
  "bpmn:Group": { width: 300, height: 300 },
};

/** Default size of an external label. */
export const DEFAULT_LABEL_SIZE = { width: 90, height: 20 } as const;

export function defaultSize(type: string): { width: number; height: number } {
  return DEFAULT_SIZES[type] ?? { width: 100, height: 80 };
}

export interface CreateOptions {
  /** Container into which the element will later be hung — sets `$parent`. */
  readonly parent?: ModdleElement | undefined;
  /** Fixed ID instead of an assigned one. If it collides, the factory throws. */
  readonly id?: string | undefined;
}

export class BpmnFactory {
  static $inject = ["moddle"];

  private ids: BpmnIds;
  private definitions: ModdleElement | undefined;

  constructor(readonly moddle: BpmnModdleInstance) {
    this.ids = new BpmnIds();
  }

  /**
   * Binds the factory to a document. The importer must call this **before**
   * the first element is created — otherwise the factory assigns IDs that
   * already occur in the document.
   */
  setDefinitions(definitions: ModdleElement): void {
    this.definitions = definitions;
    this.ids = new BpmnIds(definitions);
  }

  getDefinitions(): ModdleElement | undefined {
    return this.definitions;
  }

  getIds(): BpmnIds {
    return this.ids;
  }

  /** A free ID for a type. */
  nextId(type: string): string {
    return this.ids.next(type);
  }

  /** Releases an ID (undo of a create command). */
  releaseId(id: string): void {
    this.ids.release(id);
  }

  /**
   * Creates a semantic element with ID and `$parent`.
   *
   * Elements without an identity of their own in the document (event
   * definitions, `bpmn:LaneSet` in some tools) still get an ID: BPMN allows
   * it everywhere, and the invariant checker requires it for everything the
   * DI could point to.
   */
  create(
    type: string,
    attrs: Record<string, unknown> = {},
    options: CreateOptions = {},
  ): ModdleElement {
    const element = this.moddle.create(type, attrs);
    const wanted =
      options.id ?? (typeof attrs["id"] === "string" ? attrs["id"] : undefined);
    if (wanted !== undefined) {
      if (!this.ids.claim(wanted) && element.id !== wanted) {
        throw new Error(`The ID ${wanted} is already taken in the document.`);
      }
      element.id = wanted;
    } else if (element.id === undefined && this.needsId(type)) {
      element.id = this.ids.next(type);
    }
    if (options.parent) element["$parent"] = options.parent;
    return element;
  }

  private needsId(type: string): boolean {
    return type.startsWith("bpmn:") || type.startsWith("bpmndi:");
  }

  // -------------------------------------------------------------------------
  // DI
  // -------------------------------------------------------------------------

  createBounds(bounds: Bounds, parent?: ModdleElement): ModdleElement {
    const element = this.moddle.create("dc:Bounds", {
      x: round(bounds.x),
      y: round(bounds.y),
      width: round(bounds.width),
      height: round(bounds.height),
    });
    if (parent) element["$parent"] = parent;
    return element;
  }

  createWaypoint(point: Point, parent?: ModdleElement): ModdleElement {
    const element = this.moddle.create("dc:Point", {
      x: round(point.x),
      y: round(point.y),
    });
    if (parent) element["$parent"] = parent;
    return element;
  }

  /**
   * `bpmndi:BPMNShape` including `bounds` and the `bpmnElement` back
   * reference.
   *
   * `isExpanded` is only written for containers, because an `isExpanded` on
   * a task is read by third-party tools as a schema violation.
   */
  createDiShape(
    semantic: ModdleElement,
    bounds: Bounds,
    attrs: Record<string, unknown> = {},
  ): ModdleElement {
    const di = this.moddle.create("bpmndi:BPMNShape", {
      bpmnElement: semantic,
      ...attrs,
    });
    di.id = this.ids.next(`${String(semantic.id ?? "Shape")}_di`);
    di["bounds"] = this.createBounds(bounds, di);
    if (
      isAny(semantic, [
        "bpmn:SubProcess",
        "bpmn:Transaction",
        "bpmn:AdHocSubProcess",
      ]) &&
      attrs["isExpanded"] === undefined
    ) {
      di["isExpanded"] = true;
    }
    if (
      is(semantic, "bpmn:Participant") &&
      attrs["isHorizontal"] === undefined
    ) {
      di["isHorizontal"] = true;
    }
    if (is(semantic, "bpmn:Lane") && attrs["isHorizontal"] === undefined) {
      di["isHorizontal"] = true;
    }
    return di;
  }

  createDiEdge(
    semantic: ModdleElement,
    waypoints: readonly Point[],
    attrs: Record<string, unknown> = {},
  ): ModdleElement {
    const di = this.moddle.create("bpmndi:BPMNEdge", {
      bpmnElement: semantic,
      ...attrs,
    });
    di.id = this.ids.next(`${String(semantic.id ?? "Edge")}_di`);
    di["waypoint"] = waypoints.map((point) => this.createWaypoint(point, di));
    return di;
  }

  /** `bpmndi:BPMNLabel` for an external label. */
  createDiLabel(bounds: Bounds, parent?: ModdleElement): ModdleElement {
    const label = this.moddle.create("bpmndi:BPMNLabel", {});
    if (parent) label["$parent"] = parent;
    label["bounds"] = this.createBounds(bounds, label);
    return label;
  }

  /**
   * Replaces the waypoints of a `BPMNEdge` in place and returns the way back.
   * In place, because `element.di` is held elsewhere and swapping the object
   * would break the references.
   */
  setWaypoints(di: ModdleElement, waypoints: readonly Point[]): () => void {
    const previous = di["waypoint"];
    di["waypoint"] = waypoints.map((point) => this.createWaypoint(point, di));
    return () => {
      di["waypoint"] = previous;
    };
  }

  /** Replaces the bounds of a `BPMNShape` in place and returns the way back. */
  setBounds(di: ModdleElement, bounds: Bounds): () => void {
    const existing = di["bounds"];
    if (isModdleElement(existing)) {
      const previous = {
        x: existing["x"],
        y: existing["y"],
        width: existing["width"],
        height: existing["height"],
      };
      existing["x"] = round(bounds.x);
      existing["y"] = round(bounds.y);
      existing["width"] = round(bounds.width);
      existing["height"] = round(bounds.height);
      return () => {
        existing["x"] = previous.x;
        existing["y"] = previous.y;
        existing["width"] = previous.width;
        existing["height"] = previous.height;
      };
    }
    di["bounds"] = this.createBounds(bounds, di);
    return () => {
      di["bounds"] = existing;
    };
  }
}

/**
 * Round DI coordinates to whole tenths.
 *
 * Reason: Z-A compares geometry to an accuracy of 0.5 px (Plan §5.1).
 * Unrounded floating-point values from zoom and snap calculations would
 * otherwise produce a different text on every save and thus phantom diffs in
 * `bpmn-diff.ts`.
 */
export function round(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}
