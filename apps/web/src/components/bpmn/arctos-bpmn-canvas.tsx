"use client";

/**
 * ARCTOS path: the same prop surface, `@grc/bpmn` inside.
 *
 * This is the adapter from plan §5.4 ("facade"): a component that, for the
 * calling pages, does **not** differ from the previous one, but internally
 * uses `diagram-js` (MIT) and `bpmn-moddle` (MIT) instead of `bpmn-js`.
 * No call site had to be changed for it — the proof of that is that
 * `processes/[id]/page.tsx` and `my-processes/[id]/page.tsx` are unchanged.
 *
 * Why this turns out so thin: the inventory (§4.1) measured that ARCTOS uses
 * exactly five `diagram-js` services and four instance methods from
 * `bpmn-js`. Four of the five services — `canvas`, `elementRegistry`,
 * `eventBus`, `overlays` — are unchanged `diagram-js` and carry on 1:1; only
 * the class above them is a different one. The 230 lines of overlay logic of
 * the five badge channels are therefore literally the same.
 *
 * **The edit mode is unlocked.** In `edit` mode `BpmnCanvas` registers the
 * modelling layer (`src/modeling`) and the interaction layer (`src/editor`)
 * with palette, context menu, direct labelling, waypoints, clipboard and full
 * keyboard operation. The adapter passes `undo`/`redo`/`canUndo`/`canRedo`
 * through to the command stack instead of faking `false`, and `saveXml()`
 * writes from the model after an edit.
 *
 * **Guarantee Z-D is unaffected by this:** as long as no command has run,
 * `saveXml()` returns the input text byte-for-byte unchanged. The decision is
 * made by the command stack in `BpmnCanvas`, not by this file — a read-only
 * canvas therefore still saves bit-identically.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
// The look of our own canvas. It does **not** come from `bpmn-editor.css` —
// that imports `bpmn-js/dist/assets/`, i.e. exactly the dependency this path
// replaces. See the header of the file.
import "./arctos-bpmn.css";
import { useTranslations } from "next-intl";
import {
  BpmnTextAlternative,
  makeInteractiveOverlay,
  readModelElements,
  type BpmnA11yElement,
} from "./bpmn-a11y";
import type {
  BpmnEditorProps,
  BpmnEditorRef,
  CallActivityOverlayData,
  ControlCoverageOverlayData,
  FindingsOverlayData,
  LodOverlayData,
  RiskOverlayData,
} from "./bpmn-canvas-types";
// The application's shared moddle registry — the same one that
// `bpmn-arctos-parse.ts`/`-write.ts` use on the server, and the same
// `arctos-moddle-extension.json` that today goes to the bpmn-js modeler as
// `moddleExtensions`. That way the ARCTOS path reads and writes
// `arctos:grcMetadata` **exactly** like the legacy path; the side-effect path
// via `rehydrateFromBpmnXml()` sees no difference.
import { arctosModdle } from "@/lib/bpmn-arctos-parse";
// The subpath `"./grc"` has been in `packages/bpmn/package.json#exports`
// since this stage — before that, it was the reason the call to
// `decorateGrc` was missing (STUFE2-B2-EINBINDUNG.md §5.1).
import type { Scene } from "@grc/bpmn/draw";
import type { GrcOverlayData, GrcViewId } from "@grc/bpmn/grc";
import type { BpmnText, BpmnTranslate } from "@grc/bpmn/i18n";

/**
 * The modes the ARCTOS path serves today.
 *
 * Deliberately a constant and not a guess at the call site. `"edit"` has been
 * here since the editing modules exist; the switch in `bpmn-editor.tsx` reads
 * only this list.
 */
const SUPPORTED_MODES: ReadonlySet<string> = new Set([
  "read",
  "review",
  "edit",
]);

export function supportsMode(mode: "read" | "review" | "edit"): boolean {
  return SUPPORTED_MODES.has(mode);
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-028] Default of the second axis.
 *
 * It does not depend on the mode alone, but on **where** the read mode comes
 * from — exactly as `packages/bpmn/src/editor/modules.ts` explains it:
 *
 * - `edit` → `full`. Editing without controls would be pointless.
 * - `read`/`review` → `full`. This component is called from
 *   `bpmn-editor.tsx`, and there `readOnly` follows from `!canEdit` — from a
 *   **missing permission**. A greyed-out palette with a reason is more honest
 *   there than an interface that pretends the function does not exist.
 *
 * Where `read` follows from the **context** — employee portal, version
 * dialog — `bpmn-viewer.tsx` explicitly sets `chrome="minimal"`. Nobody wants
 * to see a permanently grey toolbar there.
 */
