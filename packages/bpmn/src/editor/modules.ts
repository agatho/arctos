/// <reference lib="dom" />

/**
 * The module list of the editor layer — and the second axis from plan §2.4.
 *
 * **The mode switch stays as it is.** `src/viewer/modules.ts` decides the
 * mode by simply not registering the editing modules. This file builds *on
 * top of that*, it does not replace it: {@link editorModulesFor} calls the
 * viewer's `modulesFor(mode)` and only adds on top what editing requires.
 * There is still one component and one truth about the mode.
 *
 * **The second axis, `chrome`,** is the addition the plan calls for and that
 * did not exist yet:
 *
 * | | `chrome="full"` | `chrome="minimal"` |
 * |---|---|---|
 * | `edit` | palette, context menu, everything active | same (editing without controls would be pointless) |
 * | `read`/`review` | palette **visible, disabled, with a reason** | no palette |
 *
 * The bottom-left case is the one the axis was built for: on
 * `processes/[id]`, `readOnly` follows from a **missing permission**. A
 * greyed-out palette saying "Editing requires the process modeller role" is
 * more honest there than a surface that pretends the function does not
 * exist. In the employee portal, by contrast, `read` follows from the
 * **context** — nobody there wants to see a permanently grey toolbar, and
 * `minimal` leaves it out.
 *
 * The disabled case registers **only** the palette and the announcer, no
 * `modeling`, no `contextPad`, no keyboard commands. A control that looks
 * like one and is not one must not be able to become one either.
 */

import AlignElementsModule from "diagram-js/lib/features/align-elements/index.js";
import AutoPlaceModule from "diagram-js/lib/features/auto-place/index.js";
import BendpointsModule from "diagram-js/lib/features/bendpoints/index.js";
import ConnectModule from "diagram-js/lib/features/connect/index.js";
import ContextPadModule from "diagram-js/lib/features/context-pad/index.js";
import CopyPasteModule from "diagram-js/lib/features/copy-paste/index.js";
import CreateModule from "diagram-js/lib/features/create/index.js";
import DistributeElementsModule from "diagram-js/lib/features/distribute-elements/index.js";
import GridSnappingModule from "diagram-js/lib/features/grid-snapping/index.js";
// [ARCTOS-FULL-2026-08-31 · OP-031] The three tool modules. They sat in
// `node_modules` and were registered nowhere — `grep -r "lasso-tool" src/`
// found zero hits before this work. `tool-manager` comes along via their
// `__depends__` and is the place where `diagram-js` keeps track of "exactly
// one tool is on".
import HandToolModule from "diagram-js/lib/features/hand-tool/index.js";
import LassoToolModule from "diagram-js/lib/features/lasso-tool/index.js";
import SpaceToolModule from "diagram-js/lib/features/space-tool/index.js";
import MoveModule from "diagram-js/lib/features/move/index.js";
import PaletteModule from "diagram-js/lib/features/palette/index.js";
import ResizeModule from "diagram-js/lib/features/resize/index.js";
import SnappingModule from "diagram-js/lib/features/snapping/index.js";

import modelingModule from "../modeling/index";
import { modulesFor, type BpmnCanvasMode } from "../viewer/modules";
import { AlignDistribute } from "./AlignDistribute";
import { ArctosContextPadProvider } from "./ContextPadProvider";
import { ArctosPaletteProvider } from "./PaletteProvider";
import { BendpointEditing } from "./BendpointEditing";
import { BpmnCopyPaste } from "./CopyPaste";
import { ConnectMode } from "./ConnectMode";
import { ContainerMode } from "./ContainerMode";
import { DiagramFind } from "./Find";
import { KeyboardHelp } from "./KeyboardHelp";
import { ContextPadChrome } from "./ContextPadChrome";
import { EditorTools } from "./Tools";
import { RangeSelection } from "./RangeSelection";
import { EditorAnnouncer } from "./announce";
import { EditorConfiguration } from "./config";
import { EditorKeyboard } from "./Keyboard";
import { ElementCreation } from "./ElementCreation";
import { LabelEditing } from "./LabelEditing";
import { PaletteChrome } from "./PaletteChrome";
import { ProbeFactory } from "./probe";
import { ReplaceMenu } from "./ReplaceMenu";
import { ResizeBehavior } from "./ResizeBehavior";
import type { EditorChrome } from "./types";

