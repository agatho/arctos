/**
 * External labels (item 7 of the brief).
 *
 * Events, gateways and data objects carry their name **outside** the shape,
 * edges in the middle. In the model this is not an element of its own: there
 * is only `bo.name` and optionally `BPMNShape/BPMNEdge → label → bounds`. In
 * `diagram-js`, on the other hand, it is a shape of its own with
 * `labelTarget`, so that it can be grabbed, moved and deleted together with
 * the element.
 *
 * The measurement in the renderer strand produced a hard finding on this: the
 * corpus shows that foreign tools maintain `BPMNLabel/bounds` unreliably.
 * Hence the rule of this file — **read robustly, write cleanly**: if the box
 * is missing, one is computed; if it is there, it is respected; as soon as
 * the user touches the label, it is written.
 */

import type { BpmnFactory } from "./BpmnFactory";
import { boundsOf, labelBoundsOf } from "./di";
import type {
  Bounds,
  BpmnConnection,
  BpmnElement,
  BpmnShape,
  ModdleElement,
  Point,
} from "./types";
import { boOf, is, isAny, isConnectionElement, isModdleElement } from "./util";

export const DEFAULT_LABEL_WIDTH = 90;
export const DEFAULT_LABEL_HEIGHT = 20;
/** Gap between shape and label. */
export const LABEL_GAP = 7;

/** Does this type carry its label outside the shape? */
export function hasExternalLabel(bo: ModdleElement | undefined): boolean {
  return (
    isAny(bo, [
      "bpmn:Event",
      "bpmn:Gateway",
      "bpmn:DataObjectReference",
      "bpmn:DataStoreReference",
      "bpmn:SequenceFlow",
      "bpmn:MessageFlow",
      "bpmn:Group",
    ]) && !is(bo, "bpmn:TextAnnotation")
  );
}

export function labelText(bo: ModdleElement | undefined): string {
  if (!bo) return "";
  if (is(bo, "bpmn:TextAnnotation")) {
    return typeof bo["text"] === "string" ? bo["text"] : "";
  }
  if (is(bo, "bpmn:Group")) {
    const category = bo["categoryValueRef"];
    if (isModdleElement(category) && typeof category["value"] === "string") {
      return category["value"];
    }
    return "";
  }
  return typeof bo["name"] === "string" ? bo["name"] : "";
}

function midOfWaypoints(waypoints: readonly Point[]): Point {
  if (waypoints.length === 0) return { x: 0, y: 0 };
  if (waypoints.length === 2) {
    const [a, b] = waypoints;
    if (a && b) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  const index = Math.floor(waypoints.length / 2);
  return waypoints[index] ?? waypoints[0] ?? { x: 0, y: 0 };
}

/**
 * Where an element's label belongs when nothing else is known: below the
 * shape, centred; on an edge, above its midpoint.
 */
export function defaultLabelBounds(element: BpmnElement): Bounds {
  if (isConnectionElement(element)) {
    const mid = midOfWaypoints(element.waypoints);
    return {
      x: mid.x - DEFAULT_LABEL_WIDTH / 2,
      y: mid.y - DEFAULT_LABEL_HEIGHT - LABEL_GAP / 2,
      width: DEFAULT_LABEL_WIDTH,
      height: DEFAULT_LABEL_HEIGHT,
    };
  }
  const shape = element as BpmnShape;
  return {
    x: shape.x + shape.width / 2 - DEFAULT_LABEL_WIDTH / 2,
    y: shape.y + shape.height + LABEL_GAP,
    width: DEFAULT_LABEL_WIDTH,
    height: DEFAULT_LABEL_HEIGHT,
  };
}

/**
 * The label box from the DI, otherwise the computed one.
 *
 * The order is deliberate: an existing box from a foreign tool is **never**
 * overwritten, only completed. Otherwise merely opening a foreign file would
 * move every label and produce a diff across the whole diagram.
 */
export function externalLabelBounds(
  element: BpmnElement,
  di: ModdleElement | undefined,
): Bounds {
  const stored = di ? labelBoundsOf(di) : undefined;
  if (stored && stored.width > 0 && stored.height > 0) return stored;

  const fallback = defaultLabelBounds(element);
  // A box **without dimensions** occurs in the corpus: `dc:Bounds` with x and
  // y but without width/height. `boundsOf` returns nothing for it, because it
  // requires all four values. The position is still the author's choice and
  // is taken over; only the dimensions are filled in.
  const partial = di ? partialLabelPosition(di) : undefined;
  if (partial) {
    return {
      x: partial.x ?? fallback.x,
      y: partial.y ?? fallback.y,
      width: fallback.width,
      height: fallback.height,
    };
  }
  return fallback;
}

/** x/y of a `BPMNLabel` box, even if width/height are missing. */
function partialLabelPosition(
  di: ModdleElement,
): { x?: number; y?: number } | undefined {
  const label = di["label"];
  if (!isModdleElement(label)) return undefined;
  const bounds = label["bounds"];
  if (!isModdleElement(bounds)) return undefined;
  const x = Number(bounds["x"]);
  const y = Number(bounds["y"]);
  return {
    ...(Number.isFinite(x) ? { x } : {}),
    ...(Number.isFinite(y) ? { y } : {}),
  };
}

/**
 * Writes the label box back into the DI and returns the way back.
 * Called when the user moves the label or the element moves with it.
 */
export function writeLabelBounds(
  factory: BpmnFactory,
  di: ModdleElement,
  bounds: Bounds,
): () => void {
  const existing = di["label"];
  if (isModdleElement(existing)) {
    const inner = existing["bounds"];
    if (isModdleElement(inner)) {
      return factory.setBounds(existing, bounds);
    }
    const previous = existing["bounds"];
    existing["bounds"] = factory.createBounds(bounds, existing);
    return () => {
      existing["bounds"] = previous;
    };
  }
  const created = factory.createDiLabel(bounds, di);
  di["label"] = created;
  return () => {
    delete di["label"];
  };
}

/** Removes the label box from the DI (label deleted). */
export function clearLabelBounds(di: ModdleElement): () => void {
  const previous = di["label"];
  if (previous === undefined) return () => undefined;
  delete di["label"];
  return () => {
    di["label"] = previous;
  };
}

/**
 * Should a label shape exist for this element?
 * Only for non-empty text — an empty label is not an element but nothing.
 * (Unlike in `bpmn-js`, where empty labels live on as invisible shapes and
 * leave ghost boxes behind on export.)
 */
export function needsLabelShape(element: BpmnElement): boolean {
  const bo = boOf(element);
  return hasExternalLabel(bo) && labelText(bo).trim() !== "";
}

/** The displacement a label follows when its target is moved. */
export function labelDelta(
  oldBounds: Bounds | undefined,
  newBounds: Bounds | undefined,
): Point {
  if (!oldBounds || !newBounds) return { x: 0, y: 0 };
  return {
    x: newBounds.x + newBounds.width / 2 - (oldBounds.x + oldBounds.width / 2),
    y:
      newBounds.y + newBounds.height / 2 - (oldBounds.y + oldBounds.height / 2),
  };
}

/** Bounds of a DI entry — for the delta computation when moving along. */
export function diBounds(di: ModdleElement | undefined): Bounds | undefined {
  return di ? boundsOf(di) : undefined;
}

/** Label shapes of an element. */
export function labelsOf(element: BpmnElement): BpmnShape[] {
  return Array.isArray(element.labels) ? element.labels : [];
}

/** The midpoint at which a new label for an edge sits. */
export function connectionLabelPosition(connection: BpmnConnection): Point {
  return midOfWaypoints(connection.waypoints);
}
