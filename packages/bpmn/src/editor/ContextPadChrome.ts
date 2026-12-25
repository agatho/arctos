/// <reference lib="dom" />

/**
 * Accessibility and keyboard route of the context menu.
 *
 * The same pattern as for the palette (`PaletteChrome`) and for the same
 * reason: the `diagram-js` framework builds `<div class="djs-context-pad">`
 * with `<div class="entry">` inside. Added here are role, name, focus order
 * and the return path of the focus.
 *
 * The timing is the catch: `contextPad.create` runs **before** the entries
 * are in the DOM (`ContextPad._createHtml` fires it, `_updateAndOpen` appends
 * afterwards). Annotation therefore happens on `contextPad.open` — and anew
 * every time, because the menu is built afresh on every opening.
 */

import { focusDiagram, RovingFocus } from "./dom";
import { describe } from "./ElementCreation";
import { textFrom, type BpmnText, type BpmnTextKey } from "../i18n/text";
import type { EditorAnnouncer } from "./announce";
import type { BpmnElement, CanvasLike, EventBusLike } from "./types";

interface ContextPadLike {
  close(): void;
}

interface PadCurrent {
  html?: HTMLElement;
  target?: BpmnElement | BpmnElement[];
}

export class ContextPadChrome {
  static $inject = [
    "eventBus",
    "canvas",
    "contextPad",
    "editorAnnouncer",
    "injector",
  ];

  private roving: RovingFocus | null = null;
  private node: HTMLElement | null = null;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly contextPad: ContextPadLike,
    private readonly announcer: EditorAnnouncer,
    injector?: { get<T>(name: string, strict?: boolean): T | null },
  ) {
    this.text = textFrom(injector);
    eventBus.on("contextPad.open", (event: { current?: PadCurrent }) => {
      const current = event.current;
      if (current?.html) this.annotate(current.html, current.target);
    });
    eventBus.on(["contextPad.close", "diagram.destroy"], () => {
      this.release();
    });
  }

  /** The menu in the DOM — for tests and for `axe`. */
  element(): HTMLElement | null {
    return this.node;
  }

  /** Bring focus into the menu. */
  focus(): boolean {
    return this.roving?.focusFirst() !== undefined;
  }

  private annotate(
    html: HTMLElement,
    target: BpmnElement | BpmnElement[] | undefined,
  ): void {
    this.release();
    this.node = html;
    html.setAttribute("role", "toolbar");
    html.setAttribute("aria-orientation", "horizontal");
    html.setAttribute("aria-label", labelFor(target, this.text));

    for (const group of Array.from(
      html.querySelectorAll<HTMLElement>("[data-group]"),
    )) {
      const id = group.getAttribute("data-group") ?? "";
      group.setAttribute("role", "group");
      const key = GROUP_LABELS[id];
      group.setAttribute("aria-label", key ? this.text.t(key) : id);
    }

    this.roving = new RovingFocus(html, {
      selector: "button.entry",
      orientation: "both",
      onExit: () => {
        this.contextPad.close();
        focusDiagram(this.canvas.getContainer());
        this.announcer.announce(this.text.t("editor.contextPad.closed"));
      },
      onFocus: (element) => {
        this.announcer.announce(element.getAttribute("aria-label") ?? "");
      },
    });
  }

  private release(): void {
    this.roving?.destroy();
    this.roving = null;
    this.node = null;
  }
}

export default ContextPadChrome;

/** Group identifier (as `ContextPadProvider` sets it) to its label key. */
const GROUP_LABELS: Readonly<Record<string, BpmnTextKey>> = {
  edit: "editor.contextPad.group.edit",
  append: "editor.contextPad.group.append",
  connect: "editor.contextPad.group.connect",
  structure: "editor.contextPad.group.structure",
  align: "editor.contextPad.group.align",
  remove: "editor.contextPad.group.remove",
  navigate: "editor.contextPad.group.navigate",
};

function labelFor(
  target: BpmnElement | BpmnElement[] | undefined,
  text: BpmnText,
): string {
  if (Array.isArray(target)) {
    return text.t("editor.contextPad.toolbarLabel.multiple", {
      n: target.length,
    });
  }
  if (!target) return text.t("editor.contextPad.toolbarLabel.fallback");
  return text.t("editor.contextPad.toolbarLabel.single", {
    element: describe(target, text),
  });
}
