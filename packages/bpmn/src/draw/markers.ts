/// <reference lib="dom" />

import { svgAppend, svgAttr, svgCreate, SVG_NS } from "./svg";

/**
 * Arrowheads and edge ends as `<marker>` in the `<defs>` of the owning SVG.
 *
 * BPMN distinguishes four edge ends (BPMN 2.0, table 10.5 / 10.7):
 * - Sequence flow: filled arrowhead
 * - Message flow: open arrowhead, an unfilled circle at the start
 * - Association / data association: open, thin arrowhead
 * - Conditional sequence flow: unfilled diamond at the start
 * - Default sequence flow: slash at the start
 *
 * Marker IDs are assigned per SVG document so that several diagrams on one
 * page do not overwrite each other.
 */

export type MarkerKind =
  | "sequenceflow-end"
  | "messageflow-start"
  | "messageflow-end"
  | "association-end"
  | "conditional-flow-start"
  | "default-flow-start";

interface MarkerSpec {
  readonly viewBox: string;
  readonly refX: number;
  readonly refY: number;
  readonly width: number;
  readonly height: number;
  readonly draw: (colors: MarkerColors) => SVGElement;
}

export interface MarkerColors {
  readonly stroke: string;
  readonly fill: string;
}

const SPECS: Readonly<Record<MarkerKind, MarkerSpec>> = {
  "sequenceflow-end": {
    viewBox: "0 0 20 20",
    refX: 11,
    refY: 10,
    width: 10,
    height: 10,
    draw: ({ stroke }) =>
      svgCreate("path", {
        d: "M 1 5 L 11 10 L 1 15 z",
        fill: stroke,
        stroke,
        "stroke-width": 1,
        "stroke-linejoin": "round",
      }),
  },
  // The unfilled circle at the origin is the hallmark of the message flow.
  // Until now it was practically invisible: `markerUnits` is
  // `userSpaceOnUse`, the viewBox (20) was mapped onto `width` (10) — so each
  // unit was 0.5 px, the circle therefore 3.5 px in diameter and half hidden
  // under the 2 px outline of the source shape.
  // Now: 1 px per viewBox unit (20 → 20), 7 px diameter as is usual in BPMN
  // notation, and the reference point lies on the *rear* edge of the circle,
  // plus half the stroke width of the source outline
  // (`refX = cx − r − 1`). As a result the circle sits in front of the start
  // point of the edge, entirely outside the source shape rather than half
  // under it.
  "messageflow-start": {
    viewBox: "0 0 20 20",
    refX: 5.5,
    refY: 10,
    width: 20,
    height: 20,
    draw: ({ stroke, fill }) =>
      svgCreate("circle", {
        cx: 10,
        cy: 10,
        r: 3.5,
        fill,
        stroke,
        "stroke-width": 1,
      }),
  },
  // Open arrowhead at the target — the counterpart to the circle: two
  // strokes, not a closed, filled outline (that is the sequence flow). On the
  // same scale as the circle so that both are read as one sign.
  "messageflow-end": {
    viewBox: "0 0 20 20",
    refX: 12,
    refY: 10,
    width: 20,
    height: 20,
    draw: ({ stroke }) =>
      svgCreate("path", {
        d: "M 4 5 L 12 10 L 4 15",
        fill: "none",
        stroke,
        "stroke-width": 1.5,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
  },
  "association-end": {
    viewBox: "0 0 20 20",
    refX: 11,
    refY: 10,
    width: 10,
    height: 10,
    draw: ({ stroke }) =>
      svgCreate("path", {
        d: "M 1 5 L 11 10 L 1 15",
        fill: "none",
        stroke,
        "stroke-width": 1.5,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
  },
  "conditional-flow-start": {
    viewBox: "0 0 20 20",
    refX: 0,
    refY: 10,
    width: 20,
    height: 20,
    draw: ({ stroke, fill }) =>
      svgCreate("path", {
        d: "M 0 10 L 8 6 L 16 10 L 8 14 z",
        fill,
        stroke,
        "stroke-width": 1,
        "stroke-linejoin": "round",
      }),
  },
  "default-flow-start": {
    viewBox: "0 0 20 20",
    refX: 0,
    refY: 10,
    width: 20,
    height: 20,
    draw: ({ stroke }) =>
      svgCreate("path", {
        d: "M 2 14 L 10 6",
        fill: "none",
        stroke,
        "stroke-width": 1.5,
        "stroke-linecap": "round",
      }),
  },
};

export const MARKER_KINDS: readonly MarkerKind[] = Object.keys(
  SPECS,
) as MarkerKind[];

let documentCounter = 0;

/**
 * Manages the `<marker>` definitions of an SVG document.
 *
 * A registry object belongs to exactly one `<svg>`; the markers are created on
 * first use (lazily) so that a diagram without message flows does not export
 * unused definitions.
 */
export class MarkerRegistry {
  private readonly created = new Map<string, string>();
  private readonly suffix: string;

  constructor(
    private readonly svg: SVGSVGElement,
    private readonly colors: MarkerColors,
    suffix?: string,
  ) {
    documentCounter += 1;
    this.suffix = suffix ?? `d${String(documentCounter)}`;
  }

  /** Returns a `url(#…)` reference and creates the marker if needed. */
  ref(kind: MarkerKind, colorOverride?: string): string {
    const stroke = colorOverride ?? this.colors.stroke;
    const key = `${kind}-${stroke}`;
    const existing = this.created.get(key);
    if (existing) {
      return `url(#${existing})`;
    }

    const spec = SPECS[kind];
    const id = `arctos-${kind}-${this.suffix}-${String(this.created.size)}`;
    const marker = svgCreate("marker", {
      id,
      viewBox: spec.viewBox,
      refX: spec.refX,
      refY: spec.refY,
      markerWidth: spec.width,
      markerHeight: spec.height,
      orient: "auto",
      markerUnits: "userSpaceOnUse",
    });
    const drawn = spec.draw({ stroke, fill: this.colors.fill });
    // `stroke-dasharray` is an inherited property. Under SVG 1.1 the marker
    // content inherits from the `<marker>` element, not from the edge —
    // several renderers (among them cairosvg, older WebKit versions) get it
    // wrong anyway and pull the dashed line of the message flow into the
    // marker: the circle at the origin then becomes a broken arc.
    // `stroke-dasharray="none"`, on the other hand, is not enough — cairosvg
    // treats `none` like "not set" and keeps inheriting (measured). A pattern
    // longer than any marker outline looks solid in every case and reliably
    // overrides the inheritance.
    svgAttr(drawn, { "stroke-dasharray": "10000 1" });
    svgAppend(marker, drawn);
    svgAppend(this.defs(), marker);
    this.created.set(key, id);
    return `url(#${id})`;
  }

  private defs(): SVGDefsElement {
    const existing = this.svg.querySelector("defs");
    if (existing) {
      return existing;
    }
    const defs = svgCreate("defs");
    this.svg.insertBefore(defs, this.svg.firstChild);
    return defs;
  }
}

/** Finds the owning `<svg>` of a node (also outside the document). */
export function ownerSvg(node: Node): SVGSVGElement | null {
  let current: Node | null = node;
  while (current) {
    if (
      current.nodeType === 1 &&
      (current as Element).namespaceURI === SVG_NS &&
      (current as Element).localName === "svg"
    ) {
      return current as SVGSVGElement;
    }
    current = current.parentNode;
  }
  return null;
}

/** Sets marker attributes on a path when an `<svg>` is available. */
export function applyMarkers(
  node: SVGElement,
  registry: MarkerRegistry | null,
  markers: { start?: MarkerKind; end?: MarkerKind },
  colorOverride?: string,
): void {
  if (!registry) {
    return;
  }
  if (markers.start) {
    svgAttr(node, {
      "marker-start": registry.ref(markers.start, colorOverride),
    });
  }
  if (markers.end) {
    svgAttr(node, { "marker-end": registry.ref(markers.end, colorOverride) });
  }
}
