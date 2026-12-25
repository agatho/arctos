/// <reference lib="dom" />

import type { Scene } from "../draw/scene";
import { getAriaRole, getLabelText, getTypeLabel } from "../draw/semantic";
import type { BpmnShape } from "../draw/types";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import { describeElement } from "../draw/StaticRenderer";
import {
  buildGraphOrder,
  findContainerLabel,
  type GraphNode,
  type GraphOrder,
} from "./order";

/**
 * Accessibility of the diagram surface (plan §4.2).
 *
 * Audit finding S14-10 recorded: in today's BPMN module there is **no**
 * `aria-*`, `role`, `tabIndex` or keyboard handler in any of the six files.
 * This class is the answer to that — and it deliberately sits *in* the
 * engine, not as a React retrofit next to it, so that the accessible name is
 * derived centrally from the model and cannot be forgotten at twenty call
 * sites.
 *
 * Focus model: the canvas is **one** tab stop (`role="application"`,
 * `tabindex=0`); inside it a *roving tabindex* moves across the diagram
 * elements in topological order (`order.ts`).
 */

export interface A11yHost {
  /** The enclosing DOM element that carries the tab stop. */
  readonly container: HTMLElement;
  /** Graphics of an element (the outer `g.djs-element`). */
  getGraphics(elementId: string): SVGElement | null;
  /** Set the selection (selection ≠ focus). */
  select(elementId: string | null): void;
  /** Bring the element into the visible area. */
  reveal(elementId: string): void;
  zoom(step: "in" | "out" | "fit"): void;
  pan(dx: number, dy: number): void;
  /** Fired on `Enter` — the application opens its side panel. */
  activate(elementId: string): void;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-018] Drill down into the level behind an
   * element (`o`) and back (`Shift+O`).
   *
   * Optional, so that a caller that does not manage levels (shape tests, a
   * foreign `diagram-js` setup) builds unchanged. If the capability is
   * missing, the key announces that instead of staying silent — for a screen
   * reader user, a key without feedback cannot be told apart from a broken
   * one.
   */
  drillDown?(elementId: string): boolean;
  drillUp?(): boolean;
  canDrillDown?(elementId: string): boolean;
  /** Display name of the level that applies after the switch — for the announcement. */
  planeLabel?(): string;
}

export interface GraphA11yOptions {
  /** Accessible name of the surface. */
  readonly label?: string;
  /** Step size when moving via keyboard. */
  readonly panStep?: number;
  /** [OP-546] Text of names and announcements (default: English). */
  readonly text?: BpmnText;
}

const PAN_STEP = 60;

export class GraphA11y {
  private order: GraphOrder;
  private scene: Scene;
  private cursor = 0;
  /** Only after the first key press is the focus on an element. */
  private cursorPlaced = false;
  private liveRegion: HTMLElement | null = null;
  private readonly onKeyDown: (event: KeyboardEvent) => void;
  private destroyed = false;
  private readonly text: BpmnText;

  constructor(
    private readonly host: A11yHost,
    scene: Scene,
    private readonly options: GraphA11yOptions = {},
  ) {
    this.scene = scene;
    this.text = options.text ?? DEFAULT_BPMN_TEXT;
    this.order = buildGraphOrder(scene);
    this.onKeyDown = (event) => {
      this.handleKey(event);
    };
    this.attach();
  }

  /** After a re-import: rebuild the order and ARIA names. */
  update(scene: Scene): void {
    this.scene = scene;
    this.order = buildGraphOrder(scene);
    this.cursor = 0;
    this.cursorPlaced = false;
    this.annotate();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.host.container.removeEventListener("keydown", this.onKeyDown);
    this.liveRegion?.remove();
    this.liveRegion = null;
  }

  /** Number of navigable elements. */
  get size(): number {
    return this.order.nodes.length;
  }

  /** The currently focused element, if the focus has been set. */
  get focused(): GraphNode | undefined {
    return this.cursorPlaced ? this.order.nodes[this.cursor] : undefined;
  }

