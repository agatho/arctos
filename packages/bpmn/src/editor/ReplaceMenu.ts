/// <reference lib="dom" />

/**
 * The menu for changing the type.
 *
 * **Why not `features/popup-menu` from `diagram-js`.** The framework is
 * present and works, but it renders via the bundled Preact layer
 * (`diagram-js/lib/ui`). The accessibility of this menu — role, focus trap,
 * `aria-activedescendant`, the return path of the focus — would then depend
 * on foreign markup that this layer can neither check nor change; and
 * `preact` is not a declared dependency of `@grc/bpmn`. A menu is 120 lines
 * of DOM. Handing over the accessibility for that would be the worse trade.
 *
 * Structure following the ARIA authoring practices for menus: `role="menu"`
 * with `role="menuitem"` buttons, roving tabindex, `Escape` closes and
 * returns the focus **to the element** from which it was opened. The return
 * path of the focus is the part that retrofitted menus regularly forget and
 * that otherwise drops a keyboard user at the top of the page.
 */

import { replaceOptionsFor } from "./catalog";
import { focusDiagram, RovingFocus } from "./dom";
import { describe } from "./ElementCreation";
import { textFrom, type BpmnText } from "../i18n/text";
import type { EditorAnnouncer } from "./announce";
import type {
  BpmnShape,
  CanvasLike,
  EventBusLike,
  ModelingLike,
  ReplaceOption,
  RulesLike,
  SelectionLike,
} from "./types";

interface OpenMenu {
  readonly element: BpmnShape;
  readonly node: HTMLElement;
  readonly roving: RovingFocus;
  readonly options: readonly ReplaceOption[];
  readonly returnFocus: HTMLElement | null;
}

export class ReplaceMenu {
  static $inject = [
    "eventBus",
    "canvas",
    "modeling",
    "rules",
    "selection",
    "editorAnnouncer",
    "injector",
  ];

  private open_: OpenMenu | null = null;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly modeling: ModelingLike,
    private readonly rules: RulesLike,
    private readonly selection: SelectionLike,
    private readonly announcer: EditorAnnouncer,
    injector?: { get<T>(name: string, strict?: boolean): T | null },
  ) {
    this.text = textFrom(injector);
    eventBus.on(
      ["diagram.clear", "diagram.destroy", "canvas.viewbox.changed"],
      () => {
        this.close(false);
      },
    );
  }

  isOpen(): boolean {
    return this.open_ !== null;
  }

  /** The menu in the DOM — for tests and for `axe`. */
  element(): HTMLElement | null {
    return this.open_?.node ?? null;
  }

  /** The targets the rules allow for this element. */
  optionsFor(element: BpmnShape): ReplaceOption[] {
    return replaceOptionsFor(element, this.text).filter((option) =>
      Boolean(
        this.rules.allowed("shape.replace", {
          element,
          oldShape: element,
          newData: { type: option.type },
        }),
      ),
    );
  }

  /**
   * Opens the menu next to the element.
   *
   * Returns `false` if there is nothing to offer — and announces that,
   * instead of showing an empty menu.
   */
  openFor(element: BpmnShape): boolean {
    this.close(false);
    const options = this.optionsFor(element);
    if (options.length === 0) {
      this.announcer.reject(
        this.text.t("editor.replace.noOptions", {
          element: describe(element, this.text),
        }),
      );
      return false;
    }

    const container = this.canvas.getContainer();
    const node = document.createElement("div");
    node.className = "arctos-bpmn-replace-menu";
    node.setAttribute("role", "menu");
    node.setAttribute(
      "aria-label",
      this.text.t("editor.replace.menuLabel", {
        element: describe(element, this.text),
      }),
    );
    node.style.position = "absolute";
    node.style.zIndex = "120";

    const viewbox = this.canvas.viewbox();
    const scale = viewbox.scale || 1;
    node.style.left = `${String((element.x + element.width - viewbox.x) * scale)}px`;
    node.style.top = `${String((element.y - viewbox.y) * scale)}px`;

    // [ARCTOS-FULL-2026-08-31 · S12-15] No `innerHTML`. The strings were
    // escaped here, so the finding was not a hole — but the repo-wide
    // invariant in apps/web/src/__tests__/security/frontend-invariants.test.ts
    // forbids the pattern, and rightly so: a template that is escaped today
    // is one line of refactoring away from an unescaped one. Building via
    // createElement/textContent makes the class of error impossible instead
    // of avoiding it.
    for (const option of options) {
      const entry = document.createElement("button");
      entry.type = "button";
      entry.setAttribute("role", "menuitem");
      entry.className = "entry";
      entry.dataset["replace"] = option.id;
      entry.textContent = option.label;
      node.appendChild(entry);
    }

    node.addEventListener("click", (event) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>(
        "[data-replace]",
      );
      const id = target?.getAttribute("data-replace");
      if (!id) return;
      const option = options.find((candidate) => candidate.id === id);
      if (option) this.apply(element, option);
      event.preventDefault();
      event.stopPropagation();
    });

    const active = container.ownerDocument.activeElement;
    const roving = new RovingFocus(node, {
      selector: "button[role='menuitem']",
      orientation: "vertical",
      onExit: () => {
        this.close(true);
      },
    });

    container.appendChild(node);
    this.open_ = {
      element,
      node,
      roving,
      options,
      returnFocus: active instanceof HTMLElement ? active : null,
    };
    roving.focusFirst();
    this.announcer.announce(
      this.text.t("editor.replace.opened", {
        element: describe(element, this.text),
        n: options.length,
      }),
    );
    return true;
  }

  /** Performs the change. */
  apply(element: BpmnShape, option: ReplaceOption): BpmnShape | null {
    this.close(false);
    const newData: Record<string, unknown> = {
      type: option.type,
      ...(option.attrs ?? {}),
    };
    if (option.eventDefinitionType !== undefined) {
      newData["eventDefinitionType"] = option.eventDefinitionType;
    }
    if (
      !this.rules.allowed("shape.replace", {
        element,
        oldShape: element,
        newData,
      })
    ) {
      this.announcer.reject(
        this.text.t("editor.replace.notAllowed", {
          option: option.label,
          element: describe(element, this.text),
        }),
      );
      return null;
    }
    const replaced = this.modeling.replaceShape(element, newData);
    this.selection.select(replaced);
    this.announcer.announce(
      this.text.t("editor.replace.done", {
        option: option.label,
        id: replaced.id,
      }),
    );
    return replaced;
  }

  /** Closes the menu; `restoreFocus` returns the focus to the starting point. */
  close(restoreFocus: boolean): void {
    const open = this.open_;
    if (!open) return;
    this.open_ = null;
    open.roving.destroy();
    open.node.remove();
    if (restoreFocus) {
      if (open.returnFocus && open.returnFocus.isConnected) {
        open.returnFocus.focus();
      } else {
        focusDiagram(this.canvas.getContainer());
      }
      this.announcer.announce(this.text.t("editor.replace.cancelled"));
    }
  }
}

export default ReplaceMenu;
