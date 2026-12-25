import {
  isActivity,
  isDataElement,
  isEvent,
  isGateway,
  isSubProcess,
  isSupportedConnectionType,
} from "./semantic";
import type {
  Bounds,
  BpmnConnection,
  BpmnShape,
  ModdleElement,
  Point,
} from "./types";

/**
 * Translates a `bpmn-moddle` tree including its BPMN DI into a flat, drawn
 * scene.
 *
 * This is the job that `bpmn-moddle` explicitly does *not* take on
 * (inventory 4.3, item 1): DI shapes and semantic elements are linked via
 * `bpmnElement`, edges get a source and target, external labels become
 * `label` shapes of their own.
 *
 * Deliberate simplifications for the spike (noted in the measurement log):
 * - only the first `BPMNDiagram` plane is drawn (no drill-down)
 * - coordinates are treated as absolute, as BPMN DI prescribes
 */

export interface Scene {
  /** Nodes in paint order (frames first, foreground last). */
  readonly shapes: readonly BpmnShape[];
  readonly connections: readonly BpmnConnection[];
  /** External labels; drawn last. */
  readonly labels: readonly BpmnShape[];
  readonly bounds: Bounds;
  readonly warnings: readonly string[];
  /** The root element of the plane (`bpmn:Process` or `bpmn:Collaboration`). */
  readonly root: ModdleElement | undefined;
}

interface MutableScene {
  shapes: BpmnShape[];
  connections: BpmnConnection[];
  labels: BpmnShape[];
  warnings: string[];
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
  if (!Array.isArray(value)) {
    return [];
  }
  const out: ModdleElement[] = [];
  for (const entry of value) {
    const element = asElement(entry);
    if (element) {
      out.push(element);
    }
  }
  return out;
}

function readBounds(value: unknown): Bounds | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const x = Number(raw["x"] ?? 0);
  const y = Number(raw["y"] ?? 0);
  const width = Number(raw["width"]);
  const height = Number(raw["height"]);
  if (![x, y, width, height].every((n) => Number.isFinite(n))) {
    return undefined;
  }
  return { x, y, width, height };
}

function readWaypoints(value: unknown): Point[] {
  const points: Point[] = [];
  for (const entry of asElements(value)) {
    const x = Number(entry["x"]);
    const y = Number(entry["y"]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      points.push({ x, y });
    }
  }
  return points;
}

/** Which element types carry their label outside the shape? */
function hasExternalLabel(type: string): boolean {
  return isEvent(type) || isGateway(type) || isDataElement(type);
}

/**
 * Builds the scene from `definitions`.
 *
 * @param definitions Root from `importXml(xml).definitions`.
 * @param diagramIndex Which `BPMNDiagram` plane to draw.
 */
