/// <reference lib="dom" />

/**
 * Structural types for the drawing layer.
 *
 * Deliberately *structural* and not imported from `bpmn-moddle`: the model
 * layer (`src/model`) supplies moddle objects, but the drawing layer only needs
 * `$type` and a few attributes from them. This keeps `draw/` testable and
 * usable on the server without a dependency on the model layer.
 */

/** An object from the moddle tree (`bpmn:Task`, `bpmndi:BPMNShape`, …). */
export interface ModdleElement {
  readonly $type: string;
  readonly id?: string;
  readonly name?: string;
  readonly [key: string]: unknown;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A drawable node. Compatible with `diagram-js`' `ShapeLike`, but with the
 * BPMN fields the renderer relies on.
 */
export interface BpmnShape extends Bounds {
  readonly id: string;
  /** `bpmn:Task`, `bpmn:StartEvent`, … or the pseudo-type `label`. */
  readonly type: string;
  readonly businessObject: ModdleElement;
  /** The associated `bpmndi:BPMNShape`, if present. */
  readonly di?: ModdleElement;
  /** Only when `type === "label"`: the labelled element. */
  readonly labelTarget?: BpmnShape | BpmnConnection;
  /** Pool/lane are drawn as frames (fill lets clicks through). */
  readonly isFrame?: boolean;
  readonly hidden?: boolean;
}

export interface BpmnConnection {
  readonly id: string;
  readonly type: string;
  readonly waypoints: readonly Point[];
  readonly businessObject: ModdleElement;
  readonly di?: ModdleElement;
  readonly source?: BpmnShape;
  readonly target?: BpmnShape;
  readonly hidden?: boolean;
}

export type BpmnElement = BpmnShape | BpmnConnection;

export function isConnection(element: BpmnElement): element is BpmnConnection {
  return Array.isArray((element as BpmnConnection).waypoints);
}

/** Options the renderer accepts at bootstrap. */
export interface BpmnRendererConfig {
  /** Font family for all labels. */
  readonly fontFamily?: string;
  /** Base font size in px. */
  readonly fontSize?: number;
  /** Additionally writes `role`/`aria-label` onto the visuals (default: on). */
  readonly accessible?: boolean;
  /** Contrast variant — `more` does without fills. */
  readonly contrast?: "normal" | "more";
}
