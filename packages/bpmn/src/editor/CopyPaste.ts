/// <reference lib="dom" />

/**
 * Copy, cut, paste, duplicate — made fit for BPMN.
 *
 * `diagram-js` ships `features/copy-paste`: tree building, ordering by
 * priority (nodes first, then attachers, then edges, then labels), clipboard,
 * direct pasting at a point. All of that is used.
 *
 * What it can **not** do is anything semantic — it copies the graphical tree.
 * This class hooks into the two events provided for this purpose:
 *
 *   `copyPaste.copyElement`  → transcript of the `businessObject` into the descriptor
 *   `copyPaste.pasteElement` → new `businessObject` from the transcript
 *
 * This way `arctos:grcMetadata` travels along (brief item 6), the ID is
 * reassigned, and the references (`sourceRef`, `attachedToRef`, `flowNodeRef`)
 * are **not** copied — the `BpmnUpdater` re-establishes them when attaching.
 * Why it works this way and not otherwise is explained in `copy/serialize.ts`.
 *
 * The paste target is determined by the rules, not guessed: the check uses
 * dummies made from real moddle objects (they carry `$instanceOf`, without
 * which `canDrop` cannot see the type hierarchy) and does so **without**
 * using up IDs.
 */

import type { EditorAnnouncer } from "./announce";
import { describe } from "./ElementCreation";
import { textFrom, type BpmnText } from "../i18n/text";
import { hasGrcMetadata, materialize, snapshotOf } from "./copy/serialize";
import type { ProbeFactory } from "./probe";
import type { SemanticSnapshot } from "./copy/serialize";
import type {
  BpmnElement,
  BpmnFactoryLike,
  BpmnParent,
  BpmnShape,
  CanvasLike,
  ClipboardLike,
  CopyPasteLike,
  EventBusLike,
  ModdleElement,
  Point,
  RulesLike,
  SelectionLike,
} from "./types";

interface Descriptor {
  id?: string;
  type?: string;
  labelTarget?: unknown;
  waypoints?: unknown;
  businessObject?: ModdleElement;
  semantic?: SemanticSnapshot;
  [key: string]: unknown;
}

export class BpmnCopyPaste {
  static $inject = [
    "eventBus",
    "canvas",
    "copyPaste",
    "clipboard",
    "bpmnFactory",
    "probeFactory",
    "rules",
    "selection",
    "editorAnnouncer",
    "injector",
  ];

