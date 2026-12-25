/**
 * `editorConfig` — one place for the two axes from Plan §2.4.
 *
 * **Axis 1, the mode,** is not decided here but by the module list: `read`
 * simply does not register the editing modules (`src/viewer/modules.ts`,
 * `modulesFor`). This service *reads off* the result — `editable` is true when
 * `modeling` is in the container — instead of asserting it a second time. Two
 * truths about the same state are the shortest route to a palette offering
 * buttons that do nothing.
 *
 * **Axis 2, `chrome`,** is the addition the plan asks for: `full` shows
 * controls even when editing is not allowed — disabled and with a reason,
 * because a missing permission should be visible. `minimal` leaves them out,
 * because nobody in the employee portal wants to see a permanently greyed-out
 * toolbar.
 */

import { DEFAULT_BPMN_TEXT, textFrom } from "../i18n/text";
import { paletteCatalog } from "./catalog";
import type { EditorChrome, EditorConfig, PaletteItem } from "./types";

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

/** English; a host passes its own via `disabledReason` or `translate`. */
export const DEFAULT_DISABLED_REASON = DEFAULT_BPMN_TEXT.t(
  "editor.disabledReason",
);

/** Grid step when moving by keyboard (plan: "grid steps"). */
export const DEFAULT_GRID_STEP = 20;
/** Fine step while Alt is held. */
export const DEFAULT_FINE_STEP = 1;

export class EditorConfiguration {
  static $inject = ["injector", "config.editor"];

  readonly chrome: EditorChrome;
  readonly disabledReason: string;
  readonly gridStep: number;
  readonly fineStep: number;
  readonly paletteItems: readonly PaletteItem[];

  private readonly injector: InjectorLike;
  private readonly explicitEditable: boolean | undefined;

  constructor(injector: InjectorLike, config?: EditorConfig | null) {
    this.injector = injector;
    const options = config ?? {};
    const text = textFrom(injector);
    this.chrome = options.chrome ?? "full";
    this.disabledReason =
      options.disabledReason ?? text.t("editor.disabledReason");
    this.gridStep = options.gridStep ?? DEFAULT_GRID_STEP;
    this.fineStep = options.fineStep ?? DEFAULT_FINE_STEP;
    this.explicitEditable = options.editable;
    this.paletteItems = paletteCatalog(
      {
        items: options.paletteItems,
        exclude: options.hidePaletteItems,
      },
      text,
    );
  }

  /**
   * May this instance be edited?
   *
   * The answer lies in the module list, not in an option: without `modeling`
   * there is no command that could change anything.
   */
  get editable(): boolean {
    if (this.explicitEditable !== undefined) return this.explicitEditable;
    return this.injector.get("modeling", false) !== null;
  }

  /** Are controls shown at all? */
  get showsChrome(): boolean {
    return this.editable || this.chrome === "full";
  }
}

export default EditorConfiguration;
