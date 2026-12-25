/// <reference lib="dom" />

/**
 * Search within the diagram (plan §4.2: "search with `/`").
 *
 * **What for.** A diagram with 60 activities has no outline you could work
 * your way along; the viewer's graph navigation moves step by step along the
 * control flow, and that is too slow precisely when you know where you want
 * to go. Search is therefore not a convenience but the only *jump-capable*
 * interaction this layer knows — and, without a mouse, the only one at all.
 *
 * **Structure.** An input field with `role="searchbox"` above the canvas, a
 * live result counter, `Enter` jumps to the next match, `Shift+Enter` to the
 * previous one, `Escape` closes and returns focus to the canvas. Matching is
 * on **name and identifier**, normalised for case and accents: whoever types
 * "resume" means "résumé", and a tool that insists otherwise is no tool.
 *
 * **What the search does not do.** It hides nothing and changes nothing. It
 * selects the match, scrolls it into the visible area and announces it — the
 * same three things a click would do. So there is no state you would have to
 * get it back out of.
 */

import { getTypeLabel } from "../draw/semantic";
import type { EditorAnnouncer } from "./announce";
import { DEFAULT_BPMN_TEXT, textFrom, type BpmnText } from "../i18n/text";
import { describe } from "./ElementCreation";
import { focusDiagram } from "./dom";
import type {
  BpmnElement,
  BpmnShape,
  CanvasLike,
  ElementRegistryLike,
  EventBusLike,
  SelectionLike,
} from "./types";
import { visibleElements } from "./visibility";

export const FIND_CLASS = "arctos-bpmn-find";

interface OpenFind {
  readonly node: HTMLElement;
  readonly input: HTMLInputElement;
  readonly status: HTMLElement;
  matches: readonly BpmnElement[];
  index: number;
}

/**
 * Normal form for comparison: lower case, accents removed, whitespace
 * collapsed.
 *
 * `normalize("NFD")` decomposes "é" into "e" + diacritic, the
 * replacement removes the diacritic. Without this step a query without
 * accents does not find a name with them, and in a diagram written in a
 * language with umlauts that is the rule, not the exception.
 */
export function searchKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

/** The text that is searched: name, identifier, type label. */
export function haystack(
  element: BpmnElement,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const bo = element.businessObject as
    { name?: unknown; $type?: unknown } | undefined;
  const name = typeof bo?.name === "string" ? bo.name : "";
  const type = getTypeLabel(
    typeof bo?.$type === "string" ? bo.$type : (element.type ?? ""),
    text,
  );
  return searchKey(`${name} ${element.id} ${type}`);
}

/**
 * The matches for a query, in reading order.
 *
 * A free function, so that a test can check it without a DOM — choosing the
 * matches is the actual substance of this file, the input field is merely
 * its control.
 */
export function matchesFor(
  elements: readonly BpmnElement[],
  query: string,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): BpmnElement[] {
  const key = searchKey(query);
  if (key === "") return [];
  return elements
    .filter((element) => {
      if ((element as BpmnShape).labelTarget !== undefined) return false;
      if (element.parent === undefined) return false;
      return haystack(element, text).includes(key);
    })
    .sort((a, b) => {
      const sa = a as BpmnShape;
      const sb = b as BpmnShape;
      const ya = typeof sa.y === "number" ? sa.y : 0;
      const yb = typeof sb.y === "number" ? sb.y : 0;
      const xa = typeof sa.x === "number" ? sa.x : 0;
      const xb = typeof sb.x === "number" ? sb.x : 0;
      return ya - yb || xa - xb || a.id.localeCompare(b.id);
    });
}

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

export class DiagramFind {
  static $inject = [
    "eventBus",
    "canvas",
    "elementRegistry",
    "selection",
    "editorAnnouncer",
    "injector",
  ];

