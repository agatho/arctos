/**
 * Presentation tokens of the BPMN shape language.
 *
 * All stroke widths and sizes come from the BPMN 2.0 notation (OMG
 * formal/2013-12-09, chapter 10 "BPMN Notation and Diagrams"), not from a
 * third-party implementation:
 *
 * - Activity: rectangle with rounded corners, *thin* border
 * - CallActivity: activity rectangle with a *thick* border
 * - Transaction: double thin border
 * - Start event: circle, thin border
 * - Intermediate event: double circle, thin borders
 * - End event: circle, *thick* border
 * - Event sub-process start / non-interrupting event: dashed
 * - Gateway: diamond, thin border
 */

export const STROKE_THIN = 2;
export const STROKE_THICK = 4;
/** Outline of the symbols inside events/gateways. */
export const STROKE_SYMBOL = 1.5;

/** Canonical default sizes (BPMN DI usually supplies exactly these). */
export const SIZE = {
  event: { width: 36, height: 36 },
  gateway: { width: 50, height: 50 },
  task: { width: 100, height: 80 },
  subProcessExpanded: { width: 350, height: 200 },
  dataObject: { width: 36, height: 50 },
  dataStore: { width: 50, height: 50 },
  participant: { width: 600, height: 250 },
  lane: { width: 570, height: 120 },
  textAnnotation: { width: 100, height: 30 },
  group: { width: 300, height: 300 },
} as const;

/** Height of the header bar of pools and lanes. */
export const LANE_HEADER = 30;
/** Corner radius of activity rectangles. */
export const ACTIVITY_RADIUS = 10;
/** Inner padding of labels. */
export const LABEL_PADDING = 5;

export interface Palette {
  readonly stroke: string;
  readonly fill: string;
  readonly text: string;
  readonly canvas: string;
  /** Fill of throwing event symbols. */
  readonly symbolSolid: string;
  /** Fill of catching event symbols. */
  readonly symbolHollow: string;
  readonly groupStroke: string;
  readonly laneFill: string;
}

export const DEFAULT_PALETTE: Palette = {
  stroke: "#12181f",
  fill: "#ffffff",
  text: "#12181f",
  canvas: "#ffffff",
  symbolSolid: "#12181f",
  symbolHollow: "#ffffff",
  groupStroke: "#5b6673",
  laneFill: "#ffffff",
};

/**
 * Variant for `prefers-contrast: more` (§4.4 rule 7): no fills, outlines
 * only. The shape language stays identical so that the elements carry the
 * same features in both variants.
 */
export const HIGH_CONTRAST_PALETTE: Palette = {
  stroke: "#000000",
  fill: "#ffffff",
  text: "#000000",
  canvas: "#ffffff",
  symbolSolid: "#000000",
  symbolHollow: "#ffffff",
  groupStroke: "#000000",
  laneFill: "#ffffff",
};

export const DEFAULT_FONT_FAMILY =
  'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", sans-serif';
export const DEFAULT_FONT_SIZE = 12;
export const LINE_HEIGHT_FACTOR = 1.2;

/** Dash pattern for dashed borders (non-interrupting events). */
export const DASH_EVENT = "6,4";
/** Dash pattern for associations and text annotations. */
export const DASH_ASSOCIATION = "0.5,5";
/** Dash pattern for message flows. */
export const DASH_MESSAGE_FLOW = "10,7";
/** Dash pattern for groups. */
export const DASH_GROUP = "10,6,0.5,6";
