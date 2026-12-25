/**
 * Types of the modelling layer.
 *
 * The layer keeps **three trees** in sync (plan §2.3.1):
 *
 *   1. the *semantic* model — `bpmn:Process/flowElements`, `sourceRef`,
 *      `incoming`/`outgoing`, `flowNodeRef`, `attachedToRef`;
 *   2. the *DI* — `bpmndi:BPMNPlane` with `BPMNShape`/`BPMNEdge` and their
 *      `bpmnElement` back references;
 *   3. the *graphical* model of `diagram-js` — `elementRegistry`, bounds,
 *      waypoints, `parent`/`children`, `host`/`attachers`.
 *
 * The types here are deliberately kept **structural** and not imported from
 * `diagram-js`: the runtime objects come from there, but every function of
 * this layer should also be testable against a hand-built test object. Where
 * `diagram-js` provides real classes, the types here are a superset —
 * assignment in both directions is intended.
 */

import type { ModdleElement } from "bpmn-moddle";

export type { ModdleElement };

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Fields shared by all graphical elements. */
export interface BpmnElementBase {
  id: string;
  /** `bpmn:Task`, `bpmn:SequenceFlow`, `label`, … */
  type?: string;
  /** The semantic counterpart. Mandatory — tree 1 ↔ tree 3. */
  businessObject: ModdleElement;
  /** The associated `bpmndi:BPMNShape` / `bpmndi:BPMNEdge`. Tree 2 ↔ tree 3. */
  di?: ModdleElement;
  parent?: BpmnParent | undefined;
  incoming: BpmnConnection[];
  outgoing: BpmnConnection[];
  labels: BpmnShape[];
  label?: BpmnShape | undefined;
  [key: string]: unknown;
}

export interface BpmnShape extends BpmnElementBase, Bounds {
  children: BpmnElement[];
  attachers: BpmnShape[];
  host?: BpmnShape | undefined;
  /** Only set on label shapes. */
  labelTarget?: BpmnElement | undefined;
  isFrame?: boolean | undefined;
  collapsed?: boolean | undefined;
  hidden?: boolean | undefined;
}

export interface BpmnConnection extends BpmnElementBase {
  waypoints: Point[];
  source?: BpmnElement | undefined;
  target?: BpmnElement | undefined;
}

export interface BpmnRoot extends BpmnElementBase {
  children: BpmnElement[];
  isImplicit?: boolean | undefined;
}

export type BpmnParent = BpmnShape | BpmnRoot;
export type BpmnElement = BpmnShape | BpmnConnection | BpmnRoot;

export function isConnectionElement(
  element: BpmnElement | undefined,
): element is BpmnConnection {
  return (
    element !== undefined &&
    Array.isArray((element as BpmnConnection).waypoints)
  );
}

export function isShapeElement(
  element: BpmnElement | undefined,
): element is BpmnShape {
  return (
    element !== undefined &&
    !isConnectionElement(element) &&
    typeof (element as BpmnShape).width === "number"
  );
}

export function isLabelElement(element: BpmnElement | undefined): boolean {
  return (
    element !== undefined &&
    (element as BpmnShape).labelTarget !== undefined &&
    (element as BpmnShape).labelTarget !== null
  );
}

/** What the layer needs from `elementRegistry` — nothing more. */
export interface ElementRegistryLike {
  get(id: string): unknown;
  getAll(): unknown[];
}

/** What the layer needs from `canvas`. */
export interface CanvasLike {
  getRootElement(): unknown;
  getRootElements?: () => unknown[];
}

/** Hints that `diagram-js` passes through the commands. */
export interface ModelingHints {
  [key: string]: unknown;
}
