"use client";

/**
 * The switch for the editable diagram canvas.
 *
 * Module path, export name and prop surface are unchanged — that is exactly
 * the point: `processes/[id]/page.tsx` still loads
 * `import("@/components/bpmn/bpmn-editor").then((m) => m.BpmnEditor)` and does
 * not know which engine runs underneath. The switch happens at runtime
 * (`ARCTOS_BPMN_ENGINE`, see `@/lib/feature-flags`), not at compile time.
 *
 * **Two engines, one responsibility per switch position:**
 *
 * | Position | `readOnly` | runs on | Mode |
 * |---|---|---|---|
 * | `legacy` (default) | either | `bpmn-js` | — |
 * | `arctos` | `true` | `@grc/bpmn` | `read` |
 * | `arctos` | `false` | `@grc/bpmn` | `edit` |
 *
 * The former fallback for `readOnly=false` has been **removed**. It stood here
 * as long as `BpmnCanvas` refused the `edit` mode because `paletteProvider`,
 * `contextPadProvider` and `labelEditingProvider` were missing. They now exist
 * (`packages/bpmn/src/editor/`), the mode registers them, and so the
 * condition no longer holds — the switch now asks only the flag and
 * `supportsMode`. On `processes/[id]`, `readOnly = !canEdit` applies; both
 * views therefore run on our own engine.
 */

import { forwardRef, useImperativeHandle, useRef, type Ref } from "react";
import { resolveBpmnEngine } from "@/lib/feature-flags";
import { ArctosBpmnCanvas, supportsMode } from "./arctos-bpmn-canvas";
import { BpmnEditorLegacy } from "./bpmn-editor-legacy";
import type { BpmnEditorProps, BpmnEditorRef } from "./bpmn-canvas-types";

export type {
  BpmnEditorProps,
  BpmnEditorRef,
  BpmnEngineProp,
  CallActivityOverlayData,
  ControlCoverageOverlayData,
  FindingsOverlayData,
  LodOverlayData,
  RiskOverlayData,
} from "./bpmn-canvas-types";

/**
 * Decides whether an embedding can run on our own engine.
 * A named function, so that the test can check it directly without rendering.
 */
export function editorEngineFor(props: {
  engine?: string | undefined;
  readOnly?: boolean | undefined;
}): "legacy" | "arctos" {
  const engine = resolveBpmnEngine(
    props.engine ? { explicit: props.engine } : {},
  );
  if (engine !== "arctos") return "legacy";
  return supportsMode(modeFor(props.readOnly ?? false)) ? "arctos" : "legacy";
}

/** `readOnly` is a question of permissions; the mode is its translation. */
export function modeFor(readOnly: boolean): "read" | "edit" {
  return readOnly ? "read" : "edit";
}

export const BpmnEditor = forwardRef<BpmnEditorRef, BpmnEditorProps>(
  function BpmnEditor(props, ref) {
    if (editorEngineFor(props) === "legacy") {
      return <BpmnEditorLegacy {...props} ref={ref} />;
    }
    return <ArctosBpmnEditorBridge {...props} forwardedRef={ref} />;
  },
);

/**
 * Link between the callers' imperative surface (`BpmnEditorRef`) and the
 * adapter. A separate component, because `useImperativeHandle` would otherwise
 * also run in the legacy branch and there would be two writers on the same ref.
 */
function ArctosBpmnEditorBridge({
  forwardedRef,
  ...props
}: BpmnEditorProps & { forwardedRef: Ref<BpmnEditorRef> }) {
  const handle = useRef<BpmnEditorRef | null>(null);
  useImperativeHandle(forwardedRef, () => ({
    saveXml: () => handle.current?.saveXml() ?? Promise.resolve(""),
    saveSvg: () => handle.current?.saveSvg() ?? Promise.resolve(""),
    getModeler: () => handle.current?.getModeler() ?? null,
    undo: () => handle.current?.undo(),
    redo: () => handle.current?.redo(),
    canUndo: () => handle.current?.canUndo() ?? false,
    canRedo: () => handle.current?.canRedo() ?? false,
  }));

  return (
    <ArctosBpmnCanvas
      {...props}
      xml={props.initialXml}
      mode={modeFor(props.readOnly ?? false)}
      /*
       * [ARCTOS-FULL-2026-08-31 · OP-028] `full`, even in read mode.
       *
       * On `processes/[id]`, `readOnly = !canEdit` applies — the `read` here
       * follows from a **missing permission**. The palette is therefore shown
       * and disabled, with a reason on every button (`aria-disabled`, not
       * `disabled`: a `disabled` button drops out of focus and announcement,
       * and then a keyboard user never learns that the function exists).
       *
       * `packages/bpmn` had built this since stage B1 (`editorChromeModule`);
       * it was just not reachable from any embedding.
       */
      chrome="full"
      minHeight={500}
      handleRef={handle}
    />
  );
}