export function defaultChromeFor(
  mode: "read" | "review" | "edit",
): "full" | "minimal" {
  void mode;
  return "full";
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-029] The working state that survives a mode
 * change.
 *
 * **The finding, re-measured.** The setup effect depended on `[xml, mode]`: a
 * change from `read` to `edit` destroyed the instance and rebuilt it.
 * Afterwards the view was back at `fit-viewport`, the selection was empty and
 * the GRC decoration was gone. Whoever had zoomed in on a detail of a large
 * diagram and clicked "Edit" had to look for it again afterwards — with
 * `synth-large-flat-process` (60 nodes) that is no small matter.
 *
 * **Why the rebuild stays.** The module list of a `didi` container is fixed
 * at bootstrap; `edit` registers `modeling`, `read` does not. Re-wiring a
 * running container would mean building the module logic a second time — and
 * that would be the place where reading and editing drift apart again. What is
 * preserved is therefore the **state**, not the instance.
 */
interface CanvasSnapshot {
  /** The XML this state belongs to. If it does not match, nothing is set. */
  readonly xml: string;
  readonly viewbox: { x: number; y: number; width: number; height: number };
  readonly zoom: number;
  readonly selection: readonly string[];
  readonly planeIndex: number;
}

/** Minimal contract of the `diagram-js` services this adapter touches. */
interface OverlayService {
  add: (
    elementId: string,
    type: string,
    opts: {
      position: Record<string, number>;
      html: HTMLElement;
    },
  ) => string;
  remove: (opts: { type: string }) => void;
}

interface RegistryService {
  getAll: () => Array<{
    id: string;
    type: string;
    businessObject?: { name?: string };
  }>;
}

/** The part of `BpmnCanvas` this adapter uses. */
interface CanvasHandle {
  importXml: (xml: string) => Promise<{ warnings: readonly string[] }>;
  exportXml: () => Promise<string>;
  exportSvg: (title?: string) => string;
  getScene: () => Scene | null;
  get: <T>(name: string) => T;
  on: (
    event: string,
    listener: (e: { element?: { id?: string } }) => void,
  ) => void;
  destroy: () => void;
  zoom: (scale?: number | "fit-viewport") => number;
  scroll: (delta: { dx: number; dy: number }) => void;
  // [ARCTOS-FULL-2026-08-31 · OP-018/OP-029]
  select: (elementId: string | null) => void;
  getPlaneIndex: () => number;
  showPlane: (index: number) => boolean;
  getPlanes: () => ReadonlyArray<{ index: number }>;
  getPlanePath: () => ReadonlyArray<{
    index: number;
    rootId?: string | undefined;
    rootName?: string | undefined;
    rootType?: string | undefined;
  }>;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

export interface ArctosBpmnCanvasProps extends Omit<
  BpmnEditorProps,
  "initialXml" | "engine"
> {
  xml: string;
  mode?: "read" | "review" | "edit";
  minHeight?: number;
  /**
   * The fully computed GRC data set (`STUFE2-A2-GRC.md` §4.1). If present,
   * `decorateGrc` draws the GRC layer **into the SVG** — scaling along and
   * included in the export — and the five HTML badge channels stay off, so
   * that the same statement does not appear twice on the picture.
   *
   * `bpmn-grc-bridge.ts` assembles the data set from today's routes; the call
   * sites do not pass it through yet, because the endpoint from plan §3.3.6
   * is missing for that. Without it everything runs as before.
   */
  grcOverlayData?: GrcOverlayData;
  /** View onto the GRC layer (default: `risk-control`). */
  grcView?: GrcViewId;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-028] The second axis from plan §2.4.
   *
   * `full` shows the controls even when editing is not allowed — disabled and
   * with a reason. `minimal` leaves them out.
   *
   * The default is **not** "minimal, except in the editor": it depends on
   * where the `read` comes from. See {@link defaultChromeFor}.
   */
  chrome?: "full" | "minimal";
  /** Imperative surface — the same as in the legacy editor. */
  handleRef?: React.RefObject<BpmnEditorRef | null>;
}