  private attach(): void {
    const container = this.host.container;
    container.setAttribute("role", "application");
    container.setAttribute(
      "aria-roledescription",
      this.text.t("viewer.a11y.roleDescription"),
    );
    container.setAttribute(
      "aria-label",
      this.options.label ?? this.text.t("viewer.a11y.label"),
    );
    if (!container.hasAttribute("tabindex")) {
      container.tabIndex = 0;
    }
    container.addEventListener("keydown", this.onKeyDown);

    const live = document.createElement("div");
    live.setAttribute("role", "status");
    live.setAttribute("aria-live", "polite");
    live.setAttribute("aria-atomic", "true");
    live.className = "arctos-bpmn-live";
    // Visible to screen readers, not visually — without relying on a stylesheet.
    live.style.position = "absolute";
    live.style.width = "1px";
    live.style.height = "1px";
    live.style.overflow = "hidden";
    live.style.clip = "rect(0 0 0 0)";
    live.style.whiteSpace = "nowrap";
    container.appendChild(live);
    this.liveRegion = live;

    this.annotate();
  }

  /** Sets `role` and the accessible name on the SVG nodes. */
  annotate(): void {
    for (const node of this.order.nodes) {
      const graphics = this.host.getGraphics(node.shape.id);
      if (!graphics) {
        continue;
      }
      graphics.setAttribute("role", getAriaRole(node.shape));
      graphics.setAttribute("aria-label", this.describe(node, { short: true }));
      // Deliberately *without* `aria-posinset`/`aria-setsize`: those are only
      // allowed on list, option, row and tab roles (ARIA 1.2), not on
      // `button`/`img` — axe rightly reports that as `aria-allowed-attr`. The
      // position is announced instead (live region) and is part of the text
      // alternative; `data-order` carries it along in machine-readable form.
      graphics.setAttribute("tabindex", "-1");
      graphics.setAttribute("data-order", String(node.index));
    }
    for (const connection of this.scene.connections) {
      const graphics = this.host.getGraphics(connection.id);
      if (!graphics) {
        continue;
      }
      graphics.setAttribute("role", "img");
      graphics.setAttribute(
        "aria-label",
        describeElement(connection, this.text),
      );
    }
  }

  /** Sentence for the live region or the `aria-label`. */
  describe(node: GraphNode, options: { short?: boolean } = {}): string {
    const shape = node.shape;
    const name = getLabelText(shape);
    const text = this.text;
    const typeLabel = getTypeLabel(shape.type, text);
    const parts: string[] = [
      name
        ? text.t("draw.describe.named", { type: typeLabel, name })
        : text.t("draw.describe.unnamed", { type: typeLabel, id: shape.id }),
    ];

    if (!options.short) {
      parts.push(
        text.t("viewer.a11y.step", {
          index: node.index,
          total: this.order.nodes.length,
        }),
      );
      const container = findContainerLabel(this.scene, shape);
      if (container) {
        parts.push(text.t("viewer.a11y.lane", { name: container }));
      }
    }

    if (node.outgoing.length > 1) {
      const branches = node.outgoing
        .map((connection) => {
          const label = getLabelText(connection);
          if (label) {
            return text.t("viewer.quoted", { text: label });
          }
          const target = connection.target;
          return target
            ? text.t("viewer.quoted", {
                text: getLabelText(target) || target.id,
              })
            : text.t("viewer.a11y.unnamedBranch");
        })
        .join(", ");
      parts.push(
        text.t("viewer.a11y.branches", { n: node.outgoing.length, branches }),
      );
    } else if (node.outgoing.length === 0 && !options.short) {
      parts.push(text.t("viewer.a11y.noOutgoing"));
    }

    return `${parts.join(". ")}.`;
  }

  announce(message: string): void {
    if (this.liveRegion) {
      this.liveRegion.textContent = message;
    }
  }

  /** Focuses the element at position `index` (0-based). */
  focusIndex(index: number): void {
    if (this.order.nodes.length === 0) {
      return;
    }
    const bounded = Math.max(0, Math.min(index, this.order.nodes.length - 1));
    const node = this.order.nodes[bounded];
    if (!node) {
      return;
    }
    this.cursor = bounded;
    this.cursorPlaced = true;

    for (const other of this.order.nodes) {
      const graphics = this.host.getGraphics(other.shape.id);
      graphics?.setAttribute("tabindex", other === node ? "0" : "-1");
    }

    const graphics = this.host.getGraphics(node.shape.id);
    if (
      graphics &&
      typeof (graphics as unknown as HTMLElement).focus === "function"
    ) {
      (graphics as unknown as HTMLElement).focus();
    }
    this.host.reveal(node.shape.id);
    this.announce(this.describe(node));
  }

  focusElement(elementId: string): void {
    const node = this.order.byId.get(elementId);
    if (node) {
      this.focusIndex(node.index - 1);
    }
  }

