/// <reference lib="dom" />

/**
 * Direct labelling — double-click and `F2`.
 *
 * **Why there is a `<textarea>` here and not `diagram-js-direct-editing`.**
 * That package (MIT, present in the monorepo) carries the main load in
 * `bpmn-js`; its input field is a `contenteditable` `<div>`. Three reasons
 * speak against it for this layer, and all three are in the brief:
 *
 * 1. **Accessibility is not an afterthought.** A `contenteditable` `div` has
 *    no role, no accessible name and, in several screen readers, no reliable
 *    input behaviour. A `<textarea>` with `aria-label` is a form field that
 *    every assistive technology knows.
 * 2. **`@grc/bpmn` does not declare the package** as a dependency; it only
 *    sits hoisted in the root `node_modules` of `apps/web`. Silent use would
 *    be a dependency missing from the package manifest.
 * 3. It ships **no types**; under `strict` it would need its own declaration
 *    file — so code here in any case.
 *
 * The behaviour is the same: field over the element, multi-line, `Escape`
 * discards, `Enter` applies, `Shift+Enter` breaks the line, `Tab` applies and
 * moves on to the next element.
 */

import { getTypeLabel } from "../draw/semantic";
import {
  externalLabelBounds,
  hasExternalLabel,
  labelText,
} from "../modeling/labels";
import { boOf } from "../modeling/util";
import type { EditorAnnouncer } from "./announce";
import { DEFAULT_BPMN_TEXT, textFrom, type BpmnText } from "../i18n/text";
import { describe } from "./ElementCreation";
import { focusDiagram, isTextInput } from "./dom";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnShape,
  Bounds,
  CanvasLike,
  ElementRegistryLike,
  EventBusLike,
  ModelingLike,
  SelectionLike,
} from "./types";
import { visibleElements } from "./visibility";

/** Minimum size of the input field, so that an event stays labellable too. */
const MIN_WIDTH = 90;
const MIN_HEIGHT = 24;

interface ActiveEditing {
  readonly element: BpmnElement;
  readonly textarea: HTMLTextAreaElement;
  readonly original: string;
  readonly wrapper: HTMLElement;
}

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

export class LabelEditing {
  static $inject = [
    "eventBus",
    "canvas",
    "modeling",
    "elementRegistry",
    "selection",
    "editorAnnouncer",
    "injector",
  ];

