/**
 * Maintenance of the DI tree (tree 2).
 *
 * The plan states explicitly in §2.3.1: "a `BPMNShape` that sits in the
 * correct order in the `BPMNPlane` (`di-ordering`) — otherwise other tools
 * render incorrectly." The rule implemented here is:
 * **all `BPMNShape`s before all `BPMNEdge`s**, and within the shapes the
 * order of insertion. It is deliberately simple and stable, because
 * idempotence (Z-B) matters more than an elaborate sort order: the same
 * sequence of operations must produce the same file twice.
 */

import type { ModdleElement, Point } from "./types";
import { asArray, is, isModdleElement } from "./util";

export function diagramsOf(definitions: ModdleElement): ModdleElement[] {
  return asArray(definitions["diagrams"]);
}

export function planeOfDiagram(
  diagram: ModdleElement,
): ModdleElement | undefined {
  const plane = diagram["plane"];
  return isModdleElement(plane) ? plane : undefined;
}

/** All planes of the document, in document order. */
export function planesOf(definitions: ModdleElement): ModdleElement[] {
  return diagramsOf(definitions)
    .map(planeOfDiagram)
    .filter((p): p is ModdleElement => p !== undefined);
}

/** The plane that has `bo` as its root (`BPMNPlane/@bpmnElement`). */
export function planeFor(
  definitions: ModdleElement,
  bo: ModdleElement,
): ModdleElement | undefined {
  return planesOf(definitions).find((plane) => plane["bpmnElement"] === bo);
}

export function planeElementsOf(plane: ModdleElement): ModdleElement[] {
  return asArray(plane["planeElement"]);
}

/** Index `semantic element → DI entry` across all planes. */
export function buildDiIndex(
  definitions: ModdleElement,
): Map<ModdleElement, ModdleElement> {
  const out = new Map<ModdleElement, ModdleElement>();
  for (const plane of planesOf(definitions)) {
    for (const di of planeElementsOf(plane)) {
      const ref = di["bpmnElement"];
      if (isModdleElement(ref)) out.set(ref, di);
    }
  }
  return out;
}

/** The plane a DI entry sits in. */
export function planeOfDi(
  definitions: ModdleElement,
  di: ModdleElement,
): ModdleElement | undefined {
  return planesOf(definitions).find((plane) =>
    planeElementsOf(plane).includes(di),
  );
}

/**
 * Inserts a DI entry into the plane — shapes before edges — and returns the
 * exact way back (position **and** `$parent`).
 */
export function addDi(plane: ModdleElement, di: ModdleElement): () => void {
  const existing = plane["planeElement"];
  const list: unknown[] = Array.isArray(existing) ? existing : [];
  if (!Array.isArray(existing)) plane["planeElement"] = list;

  if (list.includes(di)) return () => undefined;

  let at = list.length;
  if (di.$type === "bpmndi:BPMNShape") {
    const firstEdge = list.findIndex(
      (entry) => isModdleElement(entry) && entry.$type === "bpmndi:BPMNEdge",
    );
    if (firstEdge !== -1) at = firstEdge;
  }
  list.splice(at, 0, di);
  const previousParent = di["$parent"];
  di["$parent"] = plane;

  return () => {
    const index = list.indexOf(di);
    if (index !== -1) list.splice(index, 1);
    di["$parent"] = previousParent;
  };
}

export function removeDi(plane: ModdleElement, di: ModdleElement): () => void {
  const list = plane["planeElement"];
  if (!Array.isArray(list)) return () => undefined;
  const index = list.indexOf(di);
  if (index === -1) return () => undefined;
  list.splice(index, 1);
  const previousParent = di["$parent"];
  di["$parent"] = undefined;
  return () => {
    list.splice(Math.min(index, list.length), 0, di);
    di["$parent"] = previousParent;
  };
}

export function waypointsOf(di: ModdleElement): Point[] {
  return asArray(di["waypoint"])
    .map((w) => ({ x: Number(w["x"]), y: Number(w["y"]) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

export function boundsOf(
  di: ModdleElement,
): { x: number; y: number; width: number; height: number } | undefined {
  const bounds = di["bounds"];
  if (!isModdleElement(bounds)) return undefined;
  const x = Number(bounds["x"]);
  const y = Number(bounds["y"]);
  const width = Number(bounds["width"]);
  const height = Number(bounds["height"]);
  if (![x, y, width, height].every((n) => Number.isFinite(n))) return undefined;
  return { x, y, width, height };
}

/** Bounds of the `BPMNLabel` of a DI entry, if present. */
export function labelBoundsOf(
  di: ModdleElement,
): { x: number; y: number; width: number; height: number } | undefined {
  const label = di["label"];
  if (!isModdleElement(label)) return undefined;
  return boundsOf(label);
}

/** Does this DI element carry a collapsed representation? */
export function isCollapsedDi(di: ModdleElement | undefined): boolean {
  if (!di) return false;
  return di["isExpanded"] === false;
}

/** Pool/lane orientation; the BPMN default is horizontal. */
export function isHorizontalDi(di: ModdleElement | undefined): boolean {
  if (!di) return true;
  return di["isHorizontal"] !== false;
}

/** The `bpmn:Participant`/`bpmn:Process` of a plane. */
export function rootBoOfPlane(plane: ModdleElement): ModdleElement | undefined {
  const bo = plane["bpmnElement"];
  return isModdleElement(bo) ? bo : undefined;
}

export function isDiagramRootBo(bo: ModdleElement): boolean {
  return is(bo, "bpmn:Process") || is(bo, "bpmn:Collaboration");
}
