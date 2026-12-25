/// <reference lib="dom" />

/**
 * The editor layer: everything that lies between the user's hand and the
 * modelling layer.
 *
 * It holds no model state and invents no BPMN rules. What is allowed is
 * answered by `rules` from `src/modeling`; what happens is carried out by
 * `modeling`; what gets drawn is decided by `src/draw`. This layer decides
 * only **how you say it** — with mouse and with keyboard, and both through
 * the same path, so that the two modes of operation do not drift apart.
 */

import MoveModule from "diagram-js/lib/features/move/index.js";
import ResizeModule from "diagram-js/lib/features/resize/index.js";
import SnappingModule from "diagram-js/lib/features/snapping/index.js";

import {
  ModelingSession,
  type ModelingSessionOptions,
} from "../modeling/session";
import { editorModule } from "./modules";
import type { EditorConfig } from "./types";

export {
  DEFAULT_PALETTE_ITEMS,
  PALETTE_GROUPS,
  defaultPaletteItems,
  eventDefinitionTypeOf,
  groupsOf,
  paletteCatalog,
  paletteGroups,
  replaceFamilyOf,
  replaceOptionsFor,
  type PaletteCatalogOptions,
} from "./catalog";
export {
  DEFAULT_DISABLED_REASON,
  DEFAULT_FINE_STEP,
  DEFAULT_GRID_STEP,
  EditorConfiguration,
} from "./config";
export { EditorAnnouncer } from "./announce";
export { RovingFocus, escapeHtml, isTextInput } from "./dom";
export {
  ElementCreation,
  describe,
  type CreationResult,
} from "./ElementCreation";
export { ArctosPaletteProvider } from "./PaletteProvider";
export { PaletteChrome } from "./PaletteChrome";
export { ArctosContextPadProvider } from "./ContextPadProvider";
export { ContextPadChrome } from "./ContextPadChrome";
export { ReplaceMenu } from "./ReplaceMenu";
export { LabelEditing } from "./LabelEditing";
export { ConnectMode, CANDIDATE_MARKER, midOf } from "./ConnectMode";
export { ContainerMode, CONTAINER_MARKER, placeInside } from "./ContainerMode";
export {
  DiagramFind,
  FIND_CLASS,
  countText,
  haystack,
  matchesFor,
  searchKey,
} from "./Find";
export {
  KeyboardHelp,
  HELP_CLASS,
  KEY_BINDINGS,
  buildHelp,
  keyBindings,
  type KeyBinding,
} from "./KeyboardHelp";
export { BendpointEditing } from "./BendpointEditing";
export {
  ResizeBehavior,
  minDimensionsFor,
  resizeBounds,
  type Dimensions,
  type ResizeDirection,
} from "./ResizeBehavior";
export { BpmnCopyPaste } from "./CopyPaste";
export {
  hasGrcMetadata,
  materialize,
  snapshotOf,
  type SemanticSnapshot,
} from "./copy/serialize";
export {
  AlignDistribute,
  isAlignable,
  type DistributeOrientation,
} from "./AlignDistribute";
export { EditorKeyboard, arrowDelta } from "./Keyboard";
// [ARCTOS-FULL-2026-08-31 · OP-031/OP-032]
export {
  EditorTools,
  TOOL_IDS,
  TOOL_LABELS,
  directionOf,
  toolLabels,
  type ToolId,
  type ToolLabel,
} from "./Tools";
export {
  RangeSelection,
  compareByPosition,
  containerLabel,
} from "./RangeSelection";
export { ProbeFactory } from "./probe";
export {
  editorChromeModule,
  editorModule,
  editorModulesFor,
  editorServicesFor,
  type DiagramModule,
  type EditorModulesOptions,
} from "./modules";
export type {
  EditorChrome,
  EditorConfig,
  PaletteGroup,
  PaletteItem,
  ReplaceOption,
} from "./types";

export default editorModule;

export interface EditorSessionOptions extends ModelingSessionOptions {
  readonly editor?: EditorConfig;
}

/**
 * An editable session with the complete interaction layer.
 *
 * Deliberately **not a second component**: `ModelingSession` is the existing
 * entry point of the modelling layer (and, by its own description, the place
 * where the React facade will later sit on top). Only the module list is
 * added here. Anyone who wants to hang the editor into a foreign `diagram-js`
 * setup uses {@link editorModule} or {@link editorModulesFor} instead.
 */
export async function createEditorSession(
  xml: string,
  options: EditorSessionOptions = {},
): Promise<ModelingSession> {
  const { editor, additionalModules, ...rest } = options;
  const session = new ModelingSession({
    ...rest,
    additionalModules: [
      MoveModule,
      ResizeModule,
      SnappingModule,
      editorModule,
      ...(additionalModules ?? []),
      // The service name is literally `config.editor`: `didi` resolves a name
      // containing a dot via the options object only if there is no provider
      // of that name. This way the configuration can be supplied later as a
      // module without widening the options of `ModelingSession`.
      ...(editor ? [{ "config.editor": ["value", editor] }] : []),
    ],
  });
  await session.importXml(xml);
  return session;
}
