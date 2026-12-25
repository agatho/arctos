/// <reference lib="dom" />

/**
 * `ElementCreation` — the one path by which an element comes into being.
 *
 * Palette, context menu and keyboard all share it. That is not thrift: as
 * soon as each interaction has its own path for creating, parent selection,
 * rule checking and announcement differ between mouse and keyboard — and
 * then "buildable without a mouse" is a claim instead of a property. Here
 * there is exactly one answer to "where does the element land, is that
 * allowed, and what is announced".
 *
 * The rules come from `src/modeling/BpmnRules.ts` and are queried via the
 * `rules` service — exactly the way `diagram-js` queries them while
 * dragging. This layer invents none.
 */

import { getTypeLabel } from "../draw/semantic";
import { DEFAULT_BPMN_TEXT, textFrom, type BpmnText } from "../i18n/text";
import type { EditorAnnouncer } from "./announce";
import type { ProbeFactory } from "./probe";
import type {
  AutoPlaceLike,
  BpmnElement,
  BpmnParent,
  BpmnShape,
  CanvasLike,
  CreateLike,
  ElementFactoryLike,
  ElementRegistryLike,
  ModelingLike,
  PaletteItem,
  Point,
  RulesLike,
  SelectionLike,
} from "./types";
import { visibleElements } from "./visibility";

/** Distance a freely placed element keeps from existing ones. */
const FREE_SPOT_STEP = 140;
const FREE_SPOT_TRIES = 40;

export interface CreationResult {
  readonly shape: BpmnShape | null;
  /** Why it did not work — already as a sentence, for the announcement. */
  readonly rejected?: string | undefined;
}

export class ElementCreation {
  static $inject = [
    "elementFactory",
    "modeling",
    "canvas",
    "elementRegistry",
    "rules",
    "selection",
    "editorAnnouncer",
    "autoPlace",
    "create",
    "probeFactory",
    "injector",
  ];

  private readonly text: BpmnText;

  constructor(
    private readonly elementFactory: ElementFactoryLike,
    private readonly modeling: ModelingLike,
    private readonly canvas: CanvasLike,
    private readonly elementRegistry: ElementRegistryLike,
    private readonly rules: RulesLike,
    private readonly selection: SelectionLike,
    private readonly announcer: EditorAnnouncer,
    private readonly autoPlace: AutoPlaceLike,
    private readonly create: CreateLike,
    private readonly probes: ProbeFactory,
    injector?: { get<T>(name: string, strict?: boolean): T | null },
  ) {
    this.text = textFrom(injector);
  }

  // -------------------------------------------------------------------------
  // Creating
  // -------------------------------------------------------------------------

  /** Graphic attributes from a palette entry. */
  attrsFor(item: PaletteItem): Record<string, unknown> {
    const attrs: Record<string, unknown> = {
      type: item.type,
      ...(item.attrs ?? {}),
    };
    if (item.eventDefinitionType !== undefined) {
      attrs["eventDefinitionType"] = item.eventDefinitionType;
    }
    return attrs;
  }

  /** A not yet attached shape for dragging or dropping. */
  prepare(item: PaletteItem): BpmnShape {
    return this.elementFactory.createShape(this.attrsFor(item));
  }

  /**
   * Creates an element — with the mouse (position from the pointer) or
   * without (position computed).
   */
  createAt(
    item: PaletteItem,
    position?: Point,
    parent?: BpmnParent,
  ): CreationResult {
    const shape = this.prepare(item);
    const where = position ?? this.freePosition(shape);
    const target = parent ?? this.parentAt(where, shape);

    if (!target) {
      return this.reject(
        this.text.t("editor.create.noContainer", { title: item.title }),
      );
    }
    if (
      this.rules.allowed("shape.create", { shape, parent: target }) !== true
    ) {
      return this.reject(
        this.text.t("editor.create.notAllowedHere", { title: item.title }),
      );
    }

    const created = this.modeling.createShape(shape, where, target);
    this.selection.select(created);
    const container = containerName(target, this.text);
    this.announcer.announce(
      container === undefined
        ? this.text.t("editor.create.created", { title: item.title })
        : this.text.t("editor.create.createdIn", {
            title: item.title,
            container,
          }),
    );
    return { shape: created };
  }

