/// <reference lib="dom" />

/**
 * The keyboard help (`?`) from plan §4.2.
 *
 * **Why it belongs to the interaction and not to the documentation.** This
 * layer claims to be fully operable without a mouse. A binding that you can
 * only learn by reading the source code makes that promise worthless: anyone
 * who does not know `c` for "connect" cannot connect. That is exactly why the
 * plan lists the help next to the search and not in a manual.
 *
 * **The one design decision.** The table lives in `KEY_BINDINGS` and is the
 * **only** source: `EditorKeyboard` reads no second list, and a test holds
 * every row against the key handling. A help that diverges from the actual
 * behaviour is worse than none — it sends the user to a key that does
 * nothing, and they conclude that the function is missing.
 *
 * Built like the type-change menu (`ReplaceMenu`): its own DOM instead of the
 * Preact layer of `diagram-js`, `role="dialog"` with `aria-modal`, `Escape`
 * closes and returns focus **to the canvas**.
 */

import {
  DEFAULT_BPMN_TEXT,
  textFrom,
  type BpmnText,
  type BpmnTextKey,
} from "../i18n/text";
import { focusDiagram } from "./dom";
import type { EditorAnnouncer } from "./announce";
import type { CanvasLike, EventBusLike } from "./types";

export const HELP_CLASS = "arctos-bpmn-keyboard-help";

export interface KeyBinding {
  /** The key, as a human would name it. */
  readonly keys: string;
  readonly what: string;
  readonly group: string;
}

type HelpGroup = "edit" | "modes" | "tools" | "navigate";

const GROUP_KEYS: Readonly<Record<HelpGroup, BpmnTextKey>> = {
  edit: "editor.help.group.edit",
  modes: "editor.help.group.modes",
  tools: "editor.help.group.tools",
  navigate: "editor.help.group.navigate",
};

/**
 * One row of the table: the key either as a literal (a single character or
 * a key name that reads the same in every language) or as a catalogue key
 * (anything with a modifier name in it), and the effect as a catalogue key.
 */
interface BindingRow {
  readonly group: HelpGroup;
  readonly keys: string | { readonly key: BpmnTextKey };
  readonly what: BpmnTextKey;
}

/**
 * The bindings — one row per key, grouped as the help shows them.
 *
 * The order is intentional: first what you need all the time, then the
 * modes, then the view matters. Anyone opening the help for the first time
 * should find at the top what they were just looking for.
 */
const BINDING_ROWS: readonly BindingRow[] = [
  { group: "edit", keys: "F2", what: "editor.help.row.label" },
  {
    group: "edit",
    keys: { key: "editor.help.keys.delete" },
    what: "editor.help.row.delete",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.moveGrid" },
    what: "editor.help.row.moveGrid",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.moveFine" },
    what: "editor.help.row.moveFine",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.resize" },
    what: "editor.help.row.resize",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.undo" },
    what: "editor.help.row.undo",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.redo" },
    what: "editor.help.row.redo",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.clipboard" },
    what: "editor.help.row.clipboard",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.selectAll" },
    what: "editor.help.row.selectAll",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.addToSelection" },
    what: "editor.help.row.addToSelection",
  },
  // [ARCTOS-FULL-2026-08-31 · OP-032]
  {
    group: "edit",
    keys: { key: "editor.help.keys.selectContainer" },
    what: "editor.help.row.selectContainer",
  },
  {
    group: "edit",
    keys: { key: "editor.help.keys.selectRange" },
    what: "editor.help.row.selectRange",
  },

  { group: "modes", keys: "c", what: "editor.help.row.connect" },
  { group: "modes", keys: "m", what: "editor.help.row.container" },
  { group: "modes", keys: "r", what: "editor.help.row.replace" },
  {
    group: "modes",
    keys: { key: "editor.help.keys.reconnectEnd" },
    what: "editor.help.row.reconnectEnd",
  },
  { group: "modes", keys: "b", what: "editor.help.row.bendpoints" },
  { group: "modes", keys: "Escape", what: "editor.help.row.cancel" },

  // [ARCTOS-FULL-2026-08-31 · OP-031]
  { group: "tools", keys: "h", what: "editor.help.row.hand" },
  { group: "tools", keys: "l", what: "editor.help.row.lasso" },
  { group: "tools", keys: "s", what: "editor.help.row.space" },

  { group: "navigate", keys: "/", what: "editor.help.row.find" },
  // [ARCTOS-FULL-2026-08-31 · OP-018]
  { group: "navigate", keys: "o", what: "editor.help.row.levelDown" },
  {
    group: "navigate",
    keys: { key: "editor.help.keys.levelUp" },
    what: "editor.help.row.levelUp",
  },
  {
    group: "navigate",
    keys: { key: "editor.help.keys.region" },
    what: "editor.help.row.region",
  },
  {
    group: "navigate",
    keys: { key: "editor.help.keys.contextMenu" },
    what: "editor.help.row.contextMenu",
  },
  { group: "navigate", keys: "g", what: "editor.help.row.grid" },
  { group: "navigate", keys: "?", what: "editor.help.row.help" },
];