  private lastCopyCount = 0;
  private lastCopyHadGrc = false;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly copyPaste: CopyPasteLike,
    private readonly clipboard: ClipboardLike,
    private readonly bpmnFactory: BpmnFactoryLike,
    private readonly probes: ProbeFactory,
    private readonly rules: RulesLike,
    private readonly selection: SelectionLike,
    private readonly announcer: EditorAnnouncer,
    injector?: { get<T>(name: string, strict?: boolean): T | null },
  ) {
    this.text = textFrom(injector);
    eventBus.on(
      "copyPaste.copyElement",
      (event: { descriptor?: Descriptor; element?: BpmnElement }) => {
        const { descriptor, element } = event;
        if (!descriptor || !element) return;
        // Labels carry the `businessObject` of their target; a transcript of
        // their own would be a second copy of the same object.
        if ((element as BpmnShape).labelTarget !== undefined) return;
        const bo = element.businessObject;
        if (!bo || typeof bo.$type !== "string") return;
        descriptor.type = element.type ?? bo.$type;
        descriptor.semantic = snapshotOf(bo);
      },
    );

    eventBus.on(
      "copyPaste.pasteElement",
      (event: { descriptor?: Descriptor }) => {
        const descriptor = event.descriptor;
        const snapshot = descriptor?.semantic;
        if (!descriptor || !snapshot) return;
        descriptor.businessObject = materialize(this.bpmnFactory, snapshot);
        delete descriptor.semantic;
      },
    );
  }

  // -------------------------------------------------------------------------

  /** Selection to the clipboard. */
  copy(elements?: readonly BpmnElement[]): boolean {
    const chosen = this.resolve(elements);
    if (chosen.length === 0) {
      this.announcer.reject(this.text.t("editor.copyPaste.nothingSelected"));
      return false;
    }
    this.copyPaste.copy([...chosen]);
    this.lastCopyCount = chosen.length;
    this.lastCopyHadGrc = chosen.some((element) => {
      const bo = element.businessObject;
      return bo ? hasGrcMetadata(snapshotOf(bo)) : false;
    });
    this.announcer.announce(
      this.text.t(
        this.lastCopyHadGrc
          ? "editor.copyPaste.copiedWithGrc"
          : "editor.copyPaste.copied",
        { count: this.countLabel(chosen.length) },
      ),
    );
    return true;
  }

  /** Cut the selection. */
  cut(elements?: readonly BpmnElement[]): boolean {
    const chosen = this.resolve(elements);
    if (chosen.length === 0) {
      this.announcer.reject(this.text.t("editor.copyPaste.nothingSelected"));
      return false;
    }
    this.copyPaste.cut([...chosen]);
    this.lastCopyCount = chosen.length;
    this.announcer.announce(
      this.text.t("editor.copyPaste.cut", {
        count: this.countLabel(chosen.length),
      }),
    );
    return true;
  }

  /**
   * Paste at a place where it is permitted.
   *
   * Without a point, the paste is offset from the copy (beside it, to the
   * bottom right), so that the pasted content lies visibly next to the
   * original and does not disappear beneath it — for a keyboard user the
   * difference between "pasted" and "vanished".
   */
  paste(point?: Point, target?: BpmnParent): BpmnElement[] {
    if (this.clipboard.isEmpty()) {
      this.announcer.reject(this.text.t("editor.copyPaste.clipboardEmpty"));
      return [];
    }
    const tree = this.clipboard.get();
    const types = topLevelTypes(tree);
    const where = point ?? this.defaultPastePoint();
    const container = target ?? this.pasteTarget(types, where);
    if (!container) {
      this.announcer.reject(this.text.t("editor.copyPaste.noPasteTarget"));
      return [];
    }
    const pasted = this.copyPaste.paste({ element: container, point: where });
    const created = pasted ?? [];
    if (created.length > 0) {
      this.selection.select(created);
    }
    this.announcer.announce(
      created.length === 0
        ? this.text.t("editor.copyPaste.nothingPasted")
        : this.text.t(
            this.lastCopyHadGrc
              ? "editor.copyPaste.pastedWithGrc"
              : "editor.copyPaste.pasted",
            { count: this.countLabel(created.length) },
          ),
    );
    return created;
  }

  /** Copy and paste immediately — without changing the clipboard. */
  duplicate(elements?: readonly BpmnElement[]): BpmnElement[] {
    const chosen = this.resolve(elements);
    if (chosen.length === 0) {
      this.announcer.reject(this.text.t("editor.copyPaste.nothingSelected"));
      return [];
    }
    const first = chosen[0];
    const container = first?.parent ?? this.canvas.getRootElement();
    const anchor = boundingMid(chosen);
    const created =
      this.copyPaste.duplicate([...chosen], {
        element: container,
        point: { x: anchor.x + 60, y: anchor.y + 60 },
      }) ?? [];
    if (created.length > 0) this.selection.select(created);
    this.announcer.announce(
      created.length === 0
        ? this.text.t("editor.copyPaste.nothingDuplicated")
        : this.text.t("editor.copyPaste.duplicated", {
            count: this.countLabel(created.length),
          }),
    );
    return created;
  }

  /** Number of most recently copied elements — for tests and announcements. */
  copiedCount(): number {
    return this.lastCopyCount;
  }

  // -------------------------------------------------------------------------

  private countLabel(count: number): string {
    return this.text.count("editor.copyPaste.elements", count);
  }

  private resolve(elements?: readonly BpmnElement[]): BpmnElement[] {
    const chosen = elements ? [...elements] : this.selection.get();
    return chosen.filter(
      (element) =>
        element.parent !== undefined &&
        (element as BpmnShape).labelTarget === undefined,
    );
  }

  private defaultPastePoint(): Point {
    const viewbox = this.canvas.viewbox();
    return {
      x: Math.round(viewbox.x + viewbox.width / 2),
      y: Math.round(viewbox.y + viewbox.height / 2),
    };
  }

  /**
   * The container that may receive the clipboard.
   *
   * The question is asked with dummies — real moddle objects without an ID,
   * so that the type hierarchy is right and the ID counter does not advance
   * for a check (it counts across the whole document, `src/modeling/ids.ts`,
   * and a burnt ID makes two identical interaction sequences distinguishable).
   */
  private pasteTarget(
    types: readonly string[],
    point: Point,
  ): BpmnParent | null {
    const probes = types.map((type) => this.probes.shape(type));
    const selected = this.selection.get()[0];
    const candidates: BpmnParent[] = [];
    const selectedParent = selected?.parent;
    if (selectedParent) candidates.push(selectedParent);
    const root = this.canvas.getRootElement();
    if (!candidates.includes(root)) candidates.push(root);

    for (const candidate of candidates) {
      if (
        this.rules.allowed("elements.create", {
          elements: probes,
          target: candidate,
          position: point,
        }) === true
      ) {
        return candidate;
      }
    }
    return null;
  }
}

export default BpmnCopyPaste;

/** The types of the clipboard's top tree level. */
function topLevelTypes(tree: unknown): string[] {
  if (typeof tree !== "object" || tree === null) return [];
  const branch = (tree as Record<string, unknown>)["0"];
  if (!Array.isArray(branch)) return [];
  return branch
    .map((entry) => (entry as { type?: unknown }).type)
    .filter((type): type is string => typeof type === "string");
}

function boundingMid(elements: readonly BpmnElement[]): Point {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const element of elements) {
    const shape = element as BpmnShape;
    if (typeof shape.width !== "number") continue;
    minX = Math.min(minX, shape.x);
    minY = Math.min(minY, shape.y);
    maxX = Math.max(maxX, shape.x + shape.width);
    maxY = Math.max(maxY, shape.y + shape.height);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0 };
  return {
    x: Math.round((minX + maxX) / 2),
    y: Math.round((minY + maxY) / 2),
  };
}

/** For tests only: reads the transcript of an element. */
export function semanticSnapshot(
  element: BpmnElement,
): SemanticSnapshot | null {
  const bo = element.businessObject;
  return bo ? snapshotOf(bo) : null;
}

/** Needed by the tests to describe the dummy check. */
export function describeElement(element: BpmnElement): string {
  return describe(element);
}