  /**
   * Appends an element to an existing one — node **and** edge in one
   * interaction step, and therefore in one undo step too.
   *
   * Beforehand it asks whether the edge is allowed at all. Without that
   * question `modeling.connect` would throw in the middle of `shape.append`
   * and leave a half-executed command stack behind.
   */
  append(source: BpmnShape, item: PaletteItem): CreationResult {
    const shape = this.prepare(item);
    const parent = source.parent;
    if (!parent) {
      return this.reject(this.text.t("editor.create.sourceWithoutContainer"));
    }
    if (this.rules.allowed("shape.create", { shape, parent }) !== true) {
      return this.reject(
        this.text.t("editor.create.notAllowedInContainer", {
          title: item.title,
        }),
      );
    }
    // The question is asked with a dummy **in the future container**, not
    // with the freshly created shape: a sequence flow is only allowed within
    // the same container, and a not yet attached shape has none at all.
    // Without the container the rule rejects every append — and the defect
    // would look as if the rule were too strict. (The shape itself cannot be
    // copied for this: `diagram-js` defines `businessObject`, `parent` and
    // the edge lists as non-enumerable accessor properties, so a spread
    // silently loses them.)
    const connectionRule = this.rules.allowed("connection.create", {
      source,
      target: this.probes.shapeIn(item.type, parent),
    });
    if (!isAllowedConnection(connectionRule)) {
      return this.reject(
        this.text.t("editor.create.noConnection", {
          source: describe(source, this.text),
          title: item.title,
        }),
      );
    }

    const created = this.autoPlace.append(source, shape) as BpmnShape;
    this.selection.select(created);
    this.announcer.announce(
      this.text.t("editor.create.appended", {
        title: item.title,
        source: describe(source, this.text),
      }),
    );
    return { shape: created };
  }

  /**
   * Attaches an event to an activity — turning it into a boundary event in
   * the process.
   *
   * [ARCTOS-FULL-2026-08-31 · OP-019] **There used to be a refusal here.**
   * Until this wave this method rejected every type that was not already
   * `bpmn:BoundaryEvent`, with the sentence "Only a boundary event can be
   * attached to an activity" and the justification that the modelling layer
   * did not build the type change (STUFE2-A1 §7, point 1).
   *
   * **Checked against the code, that justification no longer holds.**
   * `BpmnRules.canAttach` explicitly allows `bpmn:IntermediateThrowEvent` and
   * `bpmn:IntermediateCatchEvent`; the comment there literally reads "(and
   * intermediate events that become such in the process)". And
   * `modeling.replaceShape` exists, including carrying over
   * `extensionElements`, ID and attachers (`cmd/ReplaceShapeHandler.ts`).
   * Only the **interaction** was missing: the rule allowed it, the operation
   * could do it, and the layer in between said no.
   *
   * **What happens now.** An attached intermediate event becomes a boundary
   * event, with the same event definition. The user gets what they mean
   * instead of a rejection — and the announcement names the change
   * explicitly, because a silent type change would be a surprise.
   *
   * A type that is **not** an event (a task, a gateway) is still rejected:
   * there is no reading in which the user would have meant a boundary event.
   */
  attachBoundary(host: BpmnShape, item: PaletteItem): CreationResult {
    const attachable = asBoundaryItem(item, this.text);
    if (!attachable) {
      return this.reject(
        this.text.t("editor.create.notAttachable", { title: item.title }),
      );
    }
    const converted = attachable.type !== item.type;
    const shape = this.prepare(attachable);
    if (
      this.rules.allowed("shape.attach", { shape, target: host }) !== "attach"
    ) {
      return this.reject(
        this.text.t("editor.create.noBoundaryOn", {
          host: describe(host, this.text),
        }),
      );
    }
    const parent = host.parent;
    if (!parent) {
      return this.reject(this.text.t("editor.create.hostWithoutContainer"));
    }
    const position = { x: host.x + host.width, y: host.y + host.height };
    const created = this.modeling.createShape(shape, position, host, {
      attach: true,
    });
    this.selection.select(created);
    const hostName = describe(host, this.text);
    this.announcer.announce(
      converted
        ? this.text.t("editor.create.attachedConverted", {
            title: item.title,
            host: hostName,
          })
        : this.text.t("editor.create.attached", {
            title: attachable.title,
            host: hostName,
          }),
    );
    return { shape: created };
  }