/** The bindings in the language of `text`. */
export function keyBindings(
  text: BpmnText = DEFAULT_BPMN_TEXT,
): readonly KeyBinding[] {
  return BINDING_ROWS.map((row) => ({
    group: text.t(GROUP_KEYS[row.group]),
    keys: typeof row.keys === "string" ? row.keys : text.t(row.keys.key),
    what: text.t(row.what),
  }));
}

/** The bindings in English — the table a test holds against the handler. */
export const KEY_BINDINGS: readonly KeyBinding[] = keyBindings();

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

interface OpenHelp {
  readonly node: HTMLElement;
  readonly onKeyDown: (event: KeyboardEvent) => void;
}

export class KeyboardHelp {
  static $inject = ["eventBus", "canvas", "editorAnnouncer", "injector"];

  private open_: OpenHelp | null = null;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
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

  /** The dialog in the DOM — for tests and for `axe`. */
  element(): HTMLElement | null {
    return this.open_?.node ?? null;
  }

  toggle(): void {
    if (this.open_) this.close();
    else this.open();
  }

  open(): void {
    if (this.open_) return;
    const container = this.canvas.getContainer();
    const node = container.ownerDocument.createElement("div");
    node.className = HELP_CLASS;
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-modal", "true");
    node.setAttribute("aria-label", this.text.t("editor.help.title"));
    node.tabIndex = -1;
    // [ARCTOS-FULL-2026-08-31 · S12-15] No `innerHTML` — the same requirement
    // as in the type-change menu. The texts here are constants of this file
    // and not foreign input, but an exception to the rule "no HTML injection
    // point in the tree" would be exactly the exception the next contribution
    // takes its cue from. `createElement`/`textContent` makes the defect
    // class impossible instead of guarding against it.
    const bindings = keyBindings(this.text);
    for (const section of buildHelp(node.ownerDocument, bindings, this.text)) {
      node.appendChild(section);
    }
    container.appendChild(node);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" || event.key === "?") {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      }
    };
    node.addEventListener("keydown", onKeyDown);
    node.focus();
    this.open_ = { node, onKeyDown };
    this.announcer.announce(
      this.text.t("editor.help.opened", { n: bindings.length }),
    );
  }

  close(returnFocus = true): void {
    const open = this.open_;
    if (!open) return;
    this.open_ = null;
    open.node.removeEventListener("keydown", open.onKeyDown);
    open.node.remove();
    if (returnFocus) {
      focusDiagram(this.canvas.getContainer());
      this.announcer.announce(this.text.t("editor.help.closed"));
    }
  }
}

export default KeyboardHelp;

/**
 * The DOM of the help — a heading plus one definition list per group.
 *
 * `dt` carries the key, `dd` the effect; that is the structure a screen
 * reader reads out as a pair. A table would have to drag along two column
 * headings that say nothing ("Key", "Effect").
 *
 * A free function with an explicit `Document`, so that a test can call it
 * without an editor instance — and so that it stays visible that **nodes**
 * are created here, not markup.
 */
export function buildHelp(
  doc: Document,
  bindings: readonly KeyBinding[],
  text: BpmnText = DEFAULT_BPMN_TEXT,
): HTMLElement[] {
  const groups = new Map<string, KeyBinding[]>();
  for (const binding of bindings) {
    const list = groups.get(binding.group) ?? [];
    list.push(binding);
    groups.set(binding.group, list);
  }

  const heading = doc.createElement("h2");
  heading.textContent = text.t("editor.help.title");
  const out: HTMLElement[] = [heading];

  for (const [group, list] of groups) {
    const section = doc.createElement("section");
    const title = doc.createElement("h3");
    title.textContent = group;
    section.appendChild(title);

    const dl = doc.createElement("dl");
    for (const binding of list) {
      const row = doc.createElement("div");
      row.className = `${HELP_CLASS}-row`;
      const dt = doc.createElement("dt");
      const kbd = doc.createElement("kbd");
      kbd.textContent = binding.keys;
      dt.appendChild(kbd);
      const dd = doc.createElement("dd");
      dd.textContent = binding.what;
      row.append(dt, dd);
      dl.appendChild(row);
    }
    section.appendChild(dl);
    out.push(section);
  }
  return out;
}
