/**
 * The planes of a BPMN document — and the way between them.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-018] `buildScene` has always accepted a
 * `diagramIndex` and can draw any `BPMNPlane`; what was missing was the
 * question before that: **which** plane belongs to which element, and how do
 * you get from one to the other. Without this file the answer was
 * "plane 0, always" — measured on `test/corpus/synth-nested-subprocesses.bpmn`:
 * 2 planes; 3 shapes and 2 edges of the first were drawn, the 4 shapes and
 * 3 edges of the second could not be reached by any control.
 *
 * **What BPMN DI prescribes here.** A collapsed sub-process
 * (`isExpanded="false"` on its `BPMNShape`) may have its **own**
 * `BPMNDiagram`/`BPMNPlane` whose `bpmnElement` is the sub-process itself.
 * That is the drill-down every third-party tool offers. The mapping is thus
 * purely data-driven: `plane.bpmnElement === subProcess` — nothing is
 * guessed.
 *
 * **Why a file of its own and not `scene.ts`.** `scene.ts` answers "what does
 * *one* plane look like"; this file answers "which planes exist and how do
 * they relate". The drawing layer never needs the second question —
 * `BpmnCanvas` and the interaction layer do.
 */

import type { ModdleElement } from "./types";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";

/** A drawable plane of the document. */
export interface PlaneInfo {
  /** Position in `definitions.diagrams` — the argument of `buildScene`. */
  readonly index: number;
  readonly diagramId: string | undefined;
  readonly planeId: string | undefined;
  /** `bpmnElement` of the plane: the process, the collaboration, the sub-process. */
  readonly rootId: string | undefined;
  readonly rootType: string | undefined;
  readonly rootName: string | undefined;
  /**
   * Index of the plane in which this element appears as a shape, or
   * `undefined` for the top-level plane. This is the edge of the plane tree.
   */
  readonly parentIndex: number | undefined;
}

function asElement(value: unknown): ModdleElement | undefined {
  if (
    value !== null &&
    typeof value === "object" &&
    "$type" in (value as object)
  ) {
    return value as ModdleElement;
  }
  return undefined;
}

function asElements(value: unknown): ModdleElement[] {
  if (!Array.isArray(value)) return [];
  const out: ModdleElement[] = [];
  for (const entry of value) {
    const element = asElement(entry);
    if (element) out.push(element);
  }
  return out;
}

/**
 * All planes of the document, in document order.
 *
 * A `BPMNDiagram` without a `BPMNPlane` is skipped — it is not drawable, and
 * `buildScene` already says so. The indices nevertheless stay those of the
 * `diagrams` array, because exactly those are passed to `buildScene`: a count
 * of our own would be a second truth about the same list.
 */
export function planesOf(definitions: ModdleElement): readonly PlaneInfo[] {
  const diagrams = asElements(definitions["diagrams"]);
  const raw: Array<{
    index: number;
    diagram: ModdleElement;
    plane: ModdleElement;
    rootBo: ModdleElement | undefined;
  }> = [];

  for (let index = 0; index < diagrams.length; index += 1) {
    const diagram = diagrams[index];
    if (!diagram) continue;
    const plane = asElement(diagram["plane"]);
    if (!plane) continue;
    raw.push({
      index,
      diagram,
      plane,
      rootBo: asElement(plane["bpmnElement"]),
    });
  }

  // Which plane shows which shape? Only then can `parentIndex` be
  // determined — a sub-process on plane 1 can have its own plane 2, and the
  // order in the document says nothing about that.
  const shownIn = new Map<ModdleElement, number>();
  for (const entry of raw) {
    for (const di of asElements(entry.plane["planeElement"])) {
      if (di.$type !== "bpmndi:BPMNShape") continue;
      const bo = asElement(di["bpmnElement"]);
      if (bo && !shownIn.has(bo)) shownIn.set(bo, entry.index);
    }
  }

  return raw.map((entry) => ({
    index: entry.index,
    diagramId:
      typeof entry.diagram.id === "string" ? entry.diagram.id : undefined,
    planeId: typeof entry.plane.id === "string" ? entry.plane.id : undefined,
    rootId: typeof entry.rootBo?.id === "string" ? entry.rootBo.id : undefined,
    rootType: entry.rootBo?.$type,
    rootName:
      typeof entry.rootBo?.["name"] === "string" && entry.rootBo["name"] !== ""
        ? (entry.rootBo["name"] as string)
        : undefined,
    parentIndex: entry.rootBo ? shownIn.get(entry.rootBo) : undefined,
  }));
}

/**
 * The plane hidden behind this element — or `undefined`.
 *
 * Deliberately via the element **ID** and not via the moddle object: the
 * interaction layer holds a `diagram-js` shape whose `businessObject` may be
 * a different object after a re-import. The ID survives both.
 */
export function planeIndexFor(
  definitions: ModdleElement,
  elementId: string,
): number | undefined {
  for (const plane of planesOf(definitions)) {
    if (plane.rootId === elementId) return plane.index;
  }
  return undefined;
}

/**
 * The path from the top-level plane down to `index`, as a breadcrumb.
 *
 * Ends at the first plane without a `parentIndex`. A cycle in the document
 * (plane A shows B, B shows A — this happens with generated files) is broken
 * off instead of being followed endlessly.
 */
export function planePath(
  definitions: ModdleElement,
  index: number,
): readonly PlaneInfo[] {
  const planes = planesOf(definitions);
  const byIndex = new Map(planes.map((plane) => [plane.index, plane]));
  const path: PlaneInfo[] = [];
  const seen = new Set<number>();

  let cursor: number | undefined = index;
  while (cursor !== undefined && !seen.has(cursor)) {
    seen.add(cursor);
    const plane: PlaneInfo | undefined = byIndex.get(cursor);
    if (!plane) break;
    path.unshift(plane);
    cursor = plane.parentIndex;
  }
  return path;
}

/**
 * Display name of a plane.
 *
 * `name` before `id` before type — the same precedence as in the text
 * alternative, and for the same reason: a diagram without a name should still
 * yield a sentence that a screen reader can read out.
 */
export function planeLabel(
  plane: PlaneInfo,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return (
    plane.rootName ??
    plane.rootId ??
    plane.rootType ??
    text.t("draw.planes.fallback")
  );
}