  private handleKey(event: KeyboardEvent): void {
    const step = this.options.panStep ?? PAN_STEP;
    const panning = event.ctrlKey || event.altKey || event.metaKey;

    switch (event.key) {
      case "ArrowRight":
        if (panning) {
          this.host.pan(-step, 0);
        } else {
          this.focusIndex(this.cursorPlaced ? this.cursor + 1 : 0);
        }
        break;
      case "ArrowLeft":
        if (panning) {
          this.host.pan(step, 0);
        } else {
          this.focusIndex(this.cursorPlaced ? this.cursor - 1 : 0);
        }
        break;
      case "ArrowDown":
        if (panning) {
          this.host.pan(0, -step);
        } else {
          this.followBranch(1);
        }
        break;
      case "ArrowUp":
        if (panning) {
          this.host.pan(0, step);
        } else {
          this.followBranch(-1);
        }
        break;
      case "Home":
      case "0":
        this.host.zoom("fit");
        this.announce(this.text.t("viewer.a11y.fitted"));
        break;
      case "+":
      case "=":
        this.host.zoom("in");
        break;
      case "-":
        this.host.zoom("out");
        break;
      case " ": {
        const node = this.focused;
        if (node) {
          this.host.select(node.shape.id);
          this.announce(
            this.text.t("viewer.a11y.selected", {
              element: this.describe(node, { short: true }),
            }),
          );
        }
        break;
      }
      case "Enter": {
        const node = this.focused;
        if (node) {
          this.host.activate(node.shape.id);
        }
        break;
      }
      case "o":
        this.drillDown();
        break;
      case "O":
        this.drillUp();
        break;
      case "Escape":
        this.host.container.focus();
        this.announce(this.text.t("viewer.a11y.left"));
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  /**
   * [ARCTOS-FULL-2026-08-31 · OP-018] `o` — open the level behind the focused
   * element.
   *
   * Every outcome gets a sentence. A collapsed subprocess **without** its own
   * `BPMNPlane` is the most common case in the existing corpus (in the corpus
   * three out of four nested subprocesses have none); leaving it silent would
   * leave the user uncertain whether the key does not work or the diagram has
   * nothing to offer.
   */
  private drillDown(): void {
    const node = this.focused;
    if (!node) {
      this.announce(this.text.t("viewer.a11y.noFocus"));
      return;
    }
    if (!this.host.drillDown) {
      this.announce(this.text.t("viewer.a11y.noPlanes"));
      return;
    }
    if (this.host.canDrillDown?.(node.shape.id) === false) {
      this.announce(this.noOwnPlane(node));
      return;
    }
    // The success case does **not** announce here: the level switch sets this
    // layer up anew (`BpmnCanvas.installA11y`), and the live region of this
    // instance is removed from the document afterwards. A sentence nobody
    // reads any more is worse than none — the announcement therefore lives in
    // `BpmnCanvas.showPlane`, where the new instance is known.
    if (this.host.drillDown(node.shape.id)) return;
    this.announce(this.noOwnPlane(node));
  }

  private noOwnPlane(node: GraphNode): string {
    return this.text.t("viewer.a11y.noOwnPlane", {
      element: this.describe(node, { short: true }),
    });
  }

  /** `Shift+O` — one level back. */
  private drillUp(): void {
    if (!this.host.drillUp) {
      this.announce(this.text.t("viewer.a11y.noPlanes"));
      return;
    }
    if (this.host.drillUp()) return;
    this.announce(this.text.t("viewer.a11y.topPlane"));
  }

  /**
   * `↓`/`↑` at a branch: switch between the outgoing branches.
   * Without a branch the key falls back to "next/previous element".
   */
  private followBranch(direction: 1 | -1): void {
    if (!this.cursorPlaced) {
      this.focusIndex(0);
      return;
    }
    const node = this.focused;
    if (!node || node.outgoing.length < 2) {
      this.focusIndex(this.cursor + direction);
      return;
    }
    const targets: BpmnShape[] = node.outgoing
      .map((connection) => connection.target)
      .filter((target): target is BpmnShape => target !== undefined)
      .sort((a, b) => a.y - b.y || a.x - b.x);

    const currentTargetIndex = targets.findIndex(
      (target) => this.order.byId.get(target.id)?.index === this.cursor + 2,
    );
    const nextIndex =
      currentTargetIndex === -1
        ? direction === 1
          ? 0
          : targets.length - 1
        : (currentTargetIndex + direction + targets.length) % targets.length;

    const target = targets[nextIndex];
    if (target) {
      this.focusElement(target.id);
    }
  }
}
