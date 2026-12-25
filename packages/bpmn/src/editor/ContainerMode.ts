/// <reference lib="dom" />

/**
 * Move an element into another container without a mouse.
 *
 * **The gap this closes.** `STUFE2-B1-EDITOR.md` §7 and
 * `STUFE2-C-ABSCHLUSS.md` §5 both name it: "Container change only with the
 * mouse — the keyboard places free-standing or attached and moves on the grid;
 * 'insert into container' is missing". For a pool diagram this is the most
 * noticeable gap in keyboard operation of all: getting an activity into the
 * right lane is not decoration there but the statement of the diagram — the
 * lane says *who* performs the step, and `flowNodeRef` depends on it.
 *
 * **Why a mode and not a key.** A container is not a neighbour in a row; an
 * arrow key cannot express which one is meant. Hence the same three steps as
 * for connecting (`ConnectMode`), with the same keys — whoever can do one can
 * do the other:
 *
 *   1. choose the element, start the mode (`m`);
 *   2. page through the **permitted** containers with `←`/`→` — permitted
 *      means `rules.allowed("elements.move", { shapes, target })`, i.e.
 *      exactly the question that dragging with the mouse asks too;
 *   3. `Enter` puts it in, `Escape` cancels.
 *
 * **Where exactly.** The element lands in the middle of the target container,
 * but only if it actually fits there: `placeInside` keeps a margin of half an
 * element size. An element placed exactly on the container's edge belongs
 * inside semantically yet looks as if it lay beside it — and since
 * auto-resize the container would additionally grow, which nobody expects
 * after a key press.
 */

import type { EditorAnnouncer } from "./announce";
import { describe } from "./ElementCreation";
import { textFrom, type BpmnText } from "../i18n/text";
import type { ElementCreation } from "./ElementCreation";
import { midOf } from "./ConnectMode";
import type {
  BpmnElement,
  BpmnParent,
  BpmnShape,
  CanvasLike,
  ElementRegistryLike,
  EventBusLike,
  ModelingLike,
  RulesLike,
  SelectionLike,
} from "./types";
import { visibleElements } from "./visibility";

export const CONTAINER_MARKER = "arctos-container-candidate";

interface ActiveMode {
  readonly shapes: readonly BpmnShape[];
  readonly candidates: readonly BpmnElement[];
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-019] The candidates that **attach** rather
   * than contain. An activity is not a container — it has a boundary. Both
   * kinds of target are in the same list because they answer the same
   * question ("where does this belong?") and because a second mode with keys
   * of its own would split the interaction that B1 §1 explicitly wants to
   * keep together.
   */
  readonly attachTargets: ReadonlySet<BpmnElement>;
  index: number;
}

export class ContainerMode {
  static $inject = [
    "eventBus",
    "canvas",
    "elementRegistry",
    "rules",
    "modeling",
    "selection",
    "editorAnnouncer",
    "injector",
  ];

