/// <reference lib="dom" />

/**
 * The palette contents.
 *
 * `diagram-js` supplies the framework (`features/palette`) completely — plan
 * §2.2 states this explicitly. What is missing are the BPMN contents, and
 * they live in `catalog.ts`.
 *
 * This provider does two things differently from what the framework
 * prescribes:
 *
 * 1. **Every entry is a real `<button>`.** The default framework produces
 *    `<div class="entry" draggable="true">` with `title` — fine for the
 *    mouse, not for the keyboard: no focus, no role, no accessible name, no
 *    Enter. The framework provides `entry.html` for exactly this; it is used
 *    here.
 * 2. **Creating also works with a click**, not only by dragging. A drag
 *    cannot be reproduced without a pointing device; a click can. The click
 *    creates the element — appended to the selected element if that is
 *    allowed, otherwise at a free spot in the visible area.
 */

import { escapeHtml, focusDiagram } from "./dom";
import { DEFAULT_BPMN_TEXT, textFrom, type BpmnText } from "../i18n/text";
import { TOOL_IDS, toolLabels, type ToolLabel, type ToolId } from "./Tools";
import type { ElementCreation } from "./ElementCreation";
import type { EditorConfiguration } from "./config";
import type { EditorAnnouncer } from "./announce";
import type {
  BpmnShape,
  CanvasLike,
  PaletteItem,
  SelectionLike,
} from "./types";

interface PaletteLike {
  registerProvider(provider: unknown): void;
}

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-031] The slice of the tool service that the
 * palette needs. If the service is missing (foreign `diagram-js` set-up),
 * only the tool group is missing — the element stock stays complete.
 */
interface EditorToolsLike {
  isActive(tool: ToolId): boolean;
  toggle(tool: ToolId): boolean;
}

/** Icon classes of the three tools; the same names as in bpmn-js' stylesheet. */
const TOOL_ICONS: Readonly<Record<ToolId, string>> = {
  hand: "bpmn-icon-hand-tool",
  lasso: "bpmn-icon-lasso-tool",
  space: "bpmn-icon-space-tool",
};

type EntryAction = (event: Event, autoActivate: boolean) => unknown;

interface PaletteEntry {
  action: Record<string, EntryAction>;
  className?: string;
  group?: string;
  html?: string;
  title?: string;
}

export class ArctosPaletteProvider {
  static $inject = [
    "palette",
    "injector",
    "editorConfig",
    "editorAnnouncer",
    "selection",
    "canvas",
  ];

  private readonly text: BpmnText;

  constructor(
    palette: PaletteLike,
    private readonly injector: InjectorLike,
    private readonly config: EditorConfiguration,
    private readonly announcer: EditorAnnouncer,
    private readonly selection: SelectionLike,
    private readonly canvas: CanvasLike,
  ) {
    this.text = textFrom(injector);
    palette.registerProvider(this);
  }

  /** The entries of the element stock, in groups. */
  getPaletteEntries(): Record<string, PaletteEntry> {
    const entries: Record<string, PaletteEntry> = {};
    const editable = this.config.editable;

    // [ARCTOS-FULL-2026-08-31 · OP-031] The tools come **before** the element
    // stock, in a group of their own. That is the order every modelling tool
    // has, and for the keyboard it is the more important one: whoever enters
    // the region with `F6` lands on the tool and not on the eighteenth
    // element type.
    const tools = this.injector.get<EditorToolsLike>("editorTools", false);
    if (tools) {
      const labels = toolLabels(this.text);
      for (const tool of TOOL_IDS) {
        const label = labels[tool];
        entries[`tool.${tool}`] = {
          group: "tools",
          title: editable
            ? this.text.t("editor.palette.toolTitle", {
                title: label.title,
                key: label.key,
                description: label.description,
              })
            : this.text.t("editor.palette.disabledTitle", {
                title: label.title,
                reason: this.config.disabledReason,
              }),
          className: TOOL_ICONS[tool],
          html: toolMarkup(
            label,
            tools.isActive(tool),
            editable,
            this.config.disabledReason,
            this.text,
          ),
          action: {
            click: (event: Event) => {
              event.preventDefault();
              if (!editable) {
                this.announcer.reject(this.config.disabledReason);
                return;
              }
              tools.toggle(tool);
            },
          },
        };
      }
    }

    for (const item of this.config.paletteItems) {
      entries[item.id] = {
        group: item.group,
        title: titleOf(item, editable, this.config.disabledReason, this.text),
        className: item.className ?? "",
        html: markupFor(item, editable, this.config.disabledReason, this.text),
        action: editable
          ? {
              click: (event: Event) => {
                this.createByClick(item);
                event.preventDefault();
              },
              dragstart: (event: Event) => {
                this.creation()?.startDrag(event, item);
              },
            }
          : {
              click: (event: Event) => {
                this.announcer.reject(this.config.disabledReason);
                event.preventDefault();
              },
            },
      };
    }
    return entries;
  }

