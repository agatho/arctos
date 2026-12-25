/// <reference lib="dom" />

/**
 * Resizing — handles, minimum dimensions, keyboard path.
 *
 * `diagram-js` supplies `features/resize` with handles, preview and
 * snapping; the permission ("what can be resized at all") **and the lower
 * bound** are answered by `BpmnRules.canResize` in `src/modeling`. Both are
 * used; neither is decided a second time here.
 *
 * `Resize` reads the lower bound from `context.minDimensions`, which a
 * listener on `resize.start` may set. This service fetches it from the rule
 * and enters it there — the wiring between an answer from the modelling
 * layer and a `diagram-js` convention, nothing more.
 */

import { minDimensionsFor, type Dimensions } from "../modeling/BpmnRules";
import type { EditorAnnouncer } from "./announce";
import { describe } from "./ElementCreation";
import { textFrom, type BpmnText } from "../i18n/text";
import type {
  Bounds,
  BpmnShape,
  EventBusLike,
  ModelingLike,
  RulesLike,
} from "./types";

const HIGH_PRIORITY = 1500;

/** Directions, as `diagram-js` writes them. */
export type ResizeDirection = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w";

/**
 * Passed through, not reformulated: the lower bound is a rule and lives in
 * `src/modeling/BpmnRules.ts`. The name stays here because the interaction
 * layer knows it.
 */
export { minDimensionsFor };
export type { Dimensions };

export class ResizeBehavior {
  static $inject = [
    "eventBus",
    "modeling",
    "rules",
    "editorAnnouncer",
    "injector",
  ];

  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly modeling: ModelingLike,
    private readonly rules: RulesLike,
    private readonly announcer: EditorAnnouncer,
    injector?: { get<T>(name: string, strict?: boolean): T | null },
  ) {
    this.text = textFrom(injector);
    eventBus.on(
      "resize.start",
      HIGH_PRIORITY,
      (event: {
        context?: { shape?: BpmnShape; minDimensions?: Dimensions };
      }) => {
        const context = event.context;
        if (!context?.shape || context.minDimensions) return;
        const min = this.minDimensions(context.shape);
        if (min) context.minDimensions = min;
      },
    );
  }

  /** May this element be resized? */
  canResize(shape: BpmnShape, newBounds?: Bounds): boolean {
    return this.minDimensions(shape, newBounds) !== undefined;
  }

  /**
   * The lower bound the rule names for this shape — `undefined` if it
   * forbids resizing altogether.
   */
  minDimensions(shape: BpmnShape, newBounds?: Bounds): Dimensions | undefined {
    const verdict = this.rules.allowed("shape.resize", { shape, newBounds });
    if (verdict === false || verdict === null || verdict === undefined) {
      return undefined;
    }
    const named = (verdict as { minDimensions?: Dimensions }).minDimensions;
    // `true` stays permitted — a foreign rule may still just say "yes".
    return named ?? minDimensionsFor(shape);
  }

  /**
   * Resize by value — the keyboard path to the handles.
   *
   * `direction` says which edge is moved; `delta` by how much. The minimum
   * dimensions are enforced **here** and not left to the caller, so that the
   * mouse and keyboard paths have the same lower bound.
   */
  resizeBy(
    shape: BpmnShape,
    direction: ResizeDirection,
    delta: { x: number; y: number },
  ): boolean {
    const min = this.minDimensions(shape);
    if (!min) {
      this.announcer.reject(
        this.text.t("editor.resize.notResizable", {
          element: describe(shape, this.text),
        }),
      );
      return false;
    }
    const bounds = resizeBounds(shape, direction, delta, min);
    if (
      bounds.width === shape.width &&
      bounds.height === shape.height &&
      bounds.x === shape.x &&
      bounds.y === shape.y
    ) {
      this.announcer.reject(
        this.text.t("editor.resize.minimumReached", {
          width: min.width,
          height: min.height,
        }),
      );
      return false;
    }
    if (!this.canResize(shape, bounds)) {
      this.announcer.reject(this.text.t("editor.resize.notAllowed"));
      return false;
    }
    this.modeling.resizeShape(shape, bounds);
    this.announcer.announce(
      this.text.t("editor.resize.resized", {
        element: describe(shape, this.text),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
      }),
    );
    return true;
  }
}

export default ResizeBehavior;

/**
 * New dimensions from direction and delta, bounded by the minimum
 * dimensions.
 *
 * Extracted and exported because it is the only calculation here that must
 * be testable without a DOM.
 */
export function resizeBounds(
  shape: Bounds,
  direction: ResizeDirection,
  delta: { x: number; y: number },
  min: Dimensions,
): Bounds {
  let { x, y, width, height } = shape;

  if (direction.includes("e")) {
    width = Math.max(min.width, width + delta.x);
  }
  if (direction.includes("w")) {
    const nextWidth = Math.max(min.width, width - delta.x);
    x += width - nextWidth;
    width = nextWidth;
  }
  if (direction.includes("s")) {
    height = Math.max(min.height, height + delta.y);
  }
  if (direction.includes("n")) {
    const nextHeight = Math.max(min.height, height - delta.y);
    y += height - nextHeight;
    height = nextHeight;
  }
  return { x, y, width, height };
}