export function ArctosBpmnCanvas({
  xml,
  mode = "read",
  readOnly: _readOnly,
  onElementClick,
  onNavigateToProcess,
  onChanged,
  riskOverlayData,
  controlCoverageOverlayData,
  lodOverlayData,
  findingsOverlayData,
  callActivityOverlayData,
  grcOverlayData,
  grcView,
  chrome,
  className,
  minHeight = 400,
  handleRef,
}: ArctosBpmnCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<CanvasHandle | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelElements, setModelElements] = useState<BpmnA11yElement[]>([]);
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-018] The breadcrumb of planes. Empty for a
   * document with only one `BPMNPlane` — then nothing is shown either, rather
   * than putting a meaningless "Process" line above every diagram.
   */
  // [Wave 7a · OP-080] `label: null` means "the plane has no name of its
  // own". The fallback text is translated at RENDER time, not when the plane
  // is read: otherwise the effect would have needed `t`, and the fallback
  // text would be frozen in the language that applied when the canvas was set
  // up.
  const [planePath, setPlanePath] = useState<
    ReadonlyArray<{ index: number; label: string | null }>
  >([]);
  /**
   * How many planes the document has at all. The breadcrumb depends on
   * **this** number and not on the length of the path: on the top plane the
   * path has one level, and exactly there the hint must appear that one can
   * go a level deeper — otherwise only someone who has already been inside
   * finds it.
   */
  const [planeCount, setPlaneCount] = useState(0);
  const t = useTranslations("bpmn");
  // [OP-502] The fallback load error is read inside the mount effect, whose
  // dependency list must not grow (a re-init would reset the viewport).
  // A ref seeded once with the translated text keeps it out of that list.
  const loadFailedTextRef = useRef(t("load.diagramFailed"));
  const describedById = useId();
  // [Wave 7a · OP-080] Only for the one construction option of the engine,
  // see the reasoning where it is used. Updated in an effect, not during
  // render — a write to a ref during render takes effect even from a
  // discarded render.
  const tRef = useRef(t);
  // [ARCTOS-FULL-2026-08-31 · Wave 8b] The hint text is resolved statically
  // HERE and only the finished text is updated in the ref. Reason: the
  // counter in `scripts/audit-i18n-usage.mjs` recognises a call site only by
  // the direct form of the binding and does not see the detour via
  // `tRef.current` — since Wave 7b `bpmn.chrome.disabledReason` was therefore
  // considered never reached, and the budget `--max-unused 2133` was red on
  // HEAD without any key really being orphaned. The dependencies of the setup
  // effect remain untouched.
  const disabledReason = t("chrome.disabledReason");
  const disabledReasonRef = useRef(disabledReason);
  useEffect(() => {
    tRef.current = t;
    disabledReasonRef.current = disabledReason;
  }, [t, disabledReason]);

  // [OP-546] The engine's own text — announcements, aria-labels, palette,
  // tools, keyboard help, legend — comes from `bpmn.engine.*`. Until then it
  // was hard-coded German in `packages/bpmn`. The engine asks this hook per
  // sentence and falls back to its English text on `undefined`. Its own
  // binding with a computed key under the literal prefix `engine.`, so that `scripts/audit-i18n-usage.mjs` sees
  // the namespace as reachable; the ref keeps the setup effect's dependency
  // list unchanged while the hook still follows a language switch.
  const engineT = useTranslations("bpmn");
  const translate = useCallback<BpmnTranslate>(
    (key, params) =>
      engineT.has(`engine.${key}`)
        ? engineT(`engine.${key}`, params)
        : undefined,
    [engineT],
  );
  const translateRef = useRef(translate);
  useEffect(() => {
    translateRef.current = translate;
  }, [translate]);

  // [OP-245 · react-hooks/refs] The "latest callback" refs were written
  // during render; the compiler forbids that, because a render can be
  // discarded while the ref has already been written. The assignment now
  // lives in an effect — before the effects that read them, and the event
  // handlers read them only at runtime anyway.
  const onElementClickRef = useRef(onElementClick);
  const onNavigateToProcessRef = useRef(onNavigateToProcess);
  useEffect(() => {
    onElementClickRef.current = onElementClick;
    onNavigateToProcessRef.current = onNavigateToProcess;
  }, [onElementClick, onNavigateToProcess]);
  /**
   * [WAVE-6C · 2026-09-08] `onChanged` — the notification that never came.
   *
   * `ArctosBpmnCanvasProps` inherits `onChanged` from `BpmnEditorProps`, and
   * `processes/[id]/page.tsx` passes it through (`onChanged={markChanged}`).
   * Until now this component did **not read it** — the legacy editor does
   * (`bpmn-editor-legacy.tsx:160`, `commandStack.changed`), our own engine did
   * not. Consequence: `hasChanges` stayed `false` forever on our own engine,
   * and `BpmnToolbar` makes the save button depend on exactly that
   * (`disabled={!hasChanges || saving}`).
   *
   * Measured at `f512c704`: after placing a task and drawing a sequence flow
   * the button still reported `disabled` — **on our own engine a drawing
   * could not be saved**. `BpmnCanvas` fires `commandStack.changed`
   * (BpmnCanvas.ts:220) and provides `on()`; only the subscription was
   * missing.
   */
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);
  const callTargetsRef = useRef<Map<string, string>>(new Map());
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-029] The working state across the mode
   * change. A ref and not state: setting it must not trigger a render,
   * otherwise the canvas would rebuild itself once more during clean-up.
   */
  const restoreRef = useRef<CanvasSnapshot | null>(null);

  // -------------------------------------------------------------------------
  // Setup. Loaded dynamically as in the legacy path: the engine is bound to
  // the DOM and must not end up in the server tree (`ssr:false` at the call
  // sites still applies unchanged).
  // -------------------------------------------------------------------------
  useEffect(() => {
    let destroyed = false;

    async function init() {
      const container = containerRef.current;
      if (!container || !xml) {
        setReady(true);
        return;
      }
      try {
        const engineModule = await import("@grc/bpmn/viewer");
        if (destroyed) return;

        const canvas = new engineModule.BpmnCanvas({
          container,
          mode,
          // [ARCTOS-FULL-2026-08-31 · OP-028] Here `mode === "edit" ? "full" :
          // "minimal"` was hard-wired. As a result `chrome: "full"` in read
          // mode was built in `packages/bpmn` (`editorChromeModule`,
          // `editorModulesFor`) but not reachable from any embedding: every
          // read-only canvas got `minimal`, including those whose `read`
          // follows from a **missing permission**. Whoever is not allowed to
          // edit on `processes/[id]` saw a canvas without tools and never
          // learned that they exist. Now the call site decides — with a
          // default that takes the origin of the `read` into account.
          chrome: chrome ?? defaultChromeFor(mode),
          translate: (key, params) => translateRef.current(key, params),
          editor: {
            chrome: chrome ?? defaultChromeFor(mode),
            // [Wave 7a · OP-080] The engine takes this one string as a
            // CONSTRUCTION OPTION; it cannot be changed afterwards. Adding it
            // via `t` to the dependencies of this effect would mean tearing
            // down and rebuilding the canvas on every language switch —
            // viewport, selection and plane included. Named honestly instead
            // of kept quiet: this hint text stays in the language that applied
            // at setup. The accessible name of the canvas follows the
            // language (separate effect further down), this hint does not.
            disabledReason: disabledReasonRef.current,
          },
          // Pass the model layer explicitly: `BpmnCanvas` would otherwise
          // load it via a dynamic module path that no bundler can resolve.
          // And here it comes from the application anyway, so that there is
          // exactly **one** moddle registry.
          importXml: async (source: string) => {
            const { rootElement, warnings } =
              await arctosModdle.fromXML(source);
            return {
              definitions: rootElement as never,
              warnings: warnings as readonly unknown[],
            };
          },
          // Symmetrical to the import: **one** moddle registry for reading
          // and writing. Otherwise saving would produce a second opinion on
          // how `arctos:grcMetadata` is serialised.
          exportXml: async (definitions: unknown) => {
            const { xml: written } = await arctosModdle.toXML(
              definitions as never,
              { format: true },
            );
            return written;
          },
        }) as unknown as CanvasHandle;

        if (destroyed) {
          canvas.destroy();
          return;
        }
        canvasRef.current = canvas;

        await canvas.importXml(xml);
        if (destroyed) return;

        // [Wave 7a · OP-080] The accessible name and the description used to
        // be here — in an effect that only re-runs on `[xml, mode, chrome]`.
        // `t("a11y.canvasLabel")` is translated text: after a language
        // switch the drawing canvas kept its old German name while the rest
        // of the interface was English. They are now a separate effect
        // further down, with `t` and `describedById` in the dependencies.

        // `readModelElements` expects the bpmn-js guarantee that every
        // element carries a `type`. `diagram-js` itself additionally knows the
        // implicit root element without a type — that has to go here,
        // otherwise the text alternative trips over `undefined.replace(...)`.
        const registry = canvas.get<RegistryService>("elementRegistry");
        setModelElements(
          readModelElements({
            getAll: () =>
              registry
                .getAll()
                .filter(
                  (element) =>
                    typeof element.type === "string" && element.type !== "",
                ),
          }),
        );

        canvas.on("element.click", (event) => {
          const element = event.element as
            | { id?: string; type?: string; businessObject?: { name?: string } }
            | undefined;
          if (!element?.id || !element.type) return;
          if (
            element.type === "bpmn:Process" ||
            element.type === "bpmn:Collaboration"
          ) {
            onElementClickRef.current?.(element.id, element.type, null);
            return;
          }
          onElementClickRef.current?.(
            element.id,
            element.type,
            element.businessObject?.name ?? null,
          );
        });

        canvas.on("element.dblclick", (event) => {
          const id = event.element?.id;
          if (!id) return;
          const target = callTargetsRef.current.get(id);
          if (target) onNavigateToProcessRef.current?.(target);
        });

        // `element.activate` is the keyboard counterpart (Enter on an
        // element); the legacy path has no equivalent for it.
        canvas.on("element.activate", (event) => {
          const element = event.element as
            | { id?: string; type?: string; businessObject?: { name?: string } }
            | undefined;
          if (!element?.id || !element.type) return;
          onElementClickRef.current?.(
            element.id,
            element.type,
            element.businessObject?.name ?? null,
          );
        });

        // [ARCTOS-FULL-2026-08-31 · OP-018] Keep the breadcrumb up to date. It
        // comes from the engine and is not recomputed in React — the plane is
        // state of the canvas, and two truths about it would be exactly the
        // defect that `BpmnCanvas.planeIndex` avoids.
        const readPath = (): void => {
          setPlaneCount(canvas.getPlanes().length);
          setPlanePath(
            canvas.getPlanePath().map((plane) => ({
              index: plane.index,
              label: plane.rootName ?? plane.rootId ?? plane.rootType ?? null,
            })),
          );
        };
        canvas.on("plane.changed", () => {
          readPath();
        });
        // See {@link onChangedRef}: every change to the command chain is an
        // unsaved change. The same source as in the legacy editor.
        canvas.on("commandStack.changed", () => {
          onChangedRef.current?.();
        });
        readPath();

        // [ARCTOS-FULL-2026-08-31 · OP-029] Restore the working state of the
        // previous mode: plane first (it decides which elements exist at
        // all), then view, then selection.
        restoreSnapshot(canvas, restoreRef.current, xml);
        restoreRef.current = null;

        setReady(true);
      } catch (err) {
        if (destroyed) return;
        setError(
          err instanceof Error ? err.message : loadFailedTextRef.current,
        );
        setReady(true);
      }
    }

    void init();

    return () => {
      destroyed = true;
      const canvas = canvasRef.current;
      if (canvas) {
        // [ARCTOS-FULL-2026-08-31 · OP-029] Remember **before** destroying.
        // Afterwards the container is gone and with it viewbox, selection
        // and plane.
        restoreRef.current = takeSnapshot(canvas, xml);
        canvas.destroy();
        canvasRef.current = null;
      }
    };
    // As in the legacy viewer: rebuild when the XML changes — and on a mode
    // change, because the module list is a different one. What is preserved
    // in the process is governed by `restoreRef` (OP-029).
  }, [xml, mode, chrome]);

  // [Wave 7a · OP-080] The accessible name of the drawing canvas, as a
  // separate effect. It depends on `t` and `describedById` and not on the
  // setup of the canvas — so it now follows a language switch, in which the
  // setup is precisely NOT repeated (`router.refresh()` does not remount
  // client components). `ready` is in the list because no container can be
  // written to before that; `role`, `aria-roledescription` and `tabindex` are
  // still set by the engine's own a11y layer (S14-10).
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !ready) return;
    container.setAttribute("aria-label", t("a11y.canvasLabel"));
    container.setAttribute("aria-describedby", describedById);
  }, [ready, t, describedById]);

  // -------------------------------------------------------------------------
  // The GRC layer (`src/grc`, 23 layers) — drawn into the SVG, not laid over
  // it as HTML. That is the difference `decorate.ts` explains in its header:
  // the decoration scales along, and `saveSvg()` contains it.
  //
  // It excludes the five HTML badge channels: the same statement twice on the
  // same element would add no value, but be a contradiction in the making.
  // -------------------------------------------------------------------------
  const decorated = grcOverlayData !== undefined;
  useGrcDecoration(canvasRef, ready, grcOverlayData, grcView, (elementId) => {
    onElementClickRef.current?.(elementId, "", null);
  });

  // -------------------------------------------------------------------------
  // The five badge channels. Literally the same `overlays` API as today —
  // that is the part of which the inventory says it carries on unchanged
  // (§4.2). The pixel offsets are carried over as well; they depend on the
  // shape geometry, and in both engines that is the BPMN standard size.
  // -------------------------------------------------------------------------
  useOverlayChannel(
    canvasRef,
    ready,
    "risk-badge",
    decorated ? undefined : riskOverlayData,
    (item) => {
      const color =
        item.highestScore > 15
          ? "bg-red-100 text-red-800 border-red-300"
          : item.highestScore > 8
            ? "bg-yellow-100 text-yellow-800 border-yellow-300"
            : "bg-green-100 text-green-800 border-green-300";
      const html = badge(color);
      html.textContent = `${item.riskCount} · ${item.highestScore}`;
      html.style.transform = "translate(50%, -50%)";
      makeInteractiveOverlay(html, {
        label: t("a11y.riskBadge", {
          count: item.riskCount,
          score: item.highestScore,
        }),
      });
      return { html, position: { top: -14, right: -14 } };
    },
  );

  useOverlayChannel(
    canvasRef,
    ready,
    "control-badge",
    decorated ? undefined : controlCoverageOverlayData,
    (item: ControlCoverageOverlayData) => {
      const color =
        item.controlCount === 0
          ? "bg-gray-200 text-gray-600 border-gray-300"
          : item.effectiveCount === item.controlCount
            ? "bg-emerald-100 text-emerald-800 border-emerald-300"
            : item.effectiveCount > 0
              ? "bg-amber-100 text-amber-800 border-amber-300"
              : "bg-red-100 text-red-800 border-red-300";
      const html = badge(color);
      html.textContent = `\u{1F6E1} ${item.effectiveCount}/${item.controlCount}`;
      html.style.transform = "translate(-50%, 0)";
      makeInteractiveOverlay(html, {
        label: t("a11y.controlBadge", {
          effective: item.effectiveCount,
          total: item.controlCount,
        }),
      });
      return { html, position: { top: -14, left: -14 } };
    },
  );

  useOverlayChannel(
    canvasRef,
    ready,
    "lod-stripe",
    decorated ? undefined : lodOverlayData,
    (item: LodOverlayData) => {
      if (!item.lineOfDefense) return null;
      const colorMap: Record<string, string> = {
        first: "bg-blue-500",
        second: "bg-purple-500",
        third: "bg-amber-500",
        oversight: "bg-slate-500",
      };
      const html = document.createElement("div");
      html.className = `${colorMap[item.lineOfDefense] ?? "bg-gray-400"} rounded-l`;
      html.style.width = "4px";
      html.style.height = "60px";
      html.title = `LoD: ${item.lineOfDefense}`;
      makeInteractiveOverlay(html, {
        label: t("a11y.lodStripe", { lod: item.lineOfDefense }),
      });
      return { html, position: { top: 0, left: -6 } };
    },
  );

  useOverlayChannel(
    canvasRef,
    ready,
    "finding-badge",
    decorated ? undefined : findingsOverlayData,
    (item: FindingsOverlayData) => {
      if (item.openCount === 0) return null;
      const color =
        item.criticalCount > 0
          ? "bg-red-600 text-white border-red-700"
          : "bg-amber-200 text-amber-900 border-amber-300";
      const html = badge(color);
      html.textContent = `⚠ ${item.openCount}`;
      html.style.transform = "translate(50%, 50%)";
      makeInteractiveOverlay(html, {
        label: t("a11y.findingBadge", {
          open: item.openCount,
          critical: item.criticalCount,
        }),
      });
      return { html, position: { bottom: -14, right: -14 } };
    },
  );

  // Drill-down: the mapping bpmnElementId → target process is always kept up
  // to date, even before the canvas is ready — the double-click handler reads
  // it from the ref.
  useEffect(() => {
    callTargetsRef.current = new Map(
      (callActivityOverlayData ?? []).map((c) => [
        c.bpmnElementId,
        c.calledProcessId,
      ]),
    );
  }, [callActivityOverlayData]);

  useOverlayChannel(
    canvasRef,
    ready,
    "call-activity-badge",
    decorated ? undefined : callActivityOverlayData,
    (item: CallActivityOverlayData) => {
      const html = document.createElement("div");
      html.className =
        "inline-flex items-center gap-1 rounded-full border border-indigo-300 bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800 shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
      html.textContent = `↗${
        item.calledProcessName ? ` ${item.calledProcessName}` : ""
      }`;
      html.style.maxWidth = "160px";
      html.style.overflow = "hidden";
      html.style.whiteSpace = "nowrap";
      html.style.textOverflow = "ellipsis";
      html.style.transform = "translate(-50%, 50%)";
      html.title = item.calledProcessName ?? item.calledProcessId;
      makeInteractiveOverlay(html, {
        label: t("a11y.drillDown", {
          name: item.calledProcessName ?? item.calledProcessId,
        }),
        onActivate: () =>
          onNavigateToProcessRef.current?.(item.calledProcessId),
      });
      return { html, position: { bottom: -14, left: -14 } };
    },
  );

  // -------------------------------------------------------------------------
  // Imperative surface — identical to the legacy editor.
  // -------------------------------------------------------------------------
  const saveXml = useCallback(async (): Promise<string> => {
    // Guarantee Z-D (plan §5.1, "read-preserve-write") still applies — but it
    // applies **as long as nothing has been edited**, and no longer because
    // the adapter could not do anything else. `BpmnCanvas.exportXml()`
    // decides this from the command stack: unedited → the input text,
    // byte-for-byte identical; edited → serialised from the model, otherwise
    // the edit would be lost on saving.
    const canvas = canvasRef.current;
    if (!canvas) return xml;
    try {
      return await canvas.exportXml();
    } catch {
      // A failed export must not pass as an empty file: the call site saves
      // the result. The input text is the only value that is certain to
      // describe a valid diagram.
      return xml;
    }
  }, [xml]);

  const saveSvg = useCallback(async (): Promise<string> => {
    const canvas = canvasRef.current;
    if (!canvas) return "";
    try {
      return canvas.exportSvg();
    } catch {
      return "";
    }
  }, []);

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      saveXml,
      saveSvg,
      getModeler: () => canvasRef.current,
      // The command stack exists only in `edit` mode; in read mode these four
      // still return `false`/nothing, because `BpmnCanvas` does not register
      // it there at all. The toolbar then shows the buttons disabled — which
      // is the truth.
      undo: () => canvasRef.current?.undo(),
      redo: () => canvasRef.current?.redo(),
      canUndo: () => canvasRef.current?.canUndo() ?? false,
      canRedo: () => canvasRef.current?.canRedo() ?? false,
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, saveXml, saveSvg]);

  if (!xml) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 ${className ?? ""}`}
        style={{ minHeight }}
      >
        <p className="text-sm text-gray-400">{t("load.noDiagram")}</p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className={`flex items-center justify-center text-red-600 text-sm ${className ?? ""}`}
        style={{ minHeight }}
      >
        {error}
      </div>
    );
  }

  return (
    <div
      className={`relative ${className ?? ""}`}
      style={{ minHeight }}
      data-bpmn-engine="arctos"
    >
      {!ready && (
        <div
          className="absolute inset-0 z-10 flex items-center justify-center bg-white/80"
          role="status"
          aria-live="polite"
          aria-label={t("a11y.loading")}
        >
          <div className="animate-spin h-5 w-5 border-2 border-blue-500 border-t-transparent rounded-full" />
        </div>
      )}
      {/*
        [ARCTOS-FULL-2026-08-31 · OP-018] The plane breadcrumb.
        It only appears when the document has more than one `BPMNPlane` —
        in the corpus that applies to one of 26 files. A bar above every
        diagram that always shows the same word would be clutter.
      */}
      {planeCount > 1 && planePath.length > 0 && (
        <nav
          aria-label={t("plane.breadcrumb")}
          className="mb-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground"
        >
          {planePath.map((plane, position) => {
            const last = position === planePath.length - 1;
            return (
              <span key={plane.index} className="flex items-center gap-1">
                {position > 0 && <span aria-hidden="true">/</span>}
                {last ? (
                  <span aria-current="step" className="font-semibold">
                    {plane.label ?? t("plane.label")}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="rounded underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    onClick={() => {
                      canvasRef.current?.showPlane(plane.index);
                    }}
                  >
                    {plane.label ?? t("plane.label")}
                  </button>
                )}
              </span>
            );
          })}
          <span className="ml-1">{t("plane.openHint")}</span>
        </nav>
      )}
      <div
        ref={containerRef}
        className="h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        style={{ minHeight }}
      />
      <BpmnTextAlternative
        id={describedById}
        elements={modelElements}
        diagramLabel={t("a11y.canvasLabel")}
        labels={{
          heading: t("a11y.tableHeading"),
          show: t("a11y.tableShow"),
          hide: t("a11y.tableHide"),
          empty: t("a11y.tableEmpty"),
          colName: t("a11y.colName"),
          colType: t("a11y.colType"),
          colId: t("a11y.colId"),
          hint: t("a11y.canvasHint"),
        }}
        onSelectElement={(elementId) => {
          const el = modelElements.find((m) => m.id === elementId);
          if (el) onElementClickRef.current?.(el.id, el.type, el.name);
        }}
      />
    </div>
  );
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-029] Capture the working state of a canvas.
 *
 * Every access is guarded individually: during clean-up the container may
 * already be out of the document, and then `viewbox()` throws. A failed
 * snapshot must not drag the mode change down with it — in the worst case the
 * view afterwards is at `fit-viewport`, as before.
 */
function takeSnapshot(
  canvas: CanvasHandle,
  xml: string,
): CanvasSnapshot | null {
  try {
    const view = canvas.get<{
      viewbox(): { x: number; y: number; width: number; height: number };
    }>("canvas");
    const selection = canvas.get<{ get(): Array<{ id?: string }> }>(
      "selection",
    );
    return {
      xml,
      viewbox: view.viewbox(),
      zoom: canvas.zoom(),
      selection: selection
        .get()
        .map((element) => element.id)
        .filter((id): id is string => typeof id === "string"),
      planeIndex: canvas.getPlaneIndex(),
    };
  } catch {
    return null;
  }
}

/**
 * Apply the remembered state to a freshly built canvas.
 *
 * `snapshot.xml !== xml` means: the diagram is a different one. Then nothing
 * is set — a viewbox from another document would point at empty space, and a
 * selection from another document would not exist at all.
 */
function restoreSnapshot(
  canvas: CanvasHandle,
  snapshot: CanvasSnapshot | null,
  xml: string,
): void {
  if (!snapshot || snapshot.xml !== xml) return;
  try {
    if (snapshot.planeIndex !== canvas.getPlaneIndex()) {
      canvas.showPlane(snapshot.planeIndex);
    }
    const view = canvas.get<{
      viewbox(box?: {
        x: number;
        y: number;
        width: number;
        height: number;
      }): unknown;
    }>("canvas");
    view.viewbox(snapshot.viewbox);
    const selection = canvas.get<{
      select(elements: unknown, add?: boolean): void;
    }>("selection");
    const registry = canvas.get<{ get(id: string): unknown }>(
      "elementRegistry",
    );
    const restored = snapshot.selection
      .map((id) => registry.get(id))
      .filter((element) => element !== undefined && element !== null);
    if (restored.length > 0) selection.select(restored);
  } catch {
    // See `takeSnapshot`: a failed restore is a loss of convenience, not an
    // error.
  }
}

/** Shared wrapper of the text badges — literally today's class list. */
function badge(color: string): HTMLElement {
  const html = document.createElement("div");
  html.className = `inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold shadow-sm ${color}`;
  return html;
}

/**
 * The GRC decoration.
 *
 * The one call that `STUFE2-B2-EINBINDUNG.md` §5.1 names as an open item:
 * `decorateGrc({ root, model: buildOverlayModel(scene, data, { view }) })`.
 * It was not there because `packages/bpmn/package.json#exports` had no
 * `"./grc"` entry and the root import from `apps/web` could not be
 * type-checked. Both are done; here is the call.
 *
 * The module is loaded dynamically — like the engine itself: a canvas without
 * GRC data should not pull in the 23 layers.
 */