  /**
   * Create by click or by Enter/Space.
   *
   * If exactly one node is selected and the new type can be appended to it,
   * node **and** edge are created — that is the step a modeller otherwise
   * takes twice, and it is the reason a diagram can be built quickly without
   * a mouse at all. Otherwise it is placed freely.
   */
  createByClick(item: PaletteItem): BpmnShape | null {
    const creation = this.creation();
    if (!creation) {
      this.announcer.reject(this.config.disabledReason);
      return null;
    }
    const selected = this.selection.get();
    const source =
      selected.length === 1 && isAppendSource(selected[0])
        ? (selected[0] as BpmnShape)
        : undefined;

    let created: BpmnShape | null = null;
    if (
      source &&
      item.type !== "bpmn:Participant" &&
      item.type !== "bpmn:Group"
    ) {
      // No append possible (a rule applies)? Then place freely instead of
      // refusing the action altogether.
      created = creation.append(source, item).shape;
    }
    created ??= creation.createAt(item).shape;

    // The focus belongs back on the canvas: after creating, the next step
    // (label, connect, move) is always one *on the element*. If the focus
    // stayed in the palette, a keyboard user would have to switch regions
    // after every element.
    if (created) focusDiagram(this.canvas.getContainer());
    return created;
  }

  private creation(): ElementCreation | null {
    return this.injector.get<ElementCreation>("elementCreation", false);
  }
}

export default ArctosPaletteProvider;

function isAppendSource(element: unknown): boolean {
  const shape = element as BpmnShape | undefined;
  if (!shape || typeof shape.width !== "number") return false;
  if (shape.labelTarget !== undefined) return false;
  if (shape.isFrame === true) return false;
  return true;
}

function titleOf(
  item: PaletteItem,
  editable: boolean,
  reason: string,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const base = item.description
    ? text.t("editor.palette.itemTitle", {
        title: item.title,
        description: item.description,
      })
    : item.title;
  return editable
    ? base
    : text.t("editor.palette.disabledTitle", { title: base, reason });
}

/**
 * Markup of an entry.
 *
 * `aria-label` carries name **and** short description, because an icon
 * button without a label would otherwise only announce "Task", and the
 * difference between "Task" and "User task" audibly disappears. The icon
 * itself is `aria-hidden`, otherwise the screen reader reads out the class
 * name.
 *
 * Disabled entries get `aria-disabled` instead of `disabled`: a `disabled`
 * button drops out of the focus order and the announcement — and then a
 * keyboard user never learns that the function exists and why it is not
 * available right now. That is exactly what `chrome="full"` is meant to
 * prevent.
 */
/**
 * Markup of a tool button.
 *
 * `aria-pressed` instead of a class name: "which tool is on" is a statement
 * of state, and a screen reader only reads it if it is marked up as such. A
 * class `.active` can be seen; it cannot be heard.
 */
function toolMarkup(
  label: ToolLabel,
  pressed: boolean,
  editable: boolean,
  reason: string,
  text: BpmnText,
): string {
  const name = escapeHtml(
    text.t("editor.palette.toolLabel", {
      title: label.title,
      description: editable ? label.description : reason,
    }),
  );
  const disabled = editable ? "" : ' aria-disabled="true"';
  return (
    `<button type="button" class="entry djs-palette-entry"` +
    ` aria-label="${name}" aria-pressed="${pressed ? "true" : "false"}"${disabled}>` +
    `<span class="djs-palette-icon" aria-hidden="true"></span>` +
    `</button>`
  );
}

function markupFor(
  item: PaletteItem,
  editable: boolean,
  reason: string,
  text: BpmnText,
): string {
  const label = escapeHtml(titleOf(item, editable, reason, text));
  const disabled = editable ? "" : ' aria-disabled="true"';
  const draggable = editable ? ' draggable="true"' : "";
  return (
    `<button type="button" class="entry djs-palette-entry"${draggable}` +
    ` aria-label="${label}"${disabled}>` +
    `<span class="djs-palette-icon" aria-hidden="true"></span>` +
    `</button>`
  );
}
