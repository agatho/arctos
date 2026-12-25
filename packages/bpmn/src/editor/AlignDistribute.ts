/// <reference lib="dom" />

/**
 * Align, distribute, grid, snapping — wired up, not rebuilt.
 *
 * `diagram-js` ships `align-elements`, `distribute-elements`, `snapping` and
 * `grid-snapping` ready-made; the brief says explicitly "as far as `diagram-js`
 * provides it, only wire it up". What lives here is therefore little code with
 * two jobs:
 *
 * 1. **A control surface with announcements.** The `diagram-js` services have
 *    no result and no message; a keyboard user would otherwise never learn
 *    whether "align" did anything.
 * 2. **The grid as a toggle.** `gridSnapping.setActive` exists, but has no
 *    way to operate it.
 *
 * **What no longer lives here: the rules.** `elements.align`,
 * `elements.distribute` and `element.copy` were missing from `BpmnRules` — and
 * because `CommandStack.canExecute` hard-returns `false` for a command
 * **without a handler**, the effect was not "everything allowed" but
 * **"nothing allowed"**: align, distribute and the entire clipboard silently
 * did nothing. The finding (`STUFE2-B1-EDITOR.md` §6, item 1) is fixed; the
 * three rules now live in `src/modeling/BpmnRules.ts`, where they belong in
 * domain terms. {@link isAlignable} is taken over from there instead of being
 * formulated a second time here — the same function, one name.
 */

import { canAlign } from "../modeling/BpmnRules";
import { textFrom, type BpmnText, type BpmnTextKey } from "../i18n/text";
import type { EditorAnnouncer } from "./announce";
import type {
  Alignment,
  AlignElementsLike,
  BpmnElement,
  DistributeElementsLike,
  GridSnappingLike,
  SelectionLike,
} from "./types";

/**
 * What can be aligned and distributed — the modelling layer's answer, merely
 * passed on here under the name by which the interaction layer knows it.
 */
export const isAlignable: (element: BpmnElement) => boolean = canAlign;

const ALIGNED_TEXT: Readonly<Record<Alignment, BpmnTextKey>> = {
  left: "editor.align.aligned.left",
  center: "editor.align.aligned.center",
  right: "editor.align.aligned.right",
  top: "editor.align.aligned.top",
  middle: "editor.align.aligned.middle",
  bottom: "editor.align.aligned.bottom",
};

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

export type DistributeOrientation = "horizontal" | "vertical";

export class AlignDistribute {
  static $inject = [
    "alignElements",
    "distributeElements",
    "selection",
    "gridSnapping",
    "editorAnnouncer",
    "injector",
  ];

  private readonly text: BpmnText;

  constructor(
    private readonly alignElements: AlignElementsLike,
    private readonly distributeElements: DistributeElementsLike,
    private readonly selection: SelectionLike,
    private readonly gridSnapping: GridSnappingLike,
    private readonly announcer: EditorAnnouncer,
    injector?: InjectorLike | null,
  ) {
    this.text = textFrom(injector);
  }

  /** Align the selection to an edge. */
  align(alignment: Alignment, elements?: readonly BpmnElement[]): boolean {
    const chosen = (elements ? [...elements] : this.selection.get()).filter(
      isAlignable,
    );
    if (chosen.length < 2) {
      this.announcer.reject(this.text.t("editor.align.needTwo"));
      return false;
    }
    this.alignElements.trigger(chosen, alignment);
    this.announcer.announce(
      this.text.t(ALIGNED_TEXT[alignment], { n: chosen.length }),
    );
    return true;
  }

  /** Distribute the selection evenly. */
  distribute(
    orientation: DistributeOrientation,
    elements?: readonly BpmnElement[],
  ): boolean {
    const chosen = (elements ? [...elements] : this.selection.get()).filter(
      isAlignable,
    );
    if (chosen.length < 3) {
      this.announcer.reject(this.text.t("editor.align.needThree"));
      return false;
    }
    this.distributeElements.trigger(chosen, orientation);
    this.announcer.announce(
      this.text.t(
        orientation === "horizontal"
          ? "editor.align.distributed.horizontal"
          : "editor.align.distributed.vertical",
        { n: chosen.length },
      ),
    );
    return true;
  }

  /** Switch snapping to the grid on or off. */
  toggleGrid(): boolean {
    const next = !this.gridSnapping.isActive();
    this.gridSnapping.setActive(next);
    this.announcer.announce(
      next
        ? this.text.t("editor.align.gridOn")
        : this.text.t("editor.align.gridOff"),
    );
    return next;
  }

  gridActive(): boolean {
    return this.gridSnapping.isActive();
  }
}

export default AlignDistribute;
