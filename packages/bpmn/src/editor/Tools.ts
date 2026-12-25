/// <reference lib="dom" />

/**
 * [ARCTOS-FULL-2026-08-31 · OP-031] Hand, lasso and space tool.
 *
 * **The finding, re-measured.** `STUFE2-B1-EDITOR.md` §7.7 says "The modules
 * exist; they need palette entries and a tool state model." Measured against
 * the code, only the first half was true: `diagram-js` ships `hand-tool`,
 * `lasso-tool`, `space-tool` and `tool-manager` in `node_modules`, but
 * `grep -r "lasso\|space-tool\|hand-tool" src/` found **not a single** match
 * before this work — the modules were not merely without a palette, they
 * were not registered at all. So more was missing than the register entry
 * claimed.
 *
 * **What a tool is here.** A state, not a button: exactly one is active,
 * `Escape` ends it, and the palette shows which one with `aria-pressed`.
 * `diagram-js`' `toolManager` keeps the same state for the mouse; this
 * service is the **one** place that announces it and opens it to the
 * keyboard, so that two truths about "which tool is on" do not arise.
 *
 * **Every tool has a keyboard twin** — the rule from plan §4.2 that mouse and
 * keyboard reach the same action:
 *
 * | Tool | Mouse | Keyboard |
 * |---|---|---|
 * | Hand (`h`) | drag the canvas | `Ctrl`+arrow pans the view (viewer, since A1) |
 * | Lasso (`l`) | draw a frame | `Ctrl+Shift+A` selects everything in the container (→ OP-032) |
 * | Space (`s`) | drag a dividing line | arrow keys insert space from the focused element |
 *
 * The space twin is the only one that is really new; the other two existed
 * and were just never named as counterparts anywhere.
 */

import type { EditorAnnouncer } from "./announce";
import type { EditorConfiguration } from "./config";
import {
  DEFAULT_BPMN_TEXT,
  textFrom,
  type BpmnText,
  type BpmnTextKey,
} from "../i18n/text";
import { describe } from "./ElementCreation";
import type {
  BpmnElement,
  BpmnShape,
  CanvasLike,
  ElementRegistryLike,
  EventBusLike,
  ModelingLike,
} from "./types";
import { visibleElements } from "./visibility";

export type ToolId = "hand" | "lasso" | "space";

export const TOOL_IDS: readonly ToolId[] = ["hand", "lasso", "space"];

export interface ToolLabel {
  readonly title: string;
  readonly key: string;
  readonly description: string;
}

/** Catalogue keys and key letter per tool. */
const TOOL_TEXT: Readonly<
  Record<ToolId, { title: BpmnTextKey; key: string; description: BpmnTextKey }>
> = {
  hand: {
    title: "editor.tools.hand.title",
    key: "H",
    description: "editor.tools.hand.description",
  },
  lasso: {
    title: "editor.tools.lasso.title",
    key: "L",
    description: "editor.tools.lasso.description",
  },
  space: {
    title: "editor.tools.space.title",
    key: "S",
    description: "editor.tools.space.description",
  },
};

/** Display name and key per tool — one source for palette and announcement. */
export function toolLabels(
  text: BpmnText = DEFAULT_BPMN_TEXT,
): Readonly<Record<ToolId, ToolLabel>> {
  const label = (tool: ToolId): ToolLabel => ({
    title: text.t(TOOL_TEXT[tool].title),
    key: TOOL_TEXT[tool].key,
    description: text.t(TOOL_TEXT[tool].description),
  });
  return { hand: label("hand"), lasso: label("lasso"), space: label("space") };
}

/** The labels in English, for code without a host. */
export const TOOL_LABELS: Readonly<Record<ToolId, ToolLabel>> = toolLabels();

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

/** The slice of a `diagram-js` tool that this service uses. */
interface DiagramToolLike {
  toggle(): void;
  isActive(): boolean;
}

interface SpaceAdjustments {
  movingShapes: BpmnShape[];
  resizingShapes: BpmnShape[];
}