  /**
   * [ARCTOS-FULL-2026-08-31 · OP-019] Attach an **existing** element to an
   * activity.
   *
   * The second path of the same item: not "create new and attach", but
   * "this one belongs on the boundary of that one". With the mouse that is a
   * drag, with the keyboard the container change (`m`). Both land here.
   *
   * The order is intentional: **attach first, then change the type.**
   * `ReplaceShapeHandler` takes over the `host` of the old shape and creates
   * the new one with `attach: true`; doing it the other way round would
   * leave, in between, a `bpmn:BoundaryEvent` without a host — exactly the
   * state the invariant `BOUNDARY_WITHOUT_HOST` rightly complains about.
   */
  attachExisting(element: BpmnShape, host: BpmnShape): CreationResult {
    if (
      this.rules.allowed("shape.attach", { shape: element, target: host }) !==
      "attach"
    ) {
      return this.reject(
        this.text.t("editor.create.cannotAttach", {
          element: describe(element, this.text),
          host: describe(host, this.text),
        }),
      );
    }
    const wasType = boTypeOf(element);
    this.modeling.updateAttachment(element, host);

    let current = element;
    if (wasType !== "bpmn:BoundaryEvent") {
      const definition = eventDefinitionOf(element);
      current = this.modeling.replaceShape(element, {
        type: "bpmn:BoundaryEvent",
        ...(definition ? { eventDefinitionType: definition } : {}),
      });
    }
    this.selection.select(current);
    this.announcer.announce(
      wasType === "bpmn:BoundaryEvent"
        ? this.text.t("editor.create.existingAttached", {
            element: describe(current, this.text),
            host: describe(host, this.text),
          })
        : this.text.t("editor.create.existingAttachedConverted", {
            type: getTypeLabel(wasType, this.text),
            host: describe(host, this.text),
            id: current.id,
          }),
    );
    return { shape: current };
  }

  /** Dragging from the palette (mouse). */
  startDrag(event: Event, item: PaletteItem): void {
    const shape = this.prepare(item);
    this.create.start(event, shape);
  }

  // -------------------------------------------------------------------------
  // Where to?
  // -------------------------------------------------------------------------

  /**
   * The innermost container at this spot that may take the element.
   *
   * From the inside out, so that a lane wins over its pool and a subprocess
   * over the process. Ends at the root — if that does not take it either,
   * there is no room, and that is worth a message rather than a silent
   * failure.
   */
  parentAt(position: Point, shape: BpmnShape): BpmnParent | null {
    const candidates = this.containersAt(position);
    for (const candidate of candidates) {
      if (
        this.rules.allowed("shape.create", { shape, parent: candidate }) ===
        true
      ) {
        return candidate;
      }
    }
    const root = this.canvas.getRootElement();
    if (this.rules.allowed("shape.create", { shape, parent: root }) === true) {
      return root;
    }
    return null;
  }

  /** All containers under the point, innermost first. */
  private containersAt(position: Point): BpmnParent[] {
    const hits: Array<{ element: BpmnShape; area: number }> = [];
    // [ARCTOS-FULL-2026-08-31 · OP-033] The children of a collapsed
    // subprocess keep their old geometry. Reporting them as containers under
    // the pointer placed a new element into a container nobody can see.
    for (const element of visibleElements(this.elementRegistry)) {
      const shape = element as BpmnShape;
      if (typeof shape.width !== "number" || typeof shape.height !== "number") {
        continue;
      }
      if (shape.labelTarget !== undefined) continue;
      if (shape.parent === undefined) continue;
      if (
        position.x >= shape.x &&
        position.x <= shape.x + shape.width &&
        position.y >= shape.y &&
        position.y <= shape.y + shape.height
      ) {
        hits.push({ element: shape, area: shape.width * shape.height });
      }
    }
    return hits.sort((a, b) => a.area - b.area).map((hit) => hit.element);
  }

  /**
   * A free spot in the visible area.
   *
   * Without a mouse there is no pointer, but there still has to be a
   * *predictable* spot — an element that disappears beneath another cannot
   * be found again by a keyboard user. Hence: centre of the visible area,
   * then to the right and downwards in fixed steps until nothing overlaps
   * any more.
   */
  freePosition(shape: BpmnShape): Point {
    const viewbox = this.canvas.viewbox();
    const start: Point = {
      x: Math.round(viewbox.x + viewbox.width / 2),
      y: Math.round(viewbox.y + viewbox.height / 2),
    };
    let candidate = start;
    for (let attempt = 0; attempt < FREE_SPOT_TRIES; attempt += 1) {
      if (!this.overlapsAny(candidate, shape)) return candidate;
      const row = Math.floor(attempt / 4) + 1;
      const column = attempt % 4;
      candidate = {
        x: start.x + column * FREE_SPOT_STEP,
        y: start.y + row * (FREE_SPOT_STEP / 2),
      };
    }
    return candidate;
  }