  private open_: OpenFind | null = null;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly elementRegistry: ElementRegistryLike,
    private readonly selection: SelectionLike,
    private readonly announcer: EditorAnnouncer,
    injector?: InjectorLike | null,
  ) {
    this.text = textFrom(injector);
    eventBus.on(["diagram.clear", "diagram.destroy"], () => {
      this.close(false);
    });
  }

  isOpen(): boolean {
    return this.open_ !== null;
  }

  /** The input field in the DOM — for tests and for `axe`. */
  element(): HTMLElement | null {
    return this.open_?.node ?? null;
  }

  /** The current matches — for tests and for the announcement. */
  matches(): readonly BpmnElement[] {
    return this.open_?.matches ?? [];
  }

  current(): BpmnElement | undefined {
    const open = this.open_;
    return open ? open.matches[open.index] : undefined;
  }

  // -------------------------------------------------------------------------

  open(): void {
    if (this.open_) {
      this.open_.input.focus();
      this.open_.input.select();
      return;
    }
    const container = this.canvas.getContainer();
    const doc = container.ownerDocument;
    const node = doc.createElement("div");
    node.className = FIND_CLASS;
    node.setAttribute("role", "search");

    // [ARCTOS-FULL-2026-08-31 · S12-15] No `innerHTML`, as in the type-change
    // menu and in the keyboard help: no HTML injection point in the tree, not
    // even for constants.
    const label = doc.createElement("label");
    label.className = `${FIND_CLASS}-label`;
    label.htmlFor = `${FIND_CLASS}-input`;
    label.textContent = this.text.t("editor.find.label");

    const input = doc.createElement("input");
    input.id = `${FIND_CLASS}-input`;
    input.className = `${FIND_CLASS}-input`;
    input.type = "search";
    input.autocomplete = "off";
    input.setAttribute("aria-describedby", `${FIND_CLASS}-status`);

    const status = doc.createElement("span");
    status.id = `${FIND_CLASS}-status`;
    status.className = `${FIND_CLASS}-status`;
    status.setAttribute("aria-live", "polite");

    node.append(label, input, status);
    container.appendChild(node);

    const open: OpenFind = { node, input, status, matches: [], index: 0 };
    this.open_ = open;

    open.input.addEventListener("input", () => {
      this.recompute();
    });
    open.input.addEventListener("keydown", (event) => {
      this.onKeyDown(event as KeyboardEvent);
    });
    open.input.focus();
    this.announcer.announce(this.text.t("editor.find.opened"));
  }

  close(returnFocus = true): void {
    const open = this.open_;
    if (!open) return;
    this.open_ = null;
    open.node.remove();
    if (returnFocus) {
      focusDiagram(this.canvas.getContainer());
      this.announcer.announce(this.text.t("editor.find.closed"));
    }
  }

  /** Jump to the next (`1`) or previous (`-1`) match. */
  step(direction: 1 | -1): void {
    const open = this.open_;
    if (!open || open.matches.length === 0) return;
    open.index =
      (open.index + direction + open.matches.length) % open.matches.length;
    this.reveal();
  }

  // -------------------------------------------------------------------------

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      this.step(event.shiftKey ? -1 : 1);
      return;
    }
    // Everything else belongs to the input field; it must not pass through as
    // an editor key — otherwise `Del` would delete the selected element while
    // typing.
    event.stopPropagation();
  }

  private recompute(): void {
    const open = this.open_;
    if (!open) return;
    const query = open.input.value;
    // [ARCTOS-FULL-2026-08-31 · OP-033] No match that cannot be seen. As
    // soon as there is a drill-down into subprocesses (OP-018), the search
    // should be turned back — then it is to find AND open the level; the
    // reasoning is in the header of `visibility.ts`.
    open.matches = matchesFor(
      visibleElements(this.elementRegistry),
      query,
      this.text,
    );
    open.index = 0;
    const count = open.matches.length;
    open.status.textContent =
      query.trim() === "" ? "" : countText(count, this.text);
    if (count > 0) this.reveal();
  }

  /** Select the match, bring it into view, announce it. */
  private reveal(): void {
    const open = this.open_;
    const element = this.current();
    if (!open || !element) return;
    this.selection.select(element);
    try {
      (
        this.canvas as unknown as {
          scrollToElement?: (element: unknown) => void;
        }
      ).scrollToElement?.(element);
    } catch {
      // Without a viewport (jsdom, export) there is nothing to scroll.
    }
    this.announcer.announce(
      this.text.t("editor.find.match", {
        index: open.index + 1,
        count: open.matches.length,
        element: describe(element, this.text),
      }),
    );
  }
}

export default DiagramFind;

/** Only needed internally, but tested: text for the counter. */
export function countText(
  count: number,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return count === 0
    ? text.t("editor.find.noMatches")
    : text.count("editor.find.matches", count);
}