interface SpaceToolLike extends DiagramToolLike {
  calculateAdjustments(
    elements: readonly BpmnElement[],
    axis: "x" | "y",
    delta: number,
    start: number,
  ): SpaceAdjustments;
}

interface SpaceModelingLike extends ModelingLike {
  createSpace(
    movingShapes: readonly BpmnShape[],
    resizingShapes: readonly BpmnShape[],
    delta: { x: number; y: number },
    direction: "n" | "e" | "s" | "w",
    start: number,
  ): void;
}

/** The `didi` service name of the respective `diagram-js` tool. */
const SERVICE_OF: Readonly<Record<ToolId, string>> = {
  hand: "handTool",
  lasso: "lassoTool",
  space: "spaceTool",
};

export class EditorTools {
  static $inject = [
    "eventBus",
    "canvas",
    "injector",
    "elementRegistry",
    "modeling",
    "editorConfig",
    "editorAnnouncer",
  ];

  /**
   * The state. Deliberately kept here and not derived from `toolManager`:
   * the `toolManager` only knows tools that became active via a pointer
   * operation (`dragging.context()`), and would be permanently empty with
   * keyboard-only operation. The palette would then never get an
   * `aria-pressed`.
   */
  private current: ToolId | null = null;

  private readonly eventBus: EventBusLike;
  private readonly labels: Readonly<Record<ToolId, ToolLabel>>;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly injector: InjectorLike,
    private readonly elementRegistry: ElementRegistryLike,
    private readonly modeling: ModelingLike,
    private readonly config: EditorConfiguration,
    private readonly announcer: EditorAnnouncer,
  ) {
    this.eventBus = eventBus;
    this.text = textFrom(injector);
    this.labels = toolLabels(this.text);
    eventBus.on(["diagram.clear", "diagram.destroy"], () => {
      this.current = null;
      this.publish();
    });
  }

  /**
   * Publish the state.
   *
   * An event of its own and not `tool-manager.update`: that belongs to
   * `diagram-js` and only describes what became active via a pointer
   * operation. Whoever hung `aria-pressed` on it would never get an update
   * with keyboard-only operation.
   */
  private publish(): void {
    this.eventBus.fire("editorTools.changed", {
      tool: this.current,
    } as never);
  }

  /** Which tool is on? `null` means: the default tool (selection). */
  active(): ToolId | null {
    return this.current;
  }

  isActive(tool: ToolId): boolean {
    return this.current === tool;
  }

  /**
   * Switch a tool on or off.
   *
   * `true` means "is now on". A second call for the same tool switches it
   * off — that is what one expects of a tool key, and it prevents the dead
   * end in which a keyboard user can no longer find the way back to
   * selection.
   */
  toggle(tool: ToolId): boolean {
    if (!this.config.editable) {
      this.announcer.reject(this.config.disabledReason);
      return false;
    }
    if (this.current === tool) {
      this.cancel();
      return false;
    }
    // Clear away the old one first: `toolManager` allows exactly one active
    // tool, and a leftover `dragging` context intercepts the next pointer
    // events.
    this.deactivateDiagramTool();
    this.current = tool;
    this.activateDiagramTool(tool);
    const label = this.labels[tool];
    this.publish();
    this.announcer.announce(
      this.text.t("editor.tools.switchedOn", {
        title: label.title,
        description: label.description,
      }),
    );
    return true;
  }

  /** Tool off, back to selection. `true` if one was on. */
  cancel(): boolean {
    if (this.current === null) return false;
    const label = this.labels[this.current];
    this.deactivateDiagramTool();
    this.current = null;
    this.publish();
    this.announcer.announce(
      this.text.t("editor.tools.switchedOff", { title: label.title }),
    );
    return true;
  }

  // -------------------------------------------------------------------------
  // The keyboard twin of the space tool
  // -------------------------------------------------------------------------

  /**
   * Inserts space from `origin` on (or removes it, for a negative step).
   *
   * What moves and what grows along is computed by
   * `spaceTool.calculateAdjustments` — the same calculation the mouse
   * operation uses. Rebuilding it here would mean having two answers to
   * "does the pool grow along?", and that is exactly the class of error
   * this package is meant to avoid.
   *
   * The cut lies at the **rear** edge of `origin`: everything to the right
   * of it (or below it) moves, `origin` itself stays put. That is the meaning
   * of "behind this step there is now space".
   */
  makeSpace(origin: BpmnShape, delta: { x: number; y: number }): boolean {
    if (!this.config.editable) {
      this.announcer.reject(this.config.disabledReason);
      return false;
    }
    const spaceTool = this.injector.get<SpaceToolLike>("spaceTool", false);
    const modeling = this.modeling as SpaceModelingLike;
    if (!spaceTool || typeof modeling.createSpace !== "function") {
      this.announcer.reject(this.text.t("editor.tools.spaceUnavailable"));
      return false;
    }

    const axis: "x" | "y" = delta.x !== 0 ? "x" : "y";
    const amount = axis === "x" ? delta.x : delta.y;
    if (amount === 0) return false;
    const start =
      axis === "x" ? origin.x + origin.width : origin.y + origin.height;

    const candidates = visibleElements(this.elementRegistry).filter(
      (element) => (element as BpmnShape).labelTarget === undefined,
    );
    const adjustments = spaceTool.calculateAdjustments(
      candidates,
      axis,
      amount,
      start,
    );
    if (
      adjustments.movingShapes.length === 0 &&
      adjustments.resizingShapes.length === 0
    ) {
      this.announcer.reject(
        this.text.t("editor.tools.nothingBehind", {
          element: describe(origin, this.text),
        }),
      );
      return false;
    }

    const direction = directionOf(axis, amount);
    modeling.createSpace(
      adjustments.movingShapes,
      adjustments.resizingShapes,
      axis === "x" ? { x: amount, y: 0 } : { x: 0, y: amount },
      direction,
      start,
    );
    this.announcer.announce(
      amount > 0
        ? this.text.t("editor.tools.spaceInserted", {
            amount: Math.abs(amount),
            element: describe(origin, this.text),
            moved: adjustments.movingShapes.length,
            resized: adjustments.resizingShapes.length,
          })
        : this.text.t("editor.tools.spaceRemoved", {
            amount: Math.abs(amount),
            element: describe(origin, this.text),
            moved: adjustments.movingShapes.length,
          }),
    );
    return true;
  }

  // -------------------------------------------------------------------------

  private diagramTool(tool: ToolId): DiagramToolLike | null {
    return this.injector.get<DiagramToolLike>(SERVICE_OF[tool], false);
  }

  /**
   * Switch the `diagram-js` tool along, if it is there.
   *
   * Wrapped in `try`, and for a reason: `toggle()` asks for the last seen
   * mouse pointer (`mouse.getLastMoveEvent()`). In a session in which no
   * mouse has moved yet — every keyboard run and every test — there is none.
   * The state of this service must not depend on that: keyboard operation
   * works without the mouse part too, and an exception from the mouse part
   * must not drag it down.
   */
  private activateDiagramTool(tool: ToolId): void {
    const service = this.diagramTool(tool);
    if (!service) return;
    try {
      if (!service.isActive()) service.toggle();
    } catch {
      /* see comment above */
    }
  }

  private deactivateDiagramTool(): void {
    for (const tool of TOOL_IDS) {
      const service = this.diagramTool(tool);
      if (!service) continue;
      try {
        if (service.isActive()) service.toggle();
      } catch {
        /* see comment above */
      }
    }
    // A tool change must not leave a marker on the canvas behind.
    this.canvas.getContainer().classList.remove("djs-lasso-tool-active");
  }
}

export default EditorTools;

/** Axis and sign → compass direction, as `diagram-js` expects it. */
export function directionOf(
  axis: "x" | "y",
  amount: number,
): "n" | "e" | "s" | "w" {
  if (axis === "x") return amount > 0 ? "e" : "w";
  return amount > 0 ? "s" : "n";
}
