/// <reference lib="dom" />

/**
 * Small DOM helpers of the editor layer.
 *
 * Two things live here because they would otherwise turn out slightly
 * different in six places: **escaping** text that goes into an attribute, and
 * **moving focus** within a toolbar (roving tabindex).
 *
 * On roving tabindex: in a toolbar exactly *one* button is in the tab
 * sequence; the arrow keys move focus within it. That is the ARIA authoring
 * practice for `role="toolbar"` and `role="menu"` and the reason why a palette
 * with 17 entries does not lengthen the page's tab sequence by 17 stops.
 */

const ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text that is written into an HTML attribute or into text content. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);
}

export interface RovingFocusOptions {
  /** Selector for the controls within the container. */
  readonly selector: string;
  /** `vertical` moves with ↑/↓, `horizontal` with ←/→, `both` with all four. */
  readonly orientation?: "vertical" | "horizontal" | "both";
  /** Called when `Escape` leaves the area. */
  readonly onExit?: () => void;
  /** Called on every focus change — for the announcement. */
  readonly onFocus?: (element: HTMLElement, index: number) => void;
  /**
   * Activation with `Enter`/`Space`.
   *
   * A browser does this by itself for a `<button>`. It is nevertheless done
   * **here** — with `preventDefault`, so that it does not happen twice —
   * because otherwise keyboard operation could only be tested in an
   * environment that provides this synthesis. jsdom does not, and an
   * assurance "buildable without a mouse" that depends on the mouse in the
   * test is no assurance.
   */
  readonly activate?: (element: HTMLElement) => void;
}

/**
 * Manages the roving tab index in a container.
 *
 * Deliberately without state outside the DOM: the entries are read afresh on
 * every key press, because the palette and context menu can rebuild their
 * content at any time.
 */
export class RovingFocus {
  private readonly onKeyDown: (event: KeyboardEvent) => void;
  private destroyed = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly options: RovingFocusOptions,
  ) {
    this.onKeyDown = (event) => {
      this.handleKey(event);
    };
    container.addEventListener("keydown", this.onKeyDown);
    this.refresh();
  }

  /** After the content is rebuilt: set the tab indices again. */
  refresh(): void {
    const entries = this.entries();
    entries.forEach((entry, index) => {
      entry.tabIndex = index === 0 ? 0 : -1;
    });
  }

  entries(): HTMLElement[] {
    return Array.from(
      this.container.querySelectorAll<HTMLElement>(this.options.selector),
    );
  }

  /** Focuses the entry at position `index` (0-based, wrapped). */
  focusIndex(index: number): HTMLElement | undefined {
    const entries = this.entries();
    if (entries.length === 0) return undefined;
    const bounded =
      ((index % entries.length) + entries.length) % entries.length;
    const target = entries[bounded];
    if (!target) return undefined;
    for (const entry of entries) {
      entry.tabIndex = entry === target ? 0 : -1;
    }
    target.focus();
    this.options.onFocus?.(target, bounded);
    return target;
  }

  focusFirst(): HTMLElement | undefined {
    return this.focusIndex(0);
  }

  private currentIndex(): number {
    const entries = this.entries();
    const active = this.container.ownerDocument.activeElement;
    const index = entries.findIndex((entry) => entry === active);
    return index === -1 ? 0 : index;
  }

  private handleKey(event: KeyboardEvent): void {
    if (this.destroyed) return;
    const orientation = this.options.orientation ?? "vertical";
    const vertical = orientation === "vertical" || orientation === "both";
    const horizontal = orientation === "horizontal" || orientation === "both";

    let delta = 0;
    switch (event.key) {
      case "ArrowDown":
        if (!vertical) return;
        delta = 1;
        break;
      case "ArrowUp":
        if (!vertical) return;
        delta = -1;
        break;
      case "ArrowRight":
        if (!horizontal) return;
        delta = 1;
        break;
      case "ArrowLeft":
        if (!horizontal) return;
        delta = -1;
        break;
      case "Home":
        this.focusIndex(0);
        event.preventDefault();
        event.stopPropagation();
        return;
      case "End":
        this.focusIndex(this.entries().length - 1);
        event.preventDefault();
        event.stopPropagation();
        return;
      case "Escape":
        this.options.onExit?.();
        event.preventDefault();
        event.stopPropagation();
        return;
      case "Enter":
      case " ": {
        const active = this.container.ownerDocument.activeElement;
        if (
          !(active instanceof HTMLElement) ||
          !this.container.contains(active)
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const activate =
          this.options.activate ??
          ((node: HTMLElement) => {
            node.click();
          });
        activate(active);
        return;
      }
      default:
        return;
    }
    this.focusIndex(this.currentIndex() + delta);
    event.preventDefault();
    event.stopPropagation();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.removeEventListener("keydown", this.onKeyDown);
  }
}

/**
 * Focus back onto the canvas.
 *
 * The container that `canvas.getContainer()` returns is a `<div>` without
 * `tabindex` — `focus()` on it does **nothing**, neither in the browser nor in
 * jsdom. The tab stop is carried by the outer container (`GraphA11y` sets it,
 * `src/viewer/a11y.ts`), and that is an ancestor. Hence the upward search for
 * the focusable element.
 *
 * If none is found — the editor runs without the viewer layer — the canvas
 * container gets `tabindex="-1"`. That makes it programmatically focusable
 * **without** putting a second tab stop into the page.
 */
export function focusDiagram(container: HTMLElement): HTMLElement {
  const host = keyboardHost(container);
  if (host === container && !container.hasAttribute("tabindex")) {
    container.tabIndex = -1;
  }
  host.focus();
  return host;
}

/**
 * [WAVE-6C · 2026-09-08] The node that receives the canvas's keys.
 *
 * Exactly the node that {@link focusDiagram} focuses — and that is the point:
 * a `keydown` bubbles **up**, not down. As long as the tab stop sits on an
 * ANCESTOR of the canvas container (in the product it does: `GraphA11y` sets
 * it on the outer `<div>`, `src/viewer/a11y.ts`), a key press never reaches a
 * listener on the container.
 *
 * Measured at `f512c704` in the browser: after "Connect" in the context menu,
 * `document.activeElement` was the outer `<div class="h-full w-full …">`, the
 * mode was running according to the status announcement ("Target 1 of 1:
 * Task Task_1"), and `Enter` created no edge — the listener sat on
 * `.djs-container`, a CHILD of that `<div>`. Keyboard operation of our own
 * engine had no effect in the browser.
 *
 * Why the unit tests did not show this: they send their events directly to
 * `canvas.getContainer()`. The listener fires there because the target is the
 * listener node itself — a gate that only triggers under its own assumption.
 */
export function keyboardHost(container: HTMLElement): HTMLElement {
  let node: HTMLElement | null = container;
  while (node) {
    if (node.hasAttribute("tabindex")) {
      return node;
    }
    node = node.parentElement;
  }
  return container;
}

/** Is `node` inside a text input field? */
export function isTextInput(node: EventTarget | null): boolean {
  if (!(node instanceof Element)) return false;
  const name = node.tagName.toLowerCase();
  if (name === "textarea" || name === "input" || name === "select") return true;
  return (node as HTMLElement).isContentEditable === true;
}