function useGrcDecoration(
  canvasRef: React.RefObject<CanvasHandle | null>,
  ready: boolean,
  data: GrcOverlayData | undefined,
  viewId: GrcViewId | undefined,
  onSelectElement: (elementId: string) => void,
): void {
  const onSelectRef = useRef(onSelectElement);
  useEffect(() => {
    onSelectRef.current = onSelectElement;
  }, [onSelectElement]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ready || !data) return;

    let destroyed = false;
    let decoration: { destroy: () => void } | null = null;

    void (async () => {
      try {
        const grc = await import("@grc/bpmn/grc");
        if (destroyed) return;
        const scene = canvas.getScene();
        if (!scene) return;
        const container = canvas.get<{ getContainer: () => HTMLElement }>(
          "canvas",
        );
        // Default view: "Risk & control" — the view that comes closest in
        // content to today's five badge channels.
        const view = grc.viewById(viewId ?? "risk-control");
        // [OP-546] The overlay speaks with the canvas's own text service, so
        // legend, badges and announcements follow the user's language.
        const text = canvas.get<BpmnText>("bpmnText");
        const model = grc.buildOverlayModel(scene, data, { view, text });
        decoration = grc.decorateGrc({
          root: container.getContainer(),
          model,
          // Not every interaction names an element (edges name an edge).
          // Only those that do are passed on.
          onInteract: (interaction) => {
            if ("elementId" in interaction) {
              onSelectRef.current(interaction.elementId);
            }
          },
        });
      } catch {
        // A failed decoration must not take the diagram down with it:
        // without it a readable picture remains, with an abort it does not.
      }
    })();

    return () => {
      destroyed = true;
      decoration?.destroy();
    };
  }, [canvasRef, ready, data, viewId]);
}

