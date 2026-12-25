/// <reference lib="dom" />

import BpmnRenderer from "./BpmnRenderer";
import { buildScene, type Scene } from "./scene";
import { getAriaRole, getLabelText, getTypeLabel } from "./semantic";
import { svgAppend, svgAttr, svgCreate } from "./svg";
import { DEFAULT_PALETTE } from "./theme";
import {
  BPMN_TEXT_SERVICE,
  DEFAULT_BPMN_TEXT,
  type BpmnText,
} from "../i18n/text";
import { isConnection, type BpmnElement, type ModdleElement } from "./types";

/**
 * Renders a scene into a standalone SVG without a `diagram-js` canvas.
 *
 * Purpose (three at once):
 * 1. **Evidence.** Corpus diagrams are stored as `.svg` files and can be
 *    viewed in any viewer — the actual proof of the spike.
 * 2. **Tests.** Checks on shapes, markers and border widths need neither a
 *    canvas nor browser layout, so they run in jsdom.
 * 3. **Server side.** The same path will later carry PDF/PNG export in the
 *    worker (plan §2.5: the engine stays framework-free).
 *
 * The *drawing code is the same* as in canvas mode — the same `BpmnRenderer`
 * is used, only the embedding differs. This means the exported image cannot
 * diverge from the on-screen image.
 */

/** Minimal EventBus stand-in: `BaseRenderer` only registers handlers. */
class NoopEventBus {
  on(): void {
    /* the static renderer calls the drawing methods directly */
  }
}

export interface StaticRenderOptions {
  /** Margin around the drawing in px. */
  readonly padding?: number;
  /** Title of the SVG (`<title>`, WCAG 1.1.1 for the standalone file). */
  readonly title?: string;
  /** Description (`<desc>`). */
  readonly description?: string;
  readonly fontFamily?: string;
  readonly fontSize?: number;
  readonly contrast?: "normal" | "more";
  /** Draw a background area (useful for files, not in the canvas). */
  readonly background?: boolean;
  /** [OP-546] Text of the accessible names and the default title (default: English). */
  readonly text?: BpmnText;
}

export interface StaticRenderResult {
  readonly svg: SVGSVGElement;
  readonly scene: Scene;
  /** Number of drawn elements (nodes + edges, without labels). */
  readonly elementCount: number;
}

/** Draws an already built scene. */
export function renderScene(
  scene: Scene,
  options: StaticRenderOptions = {},
): StaticRenderResult {
  const padding = options.padding ?? 20;
  const text = options.text ?? DEFAULT_BPMN_TEXT;
  const renderer = new BpmnRenderer(
    new NoopEventBus(),
    {
      fontFamily: options.fontFamily,
      fontSize: options.fontSize,
      contrast: options.contrast,
    },
    textInjector(text),
  );

  const width = Math.max(scene.bounds.width + padding * 2, 1);
  const height = Math.max(scene.bounds.height + padding * 2, 1);
  const minX = scene.bounds.x - padding;
  const minY = scene.bounds.y - padding;

  // No `xmlns` attribute of our own: the node already lives in the SVG
  // namespace, and `XMLSerializer` writes the declaration itself. Setting it
  // by hand as well produces a duplicate `xmlns`, and strict parsers (librsvg,
  // Batik, browsers in XML mode) reject the file.
  const svg = svgCreate("svg", {
    version: "1.1",
    width,
    height,
    viewBox: `${String(round(minX))} ${String(round(minY))} ${String(round(width))} ${String(
      round(height),
    )}`,
    role: "img",
    class: "arctos-bpmn",
  });

  const titleText = options.title ?? text.t("draw.svg.title");
  const titleNode = svgCreate("title", { id: "arctos-bpmn-title" });
  titleNode.textContent = titleText;
  svgAppend(svg, titleNode);
  svgAttr(svg, { "aria-labelledby": "arctos-bpmn-title" });

  if (options.description) {
    const desc = svgCreate("desc", { id: "arctos-bpmn-desc" });
    desc.textContent = options.description;
    svgAppend(svg, desc);
    svgAttr(svg, { "aria-describedby": "arctos-bpmn-desc" });
  }

  if (options.background !== false) {
    svgAppend(
      svg,
      svgCreate("rect", {
        x: minX,
        y: minY,
        width,
        height,
        fill: DEFAULT_PALETTE.canvas,
        "aria-hidden": "true",
      }),
    );
  }

  const layer = svgCreate("g", { class: "arctos-bpmn-layer" });
  svgAppend(svg, layer);

  let count = 0;
  for (const shape of scene.shapes) {
    const group = elementGroup(layer, shape, "djs-shape", text);
    renderer.drawShape(visualOf(group), shape);
    count += 1;
  }
  for (const connection of scene.connections) {
    const group = elementGroup(layer, connection, "djs-connection", text);
    renderer.drawConnection(visualOf(group), {
      ...connection,
      waypoints: [...connection.waypoints],
    });
    count += 1;
  }
  for (const label of scene.labels) {
    const group = elementGroup(layer, label, "djs-label-shape", text);
    renderer.drawShape(visualOf(group), label);
  }

  return { svg, scene, elementCount: count };
}