export function buildScene(
  definitions: ModdleElement,
  diagramIndex = 0,
): Scene {
  const state: MutableScene = {
    shapes: [],
    connections: [],
    labels: [],
    warnings: [],
  };

  const diagrams = asElements(definitions["diagrams"]);
  const diagram = diagrams[diagramIndex];
  if (!diagram) {
    return {
      ...state,
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      root: undefined,
    };
  }
  if (diagrams.length > 1) {
    state.warnings.push(
      `Definitions contain ${String(diagrams.length)} diagrams; drawing no. ${String(
        diagramIndex + 1,
      )}.`,
    );
  }

  const plane = asElement(diagram["plane"]);
  if (!plane) {
    state.warnings.push("BPMNDiagram without BPMNPlane — nothing to draw.");
    return {
      ...state,
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      root: undefined,
    };
  }

  const root = asElement(plane["bpmnElement"]);
  const planeElements = asElements(plane["planeElement"]);

  const shapesById = new Map<string, BpmnShape>();
  const pendingLabels: Array<{ bounds: Bounds; targetId: string }> = [];
  const edges: Array<{
    di: ModdleElement;
    bo: ModdleElement;
    waypoints: Point[];
  }> = [];

  for (const di of planeElements) {
    if (di.$type === "bpmndi:BPMNShape") {
      const bo = asElement(di["bpmnElement"]);
      if (!bo) {
        state.warnings.push("BPMNShape without bpmnElement — skipped.");
        continue;
      }
      const bounds = readBounds(di["bounds"]);
      if (!bounds) {
        state.warnings.push(
          `BPMNShape for ${bo.id ?? "?"} without valid bounds — skipped.`,
        );
        continue;
      }
      if (bounds.width <= 0 || bounds.height <= 0) {
        state.warnings.push(
          `BPMNShape for ${bo.id ?? "?"} has zero area (${String(bounds.width)}×${String(
            bounds.height,
          )}) — skipped.`,
        );
        continue;
      }
      const id = bo.id ?? `shape-${String(shapesById.size)}`;
      const shape: BpmnShape = {
        id,
        type: bo.$type,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        businessObject: bo,
        di,
        isFrame: bo.$type === "bpmn:Participant" || bo.$type === "bpmn:Lane",
      };
      shapesById.set(id, shape);
      state.shapes.push(shape);

      if (
        hasExternalLabel(bo.$type) &&
        typeof bo.name === "string" &&
        bo.name !== ""
      ) {
        // The DI label box is optional; if it is missing, a default box is
        // spanned below the element. Without this case half of the existing
        // corpus would stay unlabelled — the generators (Excel import, AI) do
        // not write `BPMNLabel`.
        const labelBounds = readBounds(asElement(di["label"])?.["bounds"]) ?? {
          x: bounds.x + bounds.width / 2 - 45,
          y: bounds.y + bounds.height + 4,
          width: 90,
          height: 28,
        };
        pendingLabels.push({ bounds: labelBounds, targetId: id });
      }
      continue;
    }

    if (di.$type === "bpmndi:BPMNEdge") {
      const bo = asElement(di["bpmnElement"]);
      if (!bo) {
        state.warnings.push("BPMNEdge without bpmnElement — skipped.");
        continue;
      }
      const waypoints = readWaypoints(di["waypoint"]);
      if (waypoints.length < 2) {
        state.warnings.push(
          `BPMNEdge for ${bo.id ?? "?"} has < 2 waypoints — skipped.`,
        );
        continue;
      }
      edges.push({ di, bo, waypoints });
      continue;
    }
  }

  for (const edge of edges) {
    const bo = edge.bo;
    const id = bo.id ?? `edge-${String(state.connections.length)}`;
    const sourceId = refId(bo["sourceRef"]);
    const targetId = refId(bo["targetRef"]);
    const connection: BpmnConnection = {
      id,
      type: isSupportedConnectionType(bo.$type) ? bo.$type : bo.$type,
      waypoints: edge.waypoints,
      businessObject: bo,
      di: edge.di,
      source: sourceId ? shapesById.get(sourceId) : undefined,
      target: targetId ? shapesById.get(targetId) : undefined,
    };
    state.connections.push(connection);

    const labelBounds = readBounds(asElement(edge.di["label"])?.["bounds"]);
    if (labelBounds && typeof bo.name === "string" && bo.name) {
      state.labels.push({
        id: `${id}_label`,
        type: "label",
        x: labelBounds.x,
        y: labelBounds.y,
        width: Math.max(labelBounds.width, 1),
        height: Math.max(labelBounds.height, 1),
        businessObject: bo,
        labelTarget: connection,
      });
    }
  }

  for (const pending of pendingLabels) {
    const target = shapesById.get(pending.targetId);
    if (!target) {
      continue;
    }
    state.labels.push({
      id: `${pending.targetId}_label`,
      type: "label",
      x: pending.bounds.x,
      y: pending.bounds.y,
      width: Math.max(pending.bounds.width, 1),
      height: Math.max(pending.bounds.height, 1),
      businessObject: target.businessObject,
      labelTarget: target,
    });
  }

  state.shapes.sort(compareShapes);

  return {
    shapes: state.shapes,
    connections: state.connections,
    labels: state.labels,
    warnings: state.warnings,
    bounds: sceneBounds(state),
    root,
  };
}

function refId(value: unknown): string | undefined {
  const element = asElement(value);
  if (element?.id) {
    return element.id;
  }
  return typeof value === "string" ? value : undefined;
}

/**
 * Paint order: pools and lanes form the background, then groups, expanded
 * sub-processes, and finally the actual nodes. Within one level the larger
 * area comes first so that smaller elements stay visible.
 */
function compareShapes(a: BpmnShape, b: BpmnShape): number {
  const rankDiff = paintRank(a) - paintRank(b);
  if (rankDiff !== 0) {
    return rankDiff;
  }
  return b.width * b.height - a.width * a.height;
}

function paintRank(shape: BpmnShape): number {
  if (shape.type === "bpmn:Participant") {
    return 0;
  }
  if (shape.type === "bpmn:Lane") {
    return 1;
  }
  if (shape.type === "bpmn:Group") {
    return 2;
  }
  if (isSubProcess(shape.type)) {
    return 3;
  }
  if (isActivity(shape.type)) {
    return 4;
  }
  return 5;
}

function sceneBounds(state: MutableScene): Bounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const include = (x: number, y: number): void => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };

  for (const shape of [...state.shapes, ...state.labels]) {
    include(shape.x, shape.y);
    include(shape.x + shape.width, shape.y + shape.height);
  }
  for (const connection of state.connections) {
    for (const point of connection.waypoints) {
      include(point.x, point.y);
    }
  }

  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