  private active: ActiveEditing | null = null;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly modeling: ModelingLike,
    private readonly elementRegistry: ElementRegistryLike,
    private readonly selection: SelectionLike,
    private readonly announcer: EditorAnnouncer,
    injector?: InjectorLike | null,
  ) {
    this.text = textFrom(injector);
    eventBus.on("element.dblclick", (event: { element?: BpmnElement }) => {
      if (event.element) this.activate(event.element);
    });
    // If the diagram is replaced, the field hangs over an element that no
    // longer exists. Discarding is the only correct answer here: applying
    // would mean writing into a foreign document.
    eventBus.on(["diagram.clear", "diagram.destroy"], () => {
      this.cancel();
    });
  }

  isActive(element?: BpmnElement): boolean {
    if (!this.active) return false;
    return element === undefined || this.active.element === element;
  }

  /** The active input field — for tests and for the keyboard path. */
  input(): HTMLTextAreaElement | null {
    return this.active?.textarea ?? null;
  }

  /** Can this element be labelled at all? */
  canEdit(element: BpmnElement | undefined): boolean {
    if (!element) return false;
    const shape = element as BpmnShape;
    if (shape.labelTarget !== undefined) return true;
    const bo = boOf(element);
    if (!bo) return false;
    return typeof bo["name"] === "string" || labelableType(bo.$type);
  }

  /**
   * Opens the field over the element.
   *
   * For a label (`labelTarget`) the **target** is edited, not the label:
   * otherwise the name would be written onto the label shape, which has no
   * semantics of its own in the model.
   */
  activate(element: BpmnElement): boolean {
    const target = (element as BpmnShape).labelTarget ?? element;
    if (!this.canEdit(target)) {
      this.announcer.reject(
        this.text.t("editor.label.notLabellable", {
          element: describe(target, this.text),
        }),
      );
      return false;
    }
    this.cancel();

    const bounds = this.boundsFor(target);
    const container = this.canvas.getContainer();
    const wrapper = document.createElement("div");
    wrapper.className = "arctos-bpmn-label-editing";
    wrapper.style.position = "absolute";
    wrapper.style.zIndex = "100";

    const viewbox = this.canvas.viewbox();
    const scale = viewbox.scale || 1;
    wrapper.style.left = `${String((bounds.x - viewbox.x) * scale)}px`;
    wrapper.style.top = `${String((bounds.y - viewbox.y) * scale)}px`;
    wrapper.style.width = `${String(Math.max(bounds.width, MIN_WIDTH) * scale)}px`;

    const textarea = document.createElement("textarea");
    textarea.className = "arctos-bpmn-label-input";
    textarea.rows = 2;
    textarea.value = labelText(boOf(target));
    textarea.setAttribute(
      "aria-label",
      this.text.t("editor.label.inputLabel", {
        element: describe(target, this.text),
      }),
    );
    textarea.style.width = "100%";
    textarea.style.minHeight = `${String(Math.max(bounds.height, MIN_HEIGHT) * scale)}px`;
    textarea.style.resize = "none";

    textarea.addEventListener("keydown", (event) => {
      this.handleKey(event);
    });
    // Clicking elsewhere applies — that is the expectation from every editor.
    textarea.addEventListener("blur", () => {
      if (this.active?.textarea === textarea) this.complete();
    });

    wrapper.appendChild(textarea);
    container.appendChild(wrapper);

    this.active = {
      element: target,
      textarea,
      original: textarea.value,
      wrapper,
    };

    textarea.focus();
    textarea.select();
    this.announcer.announce(
      this.text.t("editor.label.editing", {
        element: describe(target, this.text),
      }),
    );
    return true;
  }

  /** Applies the value and closes the field. */
  complete(): void {
    const active = this.active;
    if (!active) return;
    const value = active.textarea.value;
    this.close();
    if (value !== active.original) {
      this.modeling.updateLabel(active.element, value);
      this.announcer.announce(
        value.trim() === ""
          ? this.text.t("editor.label.removed", {
              element: describe(active.element, this.text),
            })
          : this.text.t("editor.label.labelled", {
              element: describe(active.element, this.text),
              value,
            }),
      );
    } else {
      this.announcer.announce(this.text.t("editor.label.unchanged"));
    }
  }

  /** Discards the value and closes the field. */
  cancel(): void {
    const active = this.active;
    if (!active) return;
    this.close();
    this.announcer.announce(this.text.t("editor.label.discarded"));
  }

  private close(): void {
    const active = this.active;
    this.active = null;
    active?.wrapper.remove();
  }

  private handleKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      this.cancel();
      this.focusCanvas();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      this.complete();
      this.focusCanvas();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === "Tab") {
      const current = this.active?.element;
      this.complete();
      const next = this.nextLabelable(current, event.shiftKey ? -1 : 1);
      if (next) {
        this.selection.select(next);
        this.activate(next);
      } else {
        this.focusCanvas();
      }
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Everything else belongs to the text field — the editor must not
    // intercept it.
    event.stopPropagation();
  }

  private focusCanvas(): void {
    focusDiagram(this.canvas.getContainer());
  }

  /**
   * The next labellable element in reading order (top-left first).
   *
   * Deliberately geometric and not topological: `Tab` in labelling mode is a
   * *data-entry* path ("name all boxes one after another"), and for that the
   * arrangement in the picture helps more than the flow.
   */
  private nextLabelable(
    current: BpmnElement | undefined,
    direction: 1 | -1,
  ): BpmnElement | undefined {
    // [ARCTOS-FULL-2026-08-31 · OP-033] `Tab` must not land in a collapsed
    // subprocess: the input field would appear at the spot where the
    // element WOULD be drawn, and that spot is empty.
    const candidates = visibleElements(this.elementRegistry)
      .filter(
        (element) =>
          (element as BpmnShape).labelTarget === undefined &&
          element.parent !== undefined &&
          this.canEdit(element),
      )
      .sort((a, b) => {
        const pa = anchorOf(a);
        const pb = anchorOf(b);
        return pa.y - pb.y || pa.x - pb.x || a.id.localeCompare(b.id);
      });
    if (candidates.length === 0) return undefined;
    const index = current
      ? candidates.findIndex((element) => element === current)
      : -1;
    const next = (index + direction + candidates.length) % candidates.length;
    return candidates[next];
  }

  private boundsFor(element: BpmnElement): Bounds {
    const shape = element as BpmnShape;
    const bo = boOf(element);
    if (hasExternalLabel(bo) || typeof shape.width !== "number") {
      return externalLabelBounds(element, element.di);
    }
    return { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
  }
}

export default LabelEditing;

/** Is this text field currently focused? The keyboard service asks this. */
export function isEditingTarget(target: EventTarget | null): boolean {
  return isTextInput(target);
}

function labelableType(type: string | undefined): boolean {
  if (typeof type !== "string") return false;
  return (
    type.startsWith("bpmn:") &&
    type !== "bpmn:Process" &&
    type !== "bpmn:Collaboration"
  );
}

function anchorOf(element: BpmnElement): { x: number; y: number } {
  const shape = element as BpmnShape;
  if (typeof shape.width === "number") return { x: shape.x, y: shape.y };
  const waypoints = (element as BpmnConnection).waypoints;
  const first = Array.isArray(waypoints) ? waypoints[0] : undefined;
  return first ?? { x: 0, y: 0 };
}

/** Only for the announcement: type name of an element. */
export function typeNameOf(
  element: BpmnElement,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const bo = boOf(element);
  return getTypeLabel(bo?.$type ?? element.type ?? "", text);
}