/** Builds the scene from `definitions` and draws it. */
export function renderDefinitions(
  definitions: ModdleElement,
  options: StaticRenderOptions = {},
): StaticRenderResult {
  return renderScene(buildScene(definitions), options);
}

/**
 * Serialises the result as a standalone SVG file.
 *
 * `XMLSerializer` is available in jsdom; a serialiser of our own would only be
 * one more source of errors.
 */
export function toSvgString(result: StaticRenderResult): string {
  const serialized = new XMLSerializer().serializeToString(result.svg);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}\n`;
}

/**
 * Creates the outer element group with role and accessible name.
 *
 * The accessible name is derived *centrally* from the model (plan §4.5) — not
 * at twenty call sites. The visuals below it are `aria-hidden` so that screen
 * readers hear the name exactly once.
 */
function elementGroup(
  parent: SVGElement,
  element: BpmnElement,
  className: string,
  text: BpmnText,
): SVGGElement {
  const group = svgCreate("g", {
    class: `djs-element ${className}`,
    "data-element-id": element.id,
    role: getAriaRole(element),
    "aria-label": describeElement(element, text),
    tabindex: -1,
  });
  svgAppend(parent, group);
  const visual = svgCreate("g", { class: "djs-visual" });
  svgAppend(group, visual);
  return group;
}

function visualOf(group: SVGGElement): SVGElement {
  const visual = group.firstElementChild;
  if (!visual) {
    throw new Error("Element group without a visual");
  }
  return visual as SVGElement;
}

/** Short description of an element for `aria-label` and the text alternative. */
export function describeElement(
  element: BpmnElement,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const typeLabel = getTypeLabel(
    element.type === "label" ? "label" : element.type,
    text,
  );
  const name = getLabelText(element);

  if (element.type === "label") {
    return name
      ? text.t("draw.describe.labelNamed", { name })
      : text.t("draw.describe.label");
  }
  if (isConnection(element)) {
    const from = element.source
      ? getLabelText(element.source) || element.source.id
      : "?";
    const to = element.target
      ? getLabelText(element.target) || element.target.id
      : "?";
    return name
      ? text.t("draw.describe.connectionNamed", {
          type: typeLabel,
          name,
          from,
          to,
        })
      : text.t("draw.describe.connection", { type: typeLabel, from, to });
  }
  return name
    ? text.t("draw.describe.named", { type: typeLabel, name })
    : text.t("draw.describe.unnamed", { type: typeLabel, id: element.id });
}

/**
 * The renderer reads its text through `textFrom(injector)`; outside a `didi`
 * container this stand-in answers that one lookup.
 */
function textInjector(text: BpmnText): { get<T>(name: string): T | null } {
  return {
    get<T>(name: string): T | null {
      return name === BPMN_TEXT_SERVICE ? (text as T) : null;
    },
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