export type DiagramModule = Record<string, unknown>;

/**
 * The interaction layer, complete.
 *
 * `__depends__` names only what this layer cannot run without; everything
 * else (`move`, `resize`, `snapping`) is added via {@link editorModulesFor},
 * so that a caller can also hang the interaction layer into a setup of its
 * own.
 */
export const editorModule = {
  __depends__: [
    modelingModule,
    PaletteModule,
    ContextPadModule,
    CreateModule,
    ConnectModule,
    AutoPlaceModule,
    CopyPasteModule,
    AlignElementsModule,
    DistributeElementsModule,
    GridSnappingModule,
    BendpointsModule,
    HandToolModule,
    LassoToolModule,
    SpaceToolModule,
  ],
  __init__: [
    "paletteProvider",
    "paletteChrome",
    "contextPadProvider",
    "contextPadChrome",
    "labelEditing",
    "resizeBehavior",
    "bpmnCopyPaste",
    "editorKeyboard",
  ],
  editorConfig: ["type", EditorConfiguration],
  editorAnnouncer: ["type", EditorAnnouncer],
  probeFactory: ["type", ProbeFactory],
  elementCreation: ["type", ElementCreation],
  paletteProvider: ["type", ArctosPaletteProvider],
  paletteChrome: ["type", PaletteChrome],
  contextPadProvider: ["type", ArctosContextPadProvider],
  contextPadChrome: ["type", ContextPadChrome],
  replaceMenu: ["type", ReplaceMenu],
  labelEditing: ["type", LabelEditing],
  connectMode: ["type", ConnectMode],
  containerMode: ["type", ContainerMode],
  diagramFind: ["type", DiagramFind],
  keyboardHelp: ["type", KeyboardHelp],
  bendpointEditing: ["type", BendpointEditing],
  resizeBehavior: ["type", ResizeBehavior],
  bpmnCopyPaste: ["type", BpmnCopyPaste],
  // [ARCTOS-FULL-2026-08-31 · OP-031/OP-032]
  editorTools: ["type", EditorTools],
  rangeSelection: ["type", RangeSelection],
  alignDistribute: ["type", AlignDistribute],
  editorKeyboard: ["type", EditorKeyboard],
} as const;

/**
 * Only the user interface, without any editing capability.
 *
 * For `chrome="full"` in read mode: the palette is shown and is disabled.
 * Without `modeling`, {@link EditorConfiguration} detects this by itself —
 * the disabling is therefore not a second claim but a derivation from the
 * module list.
 */
export const editorChromeModule = {
  __depends__: [PaletteModule],
  __init__: ["paletteProvider", "paletteChrome"],
  editorConfig: ["type", EditorConfiguration],
  editorAnnouncer: ["type", EditorAnnouncer],
  paletteProvider: ["type", ArctosPaletteProvider],
  paletteChrome: ["type", PaletteChrome],
} as const;

export interface EditorModulesOptions {
  readonly mode: BpmnCanvasMode;
  readonly chrome?: EditorChrome;
}

/**
 * The complete module list for a mode.
 *
 * Builds on the viewer's `modulesFor` — the mode switch stays there.
 */
export function editorModulesFor(
  options: EditorModulesOptions,
): DiagramModule[] {
  const base = modulesFor(options.mode) as DiagramModule[];
  if (options.mode === "edit") {
    return [
      ...base,
      MoveModule as DiagramModule,
      ResizeModule as DiagramModule,
      SnappingModule as DiagramModule,
      editorModule as unknown as DiagramModule,
    ];
  }
  if ((options.chrome ?? "full") === "full") {
    return [...base, editorChromeModule as unknown as DiagramModule];
  }
  return base;
}

/** Which services this mode provides — for tests and error messages. */
export function editorServicesFor(
  options: EditorModulesOptions,
): readonly string[] {
  if (options.mode === "edit") {
    return Object.keys(editorModule).filter((key) => !key.startsWith("__"));
  }
  if ((options.chrome ?? "full") === "full") {
    return Object.keys(editorChromeModule).filter(
      (key) => !key.startsWith("__"),
    );
  }
  return [];
}

export default editorModule;