/**
 * One badge channel.
 *
 * In the legacy path this loop appears five times almost verbatim (~40 lines
 * each). Here once — otherwise nothing changes in the behaviour: `remove` by
 * type, then `add` per element; errors when attaching to a missing element
 * are swallowed as before.
 */
function useOverlayChannel<T extends { bpmnElementId: string }>(
  canvasRef: React.RefObject<CanvasHandle | null>,
  ready: boolean,
  type: string,
  data: readonly T[] | undefined,
  build: (
    item: T,
  ) => { html: HTMLElement; position: Record<string, number> } | null,
): void {
  const buildRef = useRef(build);
  // [Wave 7a · OP-080] The ref is updated in an EFFECT, no longer during
  // render. A write during render takes effect even when React discards the
  // render again (transitions, Suspense, double rendering in Strict Mode) —
  // the channel would then have worked with a `build` that was never
  // committed. This effect stands BEFORE the channel effect and runs in every
  // commit; the channel therefore always reads `buildRef.current` from the
  // same commit.
  useEffect(() => {
    buildRef.current = build;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return;
    let overlays: OverlayService;
    try {
      overlays = canvas.get<OverlayService>("overlays");
    } catch {
      return;
    }
    try {
      overlays.remove({ type });
    } catch {
      /* no overlays of this type yet */
    }
    for (const item of data ?? []) {
      try {
        const built = buildRef.current(item);
        if (!built) continue;
        overlays.add(item.bpmnElementId, type, {
          position: built.position,
          html: built.html,
        });
      } catch {
        // Element does not exist in the diagram — silently skipped as
        // before: overlay data and diagram can drift apart.
      }
    }
  }, [canvasRef, ready, type, data]);
}

export type { RiskOverlayData };
