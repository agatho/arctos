/// <reference lib="dom" />

/**
 * Accessibility and keyboard path of the palette.
 *
 * The `diagram-js` framework builds the palette as nested `<div>`s without a
 * role. What is added here is exactly what audit finding S14-10 found
 * missing: **role, accessible name, focus order, keyboard path** — and an
 * announcement on every focus change, so that a screen reader user can listen
 * through the palette without creating anything.
 *
 * Structure: `role="toolbar"` with `aria-orientation="vertical"`, inside it
 * one `role="group"` per group with the group name, inside that the buttons.
 * Tab leads **once** into the palette (roving tabindex), the arrow keys move
 * within it, `Escape` leads back to the canvas.
 */

import { textFrom, type BpmnText } from "../i18n/text";
import { paletteGroups } from "./catalog";
import { focusDiagram, RovingFocus } from "./dom";
import type { EditorAnnouncer } from "./announce";
import type { EditorConfiguration } from "./config";
import type { CanvasLike, EventBusLike } from "./types";

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

export class PaletteChrome {
  static $inject = [
    "eventBus",
    "canvas",
    "editorConfig",
    "editorAnnouncer",
    "injector",
  ];

  private container: HTMLElement | null = null;
  private roving: RovingFocus | null = null;
  private readonly text: BpmnText;
  private readonly groupLabels: ReadonlyMap<string, string>;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly config: EditorConfiguration,
    private readonly announcer: EditorAnnouncer,
    injector?: InjectorLike | null,
  ) {
    this.text = textFrom(injector);
    this.groupLabels = new Map(
      paletteGroups(this.text).map((group) => [group.id, group.label]),
    );
    eventBus.on("palette.create", (event: { container?: HTMLElement }) => {
      if (event.container) this.attach(event.container);
    });
    // `palette.changed` runs at the end of every rebuild — the groups and
    // entries only exist then.
    eventBus.on("palette.changed", () => {
      this.annotate();
    });
    // [ARCTOS-FULL-2026-08-31 · OP-031] The tool state as `aria-pressed`. It
    // is updated directly on the button instead of via a rebuild of the
    // palette: a rebuild discards the focus, and whoever has just switched
    // the tool on with the keyboard would then stand at the start of the
    // list.
    eventBus.on("editorTools.changed", (event: { tool?: string | null }) => {
      this.markTool(event.tool ?? null);
    });
    eventBus.on(["diagram.destroy"], () => {
      this.destroy();
    });
  }

  /** Move focus into the palette (region switch with F6). */
  focus(): boolean {
    const entry = this.roving?.focusFirst();
    return entry !== undefined;
  }

  /** The root element of the palette — for tests and for `axe`. */
  element(): HTMLElement | null {
    return this.container;
  }

  private attach(container: HTMLElement): void {
    this.container = container;
    container.setAttribute("role", "toolbar");
    container.setAttribute("aria-orientation", "vertical");
    container.setAttribute(
      "aria-label",
      this.config.editable
        ? this.text.t("editor.palette.label")
        : this.text.t("editor.palette.labelReadOnly", {
            reason: this.config.disabledReason,
          }),
    );

    // The framework's toggle button is a `div` without a role. It gets no
    // role but is hidden from assistive technology: its function (one/two
    // columns) is purely visual and has no counterpart in keyboard
    // operation.
    const toggle = container.querySelector(".djs-palette-toggle");
    toggle?.setAttribute("aria-hidden", "true");

    this.roving = new RovingFocus(container, {
      selector: "button.entry",
      orientation: "both",
      onExit: () => {
        focusDiagram(this.canvas.getContainer());
        this.announcer.announce(this.text.t("editor.palette.left"));
      },
      onFocus: (element) => {
        const label = element.getAttribute("aria-label") ?? "";
        this.announcer.announce(label);
      },
    });
    this.annotate();
  }

  /** Set `aria-pressed` on each tool button to the new state. */
  private markTool(active: string | null): void {
    const container = this.container;
    if (!container) return;
    for (const node of Array.from(
      container.querySelectorAll<HTMLElement>("[data-action^='tool.']"),
    )) {
      const id = (node.getAttribute("data-action") ?? "").slice("tool.".length);
      const button = node.matches("button")
        ? node
        : node.querySelector<HTMLElement>("button.entry");
      button?.setAttribute("aria-pressed", id === active ? "true" : "false");
    }
  }

  /** Name the groups and reset the tab index. */
  private annotate(): void {
    const container = this.container;
    if (!container) return;
    for (const group of Array.from(
      container.querySelectorAll<HTMLElement>("[data-group]"),
    )) {
      const id = group.getAttribute("data-group") ?? "";
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", this.groupLabels.get(id) ?? id);
    }
    this.roving?.refresh();
  }

  private destroy(): void {
    this.roving?.destroy();
    this.roving = null;
    this.container = null;
  }
}

export default PaletteChrome;
