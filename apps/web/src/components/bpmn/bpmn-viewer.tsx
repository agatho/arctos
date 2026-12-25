"use client";

/**
 * The switch for the read-only diagram canvases.
 *
 * Three embeddings on two pages pass through here (inventory §1.5): the BPMN
 * preview in the overview tab, the "View version" dialog and the employee
 * view in `my-processes/[id]`. With `ARCTOS_BPMN_ENGINE=arctos` all three run
 * **entirely** on `@grc/bpmn` — reading is the case for which our own engine
 * is finished (plan §5.4, stages S1/S2).
 *
 * Module path and export name stay, so that no call site changes.
 */

import { useState } from "react";
import type { GrcViewId } from "@grc/bpmn/grc";

import { resolveBpmnEngine } from "@/lib/feature-flags";
import { useGrcOverlay } from "@/hooks/use-grc-overlay";
import { GrcViewSelect } from "./grc-view-select";
import { ArctosBpmnCanvas, supportsMode } from "./arctos-bpmn-canvas";
import { BpmnViewerLegacy } from "./bpmn-viewer-legacy";
import type { BpmnViewerProps } from "./bpmn-canvas-types";

export type { BpmnViewerProps } from "./bpmn-canvas-types";

/** Like `editorEngineFor`, but for read-only canvases: no mode caveat. */
export function viewerEngineFor(props: {
  engine?: string | undefined;
}): "legacy" | "arctos" {
  const engine = resolveBpmnEngine(
    props.engine ? { explicit: props.engine } : {},
  );
  return engine === "arctos" && supportsMode("read") ? "arctos" : "legacy";
}

export function BpmnViewer(props: BpmnViewerProps) {
  if (viewerEngineFor(props) === "legacy") {
    return <BpmnViewerLegacy {...props} />;
  }
  return (
    <ArctosBpmnCanvas
      xml={props.xml}
      mode="read"
      {...(props.onElementClick
        ? { onElementClick: props.onElementClick }
        : {})}
      {...(props.onNavigateToProcess
        ? { onNavigateToProcess: props.onNavigateToProcess }
        : {})}
      {...(props.riskOverlayData
        ? { riskOverlayData: props.riskOverlayData }
        : {})}
      {...(props.callActivityOverlayData
        ? { callActivityOverlayData: props.callActivityOverlayData }
        : {})}
      {...(props.grcOverlayData
        ? { grcOverlayData: props.grcOverlayData }
        : {})}
      {...(props.grcView ? { grcView: props.grcView } : {})}
      // [ARCTOS-FULL-2026-08-31 · OP-028] Here `read` follows from the CONTEXT
      // — overview tab, version dialog, employee view — not from a missing
      // permission. A permanently greyed-out toolbar would be wrong there
      // (plan §2.4, second axis); `bpmn-editor.tsx` sets "full" for the same
      // reason.
      chrome="minimal"
      {...(props.className ? { className: props.className } : {})}
      minHeight={props.minHeight ?? 400}
    />
  );
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-026] A read-only diagram canvas **with** a GRC
 * view selector.
 *
 * **The finding, re-measured.** `GrcViewSelect` + `useGrcOverlay` were built
 * and wired up in two places (`processes/[id]/page.tsx:943` and `:1485`). Two
 * further read-only embeddings did not have them:
 *
 * | Embedding | File | before |
 * |---|---|---|
 * | "View version" dialog | `processes/[id]/page.tsx:1735` | `<BpmnViewerDynamic xml=… />`, no view selector |
 * | Employee view | `my-processes/[id]/page.tsx:289` | `<BpmnViewer xml=… />`, no view selector |
 *
 * The 23 GRC layers were therefore unreachable there — not because data was
 * missing (the endpoint delivers it), but because nobody had put the three
 * parts together.
 *
 * **Why a separate component and not the same block three times.** The
 * wiring consists of a hook, a state, a select field and two conditionally
 * set props — copied into four places, that would be exactly the shape from
 * which the divergences arise that this audit found elsewhere
 * (`UMSETZUNG-WELLE-1C.md` §1, "The individual case is fixed, the question was
 * never asked"). Here it exists once.
 *
 * **The decision the register leaves open** ("does a view selector belong in
 * the employee view?"): yes, and switched off by default. `null` explicitly
 * means **off** — then the overlay endpoint is not queried at all
 * (`useGrcOverlay`, `enabled`), no additional load arises, and the canvas
 * behaves as before. Whoever switches the view on sees data they are allowed
 * to see anyway: the endpoint checks the permissions, not this select field.
 */

export interface BpmnGrcViewerProps extends BpmnViewerProps {
  /** Process whose GRC data set is fetched. If absent, there is no selector. */
  processId?: string | undefined;
  /** Version, if the canvas shows a specific revision. */
  versionId?: string | undefined;
}

export function BpmnGrcViewer({
  processId,
  versionId,
  ...viewerProps
}: BpmnGrcViewerProps) {
  const [grcView, setGrcView] = useState<GrcViewId | null>(null);
  const {
    data: grcOverlayData,
    loading,
    error,
    reload,
  } = useGrcOverlay(processId, {
    enabled: grcView !== null,
    versionId,
  });

  // Without a process ID there is no endpoint one could ask. In that case do
  // not show the selector at all, rather than offer a field that does
  // nothing.
  if (!processId) {
    return <BpmnViewer {...viewerProps} />;
  }

  return (
    <div>
      <div className="mb-1 flex justify-end">
        <GrcViewSelect
          value={grcView}
          onChange={setGrcView}
          loading={loading}
          error={error}
          // [ARCTOS-FULL-2026-08-31 · OP-003] The process ID explicitly,
          // rather than letting it be guessed from the route: the version
          // dialog and the employee view do not necessarily live under
          // `/processes/[id]`.
          processId={processId}
          // [ARCTOS-FULL-2026-08-31 · OP-016] A framework selection changes
          // the data set (the endpoint attaches `diagram.framework`), so it
          // must be fetched again. That works here because the hook belongs
          // to this component.
          onReloadRequest={reload}
          {...(grcOverlayData?.computedAt !== undefined
            ? { computedAt: grcOverlayData.computedAt }
            : {})}
        />
      </div>
      <BpmnViewer
        {...viewerProps}
        {...(grcView !== null && grcOverlayData !== undefined
          ? { grcOverlayData, grcView }
          : {})}
      />
    </div>
  );
}
