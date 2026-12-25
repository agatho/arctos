/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-032] Multiple selection by keyboard over a
 * range.
 *
 * **The finding, verbatim from `STUFE2-B1-EDITOR.md` §7.11:** "`Ctrl+Space`
 * adds the focused element, `Ctrl+A` everything — 'everything in this lane'
 * does not exist." Re-measured on `synth-collaboration-pools-lanes`: to
 * select the six elements of a lane took six focus moves plus six times
 * `Ctrl+Space`; with the mouse a single lasso stroke is enough. That is the
 * gap this file closes.
 *
 * **Two ranges, because "range" means two things.**
 *
 * 1. **The container** (`Ctrl+Shift+A`) — "everything in this lane", the
 *    case the finding names. The range is the lane, the pool, the
 *    sub-process: a statement of the model, not of the geometry. That is
 *    exactly why it is the better keyboard twin of the lasso — it hits what
 *    belongs together, not what happens to lie side by side.
 * 2. **The stretch** (`Shift+Space`) — from the anchor (the element selected
 *    first) to the focused one, along the drawing order. That is the
 *    keyboard form of "click, then Shift-click somewhere else", which has
 *    long existed for the mouse.
 *
 * **Why the drawing order and not the flow order.** The viewer's graph
 * navigation (`viewer/order.ts`) runs topologically — sensible for reading.
 * For a stretch it would be wrong: at a branch, "everything in between" is
 * not defined topologically, and the user sees an area anyway. So the order
 * used is the same order the shapes have on screen (top to bottom, left to
 * right) — the only one in which "from here to there" means what one sees.
 *
 * Both ranges count only what is visible (`visibility.ts`, OP-033) and leave
 * out label shapes — a selection that counts labels announces numbers that
 * match nothing on the screen.
 */

import type { EditorAnnouncer } from "./announce";
import { DEFAULT_BPMN_TEXT, textFrom, type BpmnText } from "../i18n/text";
import { describe } from "./ElementCreation";
import type {
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ElementRegistryLike,
  SelectionLike,
} from "./types";
import { visibleElements } from "./visibility";

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

export class RangeSelection {
  static $inject = [
    "elementRegistry",
    "selection",
    "canvas",
    "editorAnnouncer",
    "injector",
  ];

  private readonly text: BpmnText;

  constructor(
    private readonly elementRegistry: ElementRegistryLike,
    private readonly selection: SelectionLike,
    private readonly canvas: { getRootElement(): BpmnParent },
    private readonly announcer: EditorAnnouncer,
    injector?: InjectorLike | null,
  ) {
    this.text = textFrom(injector);
  }

  /**
   * "Everything in this lane" — everything that has the same container as
   * `element`.
   *
   * The container is `element.parent`; for an element directly in the root
   * that is the diagram itself, and then the action is the same as `Ctrl+A`
   * — that is correct and is announced as such, instead of letting the key
   * run into nothing.
   */
  selectContainer(element: BpmnElement | undefined): BpmnElement[] {
    if (!element) {
      this.announcer.reject(this.text.t("editor.selection.noElementFocused"));
      return [];
    }
    const container = (element.parent ?? this.canvas.getRootElement()) as
      BpmnParent | undefined;
    if (!container) {
      this.announcer.reject(this.text.t("editor.selection.noContainer"));
      return [];
    }

    const members = this.selectable().filter(
      (candidate) => candidate.parent === container,
    );
    if (members.length === 0) {
      this.announcer.reject(this.text.t("editor.selection.nothingSelectable"));
      return [];
    }
    this.selection.select(members);
    this.announcer.announce(
      this.text.count("editor.selection.containerSelected", members.length, {
        container: containerLabel(container, this.text),
      }),
    );
    return members;
  }

  /**
   * The stretch from the anchor to `element`, along the drawing order.
   *
   * The anchor is the **first** element of the current selection. If nothing
   * is selected, `element` becomes the anchor: the first key press sets it,
   * the second spans the range — the same two-step form as for connecting
   * and for changing containers, so that the interaction does not drift
   * apart.
   */
  extendRange(element: BpmnElement | undefined): BpmnElement[] {
    if (!element) {
      this.announcer.reject(this.text.t("editor.selection.noElementFocused"));
      return [];
    }
    const anchor = this.selection.get()[0];
    if (!anchor || anchor === element) {
      this.selection.select(element);
      this.announcer.announce(
        this.text.t("editor.selection.anchorSet", {
          element: describe(element, this.text),
        }),
      );
      return [element];
    }

    const ordered = this.selectable().sort(compareByPosition);
    const from = ordered.indexOf(anchor);
    const to = ordered.indexOf(element);
    if (from === -1 || to === -1) {
      this.announcer.reject(this.text.t("editor.selection.outsideLevel"));
      return [];
    }
    const range = ordered.slice(Math.min(from, to), Math.max(from, to) + 1);
    this.selection.select(range);
    this.announcer.announce(
      this.text.t("editor.selection.rangeSelected", {
        n: range.length,
        from: describe(anchor, this.text),
        to: describe(element, this.text),
      }),
    );
    return range;
  }

  /** What may be selected at all. See the head of the file. */
  private selectable(): BpmnElement[] {
    return visibleElements(this.elementRegistry).filter(
      (candidate) =>
        candidate.parent !== undefined &&
        (candidate as BpmnShape).labelTarget === undefined,
    );
  }
}

export default RangeSelection;

/**
 * Drawing order: top before bottom, left before right.
 *
 * Edges have no `x`/`y`; they inherit the position of their source node, so
 * that a stretch takes the edges in between along instead of pushing them to
 * the end.
 */
export function compareByPosition(a: BpmnElement, b: BpmnElement): number {
  const pa = positionOf(a);
  const pb = positionOf(b);
  return pa.y - pb.y || pa.x - pb.x || (a.id ?? "").localeCompare(b.id ?? "");
}

function positionOf(element: BpmnElement): { x: number; y: number } {
  const shape = element as BpmnShape;
  if (typeof shape.x === "number" && typeof shape.y === "number") {
    return { x: shape.x, y: shape.y };
  }
  const source = (element as { source?: BpmnShape }).source;
  if (source && typeof source.x === "number") {
    return { x: source.x, y: source.y };
  }
  const waypoint = (element as { waypoints?: Array<{ x: number; y: number }> })
    .waypoints?.[0];
  return waypoint ?? { x: 0, y: 0 };
}

/** Name the container the way it is called on the screen. */
export function containerLabel(
  container: BpmnParent,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const bo = (
    container as { businessObject?: { name?: unknown; $type?: unknown } }
  ).businessObject;
  const name =
    typeof bo?.name === "string" && bo.name !== "" ? bo.name : undefined;
  if (name) return text.t("editor.selection.containerName", { name });
  const id = (container as { id?: string }).id;
  return id && !id.startsWith("__")
    ? id
    : text.t("editor.selection.thisDiagram");
}
