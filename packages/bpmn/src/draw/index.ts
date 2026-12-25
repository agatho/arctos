/// <reference lib="dom" />

import type { ShapeLike } from "diagram-js/lib/core/Types.js";

import BpmnRenderer from "./BpmnRenderer";
import { svgAttr } from "./svg";

/**
 * [WAVE-6C · 2026-09-08] `CanvasBpmnRenderer` — the same drawing, shifted
 * back once.
 *
 * **The finding.** In our own engine (`?engine=arctos`) every shape sat next
 * to its click area, offset by exactly its own model coordinates. Measured on
 * the empty process (`EMPTY_BPMN_XML`, `StartEvent_1` at x=179, y=159), in
 * the browser via `getBoundingClientRect`:
 *
 * ```
 * g.djs-visual            439,761  36x36     ← the DRAWN start event
 * rect.djs-hit djs-hit-all 260,602  36x36    ← the CLICKABLE area
 * ```
 *
 * Difference: 179 / 159 — the coordinates of the element itself.
 *
 * **The cause.** `BpmnRenderer` draws in ABSOLUTE model coordinates
 * (`drawEvent`: `cx = shape.x + shape.width / 2`). That is correct for the
 * static path: `StaticRenderer` sets a `viewBox` over the scene bounds and
 * shifts nothing. `diagram-js`, by contrast, shifts the element group itself
 * (`GraphicsFactory.updateShape` → `translate(gfx, element.x, element.y)`) and
 * expects the renderer to draw RELATIVE to (0,0) — which is also what
 * `bpmn-js` does. Together the two produce the double shift.
 *
 * **The consequence was not cosmetic.** The click area is where `diagram-js`
 * expects it, the image somewhere else: a click on the visible element hit
 * empty space, `elementFromPoint` returned the root `<svg>`, there was no
 * selection, no context menu and therefore **no way to model on this
 * canvas**. Measured at `f512c704`: after three targeted clicks on the start
 * event, `.djs-element.selected` was empty and `.djs-context-pad` was not in
 * the tree.
 *
 * **Why none of the 40 drawing tests found it.** `test/draw/helpers/render.ts`
 * creates every shape with `x: 0, y: 0`. At (0,0) the double shift is the
 * identity. The entire shape test suite could not see this defect — the same
 * class of blind gate that this audit has already found several times.
 *
 * **The fix, as small as possible.** The renderer stays absolute — the static
 * path, the reference images and the forty shape tests depend on it. Only for
 * the `diagram-js` path is the `djs-visual` group shifted back by `(-x, -y)`;
 * the outer shift applied by `diagram-js` cancels this out exactly. Edges
 * need nothing: `updateConnection` does not shift, and `drawConnection` draws
 * absolute waypoints anyway.
 */
class CanvasBpmnRenderer extends BpmnRenderer {
  override drawShape(visuals: SVGElement, element: ShapeLike): SVGElement {
    const result = super.drawShape(visuals, element);
    const { x, y } = element as unknown as { x?: number; y?: number };
    // `updateShape` redraws on every move, so the attribute is set every time
    // (and at (0,0) to the identity) rather than only added.
    const dx = Number.isFinite(x) ? -(x as number) : 0;
    const dy = Number.isFinite(y) ? -(y as number) : 0;
    svgAttr(visuals, { transform: `translate(${String(dx)} ${String(dy)})` });
    return result;
  }
}

/**
 * `diagram-js` module of the drawing layer.
 *
 * Registered the usual `diagram-js` way (`__init__` + named factory) so that
 * the renderer can also be plugged on its own into a third-party `Diagram`
 * instance.
 */
const drawModule = {
  __init__: ["bpmnRenderer"],
  bpmnRenderer: ["type", CanvasBpmnRenderer],
} as const;

export default drawModule;

export { default as BpmnRenderer } from "./BpmnRenderer";
export { buildScene, type Scene } from "./scene";
// [ARCTOS-FULL-2026-08-31 · OP-018] Plane tree of the document; see planes.ts.
export {
  planeIndexFor,
  planeLabel,
  planePath,
  planesOf,
  type PlaneInfo,
} from "./planes";
export {
  describeElement,
  renderDefinitions,
  renderScene,
  toSvgString,
  type StaticRenderOptions,
  type StaticRenderResult,
} from "./StaticRenderer";
export {
  getActivityMarkers,
  getAriaRole,
  getEventDefinitionLabel,
  getEventDefinitionType,
  getLabelText,
  getTypeLabel,
  SUPPORTED_CONNECTION_TYPES,
  SUPPORTED_SHAPE_TYPES,
  type EventDefinitionType,
} from "./semantic";
export { layoutText, measureText, type TextLayout } from "./text";
export * from "./types";
export {
  DEFAULT_PALETTE,
  HIGH_CONTRAST_PALETTE,
  SIZE,
  STROKE_THICK,
  STROKE_THIN,
  type Palette,
} from "./theme";
