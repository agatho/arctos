/**
 * The prop surface of the diagram canvas — engine-independent.
 *
 * This file is the contract between the calling pages and *both*
 * implementations (`bpmn-js` and `@grc/bpmn`). It deliberately contains only
 * types: no engine import, so that loading this file pulls in neither the
 * legacy nor the ARCTOS path.
 *
 * Origin: lifted verbatim from `bpmn-editor.tsx` and `bpmn-viewer.tsx`, so that
 * the switch-over is not visible at any call site. `bpmn-editor.tsx` still
 * exports them, because `hooks/use-bpmn-editor.ts`, `hooks/use-processes.ts`
 * and `processes/[id]/page.tsx` import from there.
 */

export interface RiskOverlayData {
  bpmnElementId: string;
  riskCount: number;
  highestScore: number;
}

// BPM Overhaul Phase 2 A3–A5: additional overlay channels.
export interface ControlCoverageOverlayData {
  bpmnElementId: string;
  controlCount: number;
  effectiveCount: number;
}

export interface LodOverlayData {
  bpmnElementId: string;
  lineOfDefense: "first" | "second" | "third" | "oversight" | null;
}

export interface FindingsOverlayData {
  bpmnElementId: string;
  openCount: number;
  criticalCount: number;
}

// Call-Activity Drill-Down: elements with a linked child process get a
// clickable badge; double-click (view mode) navigates to the child.
export interface CallActivityOverlayData {
  bpmnElementId: string;
  calledProcessId: string;
  calledProcessName?: string | null;
}

/**
 * Imperative surface. `getModeler()` keeps its name although the ARCTOS path
 * does not return a `Modeler`: the name is used in `hooks/use-bpmn-editor.ts`
 * (another file), and renaming it would be a change at the call site —
 * exactly what the adapter is meant to avoid. There it returns the
 * `BpmnCanvas` instance; both are opaque objects to the callers.
 */
export interface BpmnEditorRef {
  saveXml: () => Promise<string>;
  saveSvg: () => Promise<string>;
  getModeler: () => unknown | null;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

/** Which engine an embedding uses — overrides the global switch. */
export type BpmnEngineProp = "legacy" | "arctos";

/**
 * The fully computed GRC data set and the view onto it.
 *
 * Only the ARCTOS path evaluates both (`decorateGrc`); the legacy path
 * ignores them. They live here and not only on the adapter, so that a call
 * site can pass them through without knowing which engine is running — the
 * same promise as for everything else in this file. The types come from the
 * contract of the GRC layer; they are only named here, so that this file
 * still pulls in no engine.
 */
export interface GrcDecorationProps {
  grcOverlayData?: import("@grc/bpmn/grc").GrcOverlayData;
  grcView?: import("@grc/bpmn/grc").GrcViewId;
}

export interface BpmnEditorProps extends GrcDecorationProps {
  initialXml: string;
  readOnly?: boolean;
  onSave?: (xml: string) => Promise<void>;
  onElementClick?: (
    elementId: string,
    elementType: string,
    elementName: string | null,
  ) => void;
  onChanged?: () => void;
  riskOverlayData?: RiskOverlayData[];
  controlCoverageOverlayData?: ControlCoverageOverlayData[];
  lodOverlayData?: LodOverlayData[];
  findingsOverlayData?: FindingsOverlayData[];
  callActivityOverlayData?: CallActivityOverlayData[];
  /** Called when the user drills down into a linked child process. */
  onNavigateToProcess?: (processId: string) => void;
  className?: string;
  /**
   * For the transition period only: forces an engine for this one
   * embedding. When omitted, `resolveBpmnEngine()` decides.
   */
  engine?: BpmnEngineProp;
}

export interface BpmnViewerProps extends GrcDecorationProps {
  xml: string;
  onElementClick?: (
    elementId: string,
    elementType: string,
    elementName: string | null,
  ) => void;
  riskOverlayData?: RiskOverlayData[];
  // Call-Activity Drill-Down: badge + dblclick navigation into children
  callActivityOverlayData?: CallActivityOverlayData[];
  onNavigateToProcess?: (processId: string) => void;
  className?: string;
  /** Minimum height for the viewer container */
  minHeight?: number;
  /** See `BpmnEditorProps.engine`. */
  engine?: BpmnEngineProp;
}