  private active: ActiveMode | null = null;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly elementRegistry: ElementRegistryLike,
    private readonly rules: RulesLike,
    private readonly modeling: ModelingLike,
    private readonly selection: SelectionLike,
    private readonly announcer: EditorAnnouncer,
    private readonly injector: {
      get<T>(name: string, strict?: boolean): T | null;
    },
  ) {
    this.text = textFrom(injector);
    eventBus.on(["diagram.clear", "diagram.destroy"], () => {
      this.reset();
    });
  }

  isActive(): boolean {
    return this.active !== null;
  }

  /** The container currently offered — for tests and for the announcement. */
  current(): BpmnElement | undefined {
    const active = this.active;
    return active ? active.candidates[active.index] : undefined;
  }

  candidates(): readonly BpmnElement[] {
    return this.active?.candidates ?? [];
  }

  /**
   * Starts the container change for a selection.
   *
   * Offered are the root and every frame that passes the rules — pools,
   * lanes and expanded subprocesses. The **current** container is not in the
   * list: offering it would mean asking for a key press to "do nothing".
   */
  start(elements: readonly BpmnElement[]): boolean {
    this.reset();
    const shapes = elements.filter(
      (element): element is BpmnShape =>
        typeof (element as BpmnShape).width === "number" &&
        (element as BpmnShape).labelTarget === undefined &&
        element.parent !== undefined,
    );
    if (shapes.length === 0) {
      this.announcer.reject(this.text.t("editor.container.nothingSelected"));
      return false;
    }
    const current = shapes[0]?.parent;
    const moved = new Set<BpmnElement>(shapes);

    const reachable = [
      this.root(),
      ...visibleElements(this.elementRegistry),
    ].filter(
      (target): target is BpmnElement =>
        target !== undefined &&
        target !== current &&
        !moved.has(target) &&
        !this.containsAny(target, shapes),
    );

    // [ARCTOS-FULL-2026-08-31 · OP-019] Two kinds of target. A container
    // contains (`elements.move`), an activity attaches (`shape.attach`) —
    // and on attaching, an intermediate event becomes a boundary event.
    // This is only offered for **one** shape: a boundary event has exactly
    // one host, and attaching two events together is not an action that
    // exists in BPMN.
    const attachTargets = new Set<BpmnElement>(
      shapes.length === 1
        ? reachable.filter(
            (target) =>
              this.rules.allowed("shape.attach", {
                shape: shapes[0],
                target,
              }) === "attach",
          )
        : [],
    );

    const candidates = this.sortForReading(
      // [ARCTOS-FULL-2026-08-31 · OP-033] A collapsed subprocess is still a
      // permitted target — it is, after all, visible. Its CHILDREN are not,
      // and until now they were offered as containers.
      reachable.filter(
        (target) =>
          attachTargets.has(target) ||
          this.rules.allowed("elements.move", { shapes, target }) !== false,
      ),
    );

    if (candidates.length === 0) {
      this.announcer.reject(
        this.text.t("editor.container.noTargets", {
          element: describe(shapes[0] as BpmnElement, this.text),
        }),
      );
      return false;
    }

    this.active = { shapes, candidates, attachTargets, index: 0 };
    this.mark(true);
    this.announcer.announce(
      `${this.text.t("editor.container.started", {
        element: describe(shapes[0] as BpmnElement, this.text),
        count: this.text.count("editor.container.targets", candidates.length),
      })} ${this.describeCurrent()}`,
    );
    return true;
  }

  /** To the next (`1`) or previous (`-1`) container. */
  step(direction: 1 | -1): void {
    const active = this.active;
    if (!active) return;
    this.mark(false);
    active.index =
      (active.index + direction + active.candidates.length) %
      active.candidates.length;
    this.mark(true);
    this.announcer.announce(this.describeCurrent());
  }

  /** Puts the selection into the chosen container. */
  confirm(): BpmnElement | null {
    const active = this.active;
    if (!active) return null;
    const target = active.candidates[active.index];
    const shape = active.shapes[0];
    if (!target || !shape) return null;
    const shapes = [...active.shapes];
    const attaching = active.attachTargets.has(target);
    this.reset();

    // [ARCTOS-FULL-2026-08-31 · OP-019] The boundary is not a container: here
    // the route is `attachExisting`, which attaches **and** updates the type.
    if (attaching) {
      const creation = this.injector.get<ElementCreation>(
        "elementCreation",
        false,
      );
      if (creation) {
        creation.attachExisting(shape, target as BpmnShape);
        return target;
      }
    }

    const destination = placeInside(target, shape);
    this.modeling.moveElements(
      shapes,
      { x: destination.x - shape.x, y: destination.y - shape.y },
      // The candidate list only let containers through (the rule
      // `elements.move` explicitly asks for a target container), but the
      // registry type does not know about this restriction.
      target as BpmnParent,
    );
    this.selection.select(shapes);
    this.announcer.announce(
      this.text.t("editor.container.moved", {
        element: describe(shape, this.text),
        target: describe(target, this.text),
      }),
    );
    return target;
  }

  cancel(): void {
    if (!this.active) return;
    this.reset();
    this.announcer.announce(this.text.t("editor.container.cancelled"));
  }

  // -------------------------------------------------------------------------

  private reset(): void {
    this.mark(false);
    this.active = null;
  }

  private mark(on: boolean): void {
    const target = this.current();
    if (!target) return;
    try {
      if (on) this.canvas.addMarker(target, CONTAINER_MARKER);
      else this.canvas.removeMarker(target, CONTAINER_MARKER);
    } catch {
      // An element without graphics is not an error here.
    }
  }

  private describeCurrent(): string {
    const active = this.active;
    const target = this.current();
    if (!active || !target) return "";
    return this.text.t(
      active.attachTargets.has(target)
        ? "editor.container.currentAttach"
        : "editor.container.currentContainer",
      {
        index: active.index + 1,
        total: active.candidates.length,
        target: describe(target, this.text),
      },
    );
  }

  private root(): BpmnElement | undefined {
    try {
      return this.canvas.getRootElement() as BpmnElement | undefined;
    } catch {
      return undefined;
    }
  }

  /** An element must not move into its own child. */
  private containsAny(
    target: BpmnElement,
    shapes: readonly BpmnShape[],
  ): boolean {
    for (const shape of shapes) {
      let node: BpmnElement | undefined = target;
      while (node) {
        if (node === shape) return true;
        node = node.parent as BpmnElement | undefined;
      }
    }
    return false;
  }

  /** Reading order: top before bottom, left before right, then identifier. */
  private sortForReading(elements: readonly BpmnElement[]): BpmnElement[] {
    return [...elements].sort((a, b) => {
      const pa = midOf(a);
      const pb = midOf(b);
      return pa.y - pb.y || pa.x - pb.x || a.id.localeCompare(b.id);
    });
  }
}

export default ContainerMode;

/**
 * Where the element goes in the target container.
 *
 * The middle, but with a margin of half an element size — otherwise the shape
 * sticks out beyond the outline (and, since auto-resize, would additionally
 * trigger a growth that nobody expects after a key press). A target without
 * geometry (the root) leaves the element where it is.
 */
export function placeInside(
  target: BpmnElement,
  shape: BpmnShape,
): { x: number; y: number } {
  const box = target as BpmnShape;
  if (typeof box.width !== "number" || typeof box.height !== "number") {
    return { x: shape.x, y: shape.y };
  }
  const marginX = Math.min(shape.width, box.width / 2);
  const marginY = Math.min(shape.height, box.height / 2);
  const x = box.x + box.width / 2 - shape.width / 2;
  const y = box.y + box.height / 2 - shape.height / 2;
  return {
    x: clamp(
      x,
      box.x + marginX / 2,
      box.x + box.width - marginX / 2 - shape.width,
    ),
    y: clamp(
      y,
      box.y + marginY / 2,
      box.y + box.height - marginY / 2 - shape.height,
    ),
  };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}