  private overlapsAny(position: Point, shape: BpmnShape): boolean {
    const box = {
      x: position.x - shape.width / 2,
      y: position.y - shape.height / 2,
      width: shape.width,
      height: shape.height,
    };
    // [ARCTOS-FULL-2026-08-31 · OP-033] An invisible element occupies no
    // space: otherwise the search for a free spot would avoid a box that is
    // not there at all.
    return visibleElements(this.elementRegistry).some((element) => {
      const other = element as BpmnShape;
      if (typeof other.width !== "number") return false;
      if (other.parent === undefined) return false;
      if (other.isFrame === true) return false;
      if (other.labelTarget !== undefined) return false;
      return (
        box.x < other.x + other.width &&
        box.x + box.width > other.x &&
        box.y < other.y + other.height &&
        box.y + box.height > other.y
      );
    });
  }

  private reject(message: string): CreationResult {
    this.announcer.reject(message);
    return { shape: null, rejected: message };
  }
}

export default ElementCreation;

/** `"Check invoice"`, or the type name if there is no name. */
export function describe(
  element: BpmnElement | undefined,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  if (!element) return text.t("editor.create.describe.fallback");
  const bo = element.businessObject as { name?: unknown; $type?: unknown };
  const name = typeof bo?.name === "string" ? bo.name : "";
  const type = getTypeLabel(
    typeof bo?.$type === "string" ? bo.$type : (element.type ?? ""),
    text,
  );
  return name
    ? text.t("editor.create.describe.named", { type, name })
    : `${type} ${element.id}`;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-019] The palette entry as it is meant on the
 * boundary of an activity.
 *
 * `undefined` means "that does not belong there". An event becomes a
 * `bpmn:BoundaryEvent` and keeps its event definition — it is the reason the
 * user chose *this* event, and a boundary event without a trigger would be a
 * different element under the same name.
 *
 * `bpmn:StartEvent` and `bpmn:EndEvent` stay out: a start on the boundary of
 * an activity is the trigger of an event subprocess and is created there,
 * not by attaching; an end has no meaning on the boundary.
 */
export function asBoundaryItem(
  item: PaletteItem,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): PaletteItem | undefined {
  if (item.type === "bpmn:BoundaryEvent") return item;
  if (
    item.type !== "bpmn:IntermediateCatchEvent" &&
    item.type !== "bpmn:IntermediateThrowEvent"
  ) {
    return undefined;
  }
  return {
    ...item,
    type: "bpmn:BoundaryEvent",
    title: text.t("editor.create.asBoundary", { title: item.title }),
  };
}

/** The `$type` of the business object, with the shape type as fallback. */
export function boTypeOf(element: BpmnElement): string {
  const bo = element.businessObject as { $type?: unknown } | undefined;
  return typeof bo?.$type === "string" ? bo.$type : (element.type ?? "");
}

/** The event definition of an event, if it carries one. */
export function eventDefinitionOf(element: BpmnElement): string | undefined {
  const bo = element.businessObject as
    { eventDefinitions?: unknown } | undefined;
  const definitions = bo?.eventDefinitions;
  if (!Array.isArray(definitions) || definitions.length === 0) return undefined;
  const first = definitions[0] as { $type?: unknown } | undefined;
  return typeof first?.$type === "string" ? first.$type : undefined;
}

/** The named container for the announcement; `undefined` for the root. */
function containerName(parent: BpmnParent, text: BpmnText): string | undefined {
  const bo = parent.businessObject as { name?: unknown; $type?: unknown };
  if (typeof bo?.$type !== "string") return undefined;
  if (bo.$type === "bpmn:Process" || bo.$type === "bpmn:Collaboration") {
    return undefined;
  }
  const name =
    typeof bo.name === "string" && bo.name !== "" ? bo.name : parent.id;
  return text.t("editor.create.describe.named", {
    type: getTypeLabel(bo.$type, text),
    name,
  });
}

function isAllowedConnection(result: unknown): boolean {
  if (result === true) return true;
  return (
    typeof result === "object" &&
    result !== null &&
    typeof (result as { type?: unknown }).type === "string"
  );
}
