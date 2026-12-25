import BendpointsModule from "diagram-js/lib/features/bendpoints/index.js";
import ChangeSupportModule from "diagram-js/lib/features/change-support/index.js";
import InteractionEventsModule from "diagram-js/lib/features/interaction-events/index.js";
import KeyboardModule from "diagram-js/lib/features/keyboard/index.js";
import LabelSupportModule from "diagram-js/lib/features/label-support/index.js";
import MoveModule from "diagram-js/lib/features/move/index.js";
import OutlineModule from "diagram-js/lib/features/outline/index.js";
import OverlaysModule from "diagram-js/lib/features/overlays/index.js";
import ResizeModule from "diagram-js/lib/features/resize/index.js";
import RulesModule from "diagram-js/lib/features/rules/index.js";
import SelectionModule from "diagram-js/lib/features/selection/index.js";
import SnappingModule from "diagram-js/lib/features/snapping/index.js";
import MoveCanvasModule from "diagram-js/lib/navigation/movecanvas/index.js";
import ZoomScrollModule from "diagram-js/lib/navigation/zoomscroll/index.js";

import DrawModule from "../draw/index";
import { bpmnTextModule } from "../i18n/text";

/**
 * A mode instead of a second implementation (plan §2.4).
 *
 * `read` is not "a different viewer" but the same component without the
 * editing modules. Renderer, font metrics, markers, key bindings and text
 * alternative are the same module with the same configuration in all modes
 * — exactly the point at which the current state (Modeler vs.
 * NavigatedViewer) diverges.
 */
export type BpmnCanvasMode = "read" | "review" | "edit";

export type DiagramModule = Record<string, unknown>;

/** Active in all modes. */
const BASE_MODULES: DiagramModule[] = [
  // [OP-546] English by default; BpmnCanvas registers the host translation
  // after this list, and a later registration of a name wins.
  bpmnTextModule as unknown as DiagramModule,
  DrawModule as unknown as DiagramModule,
  ChangeSupportModule as DiagramModule,
  InteractionEventsModule as DiagramModule,
  OutlineModule as DiagramModule,
  OverlaysModule as DiagramModule,
  SelectionModule as DiagramModule,
  ZoomScrollModule as DiagramModule,
  MoveCanvasModule as DiagramModule,
  KeyboardModule as DiagramModule,
];

/**
 * Generic editing modules from `diagram-js`.
 *
 * The **BPMN-specific** counterpart — `bpmnRules`, `bpmnFactory`,
 * `bpmnUpdater`, `bpmnLayouter`, palette, context menu, direct editing — lives
 * in `src/modeling` and `src/editor` and is added via
 * `editorModulesFor({ mode: "edit" })`. This list here deliberately stays
 * free of it: otherwise two files would know about the mode.
 *
 * **Not included: `diagram-js/features/modeling`.** It registers `modeling`
 * and `layouter`, and `src/modeling` provides both in a BPMN-capable version.
 * Two providers of the same service name would be a question of ordering
 * instead of a decision; the modelling layer brings the generic module along
 * via its own `__depends__`, where it belongs.
 */
const EDITING_MODULES: DiagramModule[] = [
  RulesModule as DiagramModule,
  // `label-support` depends on `modeling` and therefore belongs in this group.
  LabelSupportModule as DiagramModule,
  MoveModule as DiagramModule,
  ResizeModule as DiagramModule,
  BendpointsModule as DiagramModule,
  SnappingModule as DiagramModule,
];

export function modulesFor(mode: BpmnCanvasMode): DiagramModule[] {
  if (mode === "edit") {
    return [...BASE_MODULES, ...EDITING_MODULES];
  }
  return [...BASE_MODULES];
}

/** Are model changes intended in this mode? */
export function isEditable(mode: BpmnCanvasMode): boolean {
  return mode === "edit";
}
