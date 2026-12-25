/// <reference lib="dom" />

/**
 * One call, one picture: scene + GRC data + view → finished SVG.
 *
 * This is the path for the server-side export (PDF, PNG, audit attachment)
 * and for the visible evidence in `test/grc/rendered/`. It uses the same
 * `StaticRenderer` as the drawing layer and the same decoration as the
 * canvas — an exported diagram therefore cannot look different from the one
 * on screen, and it contains the GRC information *in the SVG* (§4.5).
 */

import { buildScene, type Scene } from "../draw/scene";
import {
  renderScene,
  toSvgString,
  type StaticRenderOptions,
} from "../draw/StaticRenderer";
import type { ModdleElement } from "../draw/types";
import type { BpmnText } from "../i18n/text";
import type { GrcOverlayData } from "./contract";
import { decorateGrc, type GrcDecorationResult } from "./decorate";
import { buildOverlayModel, type GrcOverlayModel } from "./engine";
import type { GrcFilter } from "./layers";
import { buildGrcTextAlternative } from "./text-alternative";
import type { GrcView } from "./views";
import { bannerWidth } from "./decorate";
import { BANNER, LEGEND } from "./tokens";

export interface GrcRenderOptions extends StaticRenderOptions {
  readonly view: GrcView;
  readonly extraLayers?: readonly string[];
  readonly filter?: GrcFilter;
  readonly selectedConflictId?: string;
  /** Draw the legend below the picture (default: on — sensible for export images). */
  readonly legend?: boolean;
  /** [OP-546] Host text for every sentence of the overlay; English without one. */
  readonly text?: BpmnText;
}

export interface GrcRenderResult {
  readonly svg: SVGSVGElement;
  readonly scene: Scene;
  readonly model: GrcOverlayModel;
  readonly decoration: GrcDecorationResult;
}

/** Draws an already built scene with GRC overlay. */
export function renderGrcScene(
  scene: Scene,
  data: GrcOverlayData,
  options: GrcRenderOptions,
): GrcRenderResult {
  const model = buildOverlayModel(scene, data, {
    view: options.view,
    ...(options.extraLayers ? { extraLayers: options.extraLayers } : {}),
    ...(options.filter ? { filter: options.filter } : {}),
    ...(options.selectedConflictId
      ? { selectedConflictId: options.selectedConflictId }
      : {}),
    ...(options.text ? { text: options.text } : {}),
  });

  const legend = options.legend !== false;
  const bannerRows = model.banners.length;
  const legendRows = legend
    ? model.legend.reduce((sum, group) => sum + group.entries.length + 1, 1)
    : 0;

  // Widen the margin so that header, legend, pin rail and the protruding
  // badges lie completely inside the picture — a cut-off finding would be
  // worse than none.
  const basePadding = options.padding ?? 28;
  const rendered = renderScene(scene, {
    ...options,
    padding: basePadding,
  });

  const decoration = decorateGrc({
    root: rendered.svg,
    model,
    legend,
    banner: true,
  });

  const widestBanner = model.banners.reduce(
    (max, banner) => Math.max(max, bannerWidth(banner.signal.text, 0)),
    0,
  );
  expandViewBox(rendered.svg, {
    top: bannerRows * (BANNER.height + 6) + BANNER.offsetY,
    bottom: legendRows * LEGEND.rowHeight + LEGEND.offsetY,
    left: 40,
    right: Math.max(40, widestBanner - scene.bounds.width + 40),
  });

  const alternative = buildGrcTextAlternative(scene, model);
  const desc = rendered.svg.querySelector("desc");
  if (desc) {
    desc.textContent = `${alternative.notes.join(" ")} ${alternative.prose}`;
  }

  return { svg: rendered.svg, scene, model, decoration };
}

/** Builds the scene from `definitions` and draws it with GRC overlay. */
export function renderGrcDefinitions(
  definitions: ModdleElement,
  data: GrcOverlayData,
  options: GrcRenderOptions,
): GrcRenderResult {
  return renderGrcScene(buildScene(definitions), data, options);
}

/** Serialises the result as a standalone SVG file. */
export function toGrcSvgString(result: GrcRenderResult): string {
  return toSvgString({
    svg: result.svg,
    scene: result.scene,
    elementCount: result.scene.shapes.length + result.scene.connections.length,
  });
}

/** Enlarges `viewBox`, `width` and `height` by the decoration margins. */
function expandViewBox(
  svg: SVGSVGElement,
  margin: { top: number; bottom: number; left: number; right: number },
): void {
  const viewBox = svg.getAttribute("viewBox");
  if (!viewBox) {
    return;
  }
  const parts = viewBox.split(/[\s,]+/).map(Number);
  const [x, y, width, height] = parts;
  if (
    x === undefined ||
    y === undefined ||
    width === undefined ||
    height === undefined
  ) {
    return;
  }
  const nextWidth = width + margin.left + margin.right;
  const nextHeight = height + margin.top + margin.bottom;
  svg.setAttribute(
    "viewBox",
    `${String(x - margin.left)} ${String(y - margin.top)} ${String(nextWidth)} ${String(nextHeight)}`,
  );
  svg.setAttribute("width", String(nextWidth));
  svg.setAttribute("height", String(nextHeight));

  // The background is the first `rect` after `title`/`desc`; it has to grow
  // with it, otherwise the legend sits on a transparent background.
  const background = svg.querySelector("rect");
  if (background && background.getAttribute("aria-hidden") === "true") {
    background.setAttribute("x", String(x - margin.left));
    background.setAttribute("y", String(y - margin.top));
    background.setAttribute("width", String(nextWidth));
    background.setAttribute("height", String(nextHeight));
  }
}
