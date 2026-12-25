/**
 * The evaluation engine: scene + data + view become an **overlay model** —
 * still without a single DOM operation.
 *
 * This separation is deliberate. The model is what is checked, announced,
 * output as a table and drawn; all four output paths use the same source. A
 * traffic light that can be seen but not heard thus cannot arise in the first
 * place (Plan §4.2, §4.3).
 */

import type { BpmnConnection, BpmnShape } from "../draw/types";
import type { Scene } from "../draw/scene";
import type { BpmnText } from "../i18n/text";
import type { GrcOverlayData, GrcValidationFinding } from "./contract";
import {
  buildLayerContext,
  filterLabel,
  layerTitle,
  type GrcFilter,
  type GrcLayer,
  type GrcLayerContext,
  type GrcLegendEntry,
} from "./layers";
import {
  resolveSlots,
  type GrcArcSignal,
  type GrcBannerSignal,
  type GrcEdgeSignal,
  type GrcElementSignal,
  type GrcGhostEdgeSignal,
  type OwnedSignal,
  type SlotResolution,
} from "./slots";
import { defaultRegistry, resolveView, type GrcView } from "./views";

export interface GrcElementDecoration {
  readonly elementId: string;
  readonly shape: BpmnShape;
  readonly resolution: SlotResolution;
  /** One sentence per layer, in display order. */
  readonly descriptions: readonly string[];
  /** Composite addition to the accessible name. */
  readonly accessibleSuffix: string;
}

export interface GrcEdgeDecoration {
  readonly edgeId: string;
  readonly connection: BpmnConnection;
  readonly signal: OwnedSignal<GrcEdgeSignal>;
  readonly descriptions: readonly string[];
}

export interface GrcLegendGroup {
  readonly layerId: string;
  readonly title: string;
  readonly entries: readonly GrcLegendEntry[];
}

export interface GrcOverlayModel {
  readonly view: GrcView;
  readonly context: GrcLayerContext;
  readonly layers: readonly GrcLayer[];
  readonly elements: ReadonlyMap<string, GrcElementDecoration>;
  readonly edges: ReadonlyMap<string, GrcEdgeDecoration>;
  readonly arcs: readonly OwnedSignal<GrcArcSignal>[];
  readonly ghostEdges: readonly OwnedSignal<GrcGhostEdgeSignal>[];
  readonly banners: readonly OwnedSignal<GrcBannerSignal>[];
  readonly legend: readonly GrcLegendGroup[];
  /** As-of time of the data, as the interface must display it. */
  readonly computedAt: string;
  readonly warnings: readonly string[];
}

export interface BuildOverlayOptions {
  readonly view: GrcView;
  /** Additionally enabled layers (§3.3.3). */
  readonly extraLayers?: readonly string[];
  readonly filter?: GrcFilter;
  readonly selectedConflictId?: string;
  /** [ARCTOS-FULL-2026-08-31 · OP-011] Modelling findings ("Modelling" view). */
  readonly validation?: readonly GrcValidationFinding[];
  /**
   * [OP-546] Host text for every sentence of the overlay; English without
   * one. Pass the canvas's `bpmnText` service to get the host language.
   */
  readonly text?: BpmnText;
}

/** Pseudo-layer for the filter — so that dimming has a description too. */
const FILTER_LAYER_ID = "filter";

export function buildOverlayModel(
  scene: Scene,
  data: GrcOverlayData,
  options: BuildOverlayOptions,
): GrcOverlayModel {
  const context = buildLayerContext(scene, data, {
    ...(options.filter ? { filter: options.filter } : {}),
    ...(options.selectedConflictId
      ? { selectedConflictId: options.selectedConflictId }
      : {}),
    ...(options.validation ? { validation: options.validation } : {}),
    ...(options.text ? { text: options.text } : {}),
  });
  const text = context.text;
  const resolved = resolveView(
    options.view,
    defaultRegistry(),
    options.extraLayers ?? [],
  );
  const warnings: string[] = resolved.missing.map(
    (id) => `View "${options.view.id}" names the unknown layer "${id}".`,
  );
  const titles = new Map(
    resolved.layers.map((layer) => [layer.id, layerTitle(layer, text)]),
  );
  const titleOf = (layer: GrcLayer): string =>
    titles.get(layer.id) ?? layerTitle(layer, text);
  const activeFilterLabel = options.filter
    ? filterLabel(options.filter, text)
    : undefined;

  const shapeCodingLayer = options.view.shapeCodingLayer;

  const elements = new Map<string, GrcElementDecoration>();
  for (const shape of scene.shapes) {
    if (shape.type === "label") {
      continue;
    }
    const owned: OwnedSignal<GrcElementSignal>[] = [];
    for (const layer of resolved.layers) {
      const signals = layer.forShape?.(shape, context) ?? [];
      for (const signal of signals) {
        // At most one shape coding per view: only the layer named in the view
        // may tint the area. The other shape signals are not discarded but
        // passed on as displaced signals — they appear in the collector badge
        // and in the description.
        if (
          signal.kind === "shape" &&
          shapeCodingLayer !== undefined &&
          layer.id !== shapeCodingLayer
        ) {
          owned.push({
            layerId: layer.id,
            layerTitle: titleOf(layer),
            priority: layer.priority - 1000,
            signal,
          });
          continue;
        }
        owned.push({
          layerId: layer.id,
          layerTitle: titleOf(layer),
          priority: layer.priority,
          signal,
        });
      }
    }

    if (options.filter && !options.filter.matches(shape, context)) {
      owned.push({
        layerId: FILTER_LAYER_ID,
        layerTitle: activeFilterLabel ?? options.filter.label,
        priority: -1,
        signal: {
          kind: "dim",
          describe: text.t("grc.engine.filterDimmed", {
            filter: activeFilterLabel ?? options.filter.label,
          }),
        },
      });
    }

    if (owned.length === 0) {
      continue;
    }

    const resolution = resolveSlots(owned, text);
    elements.set(shape.id, {
      elementId: shape.id,
      shape,
      resolution,
      descriptions: resolution.descriptions,
      accessibleSuffix: resolution.descriptions.join(" "),
    });
  }

  const edges = new Map<string, GrcEdgeDecoration>();
  for (const connection of scene.connections) {
    const candidates: OwnedSignal<GrcEdgeSignal>[] = [];
    const descriptions: string[] = [];
    for (const layer of resolved.layers) {
      const signal = layer.forEdge?.(connection, context);
      if (!signal) {
        continue;
      }
      candidates.push({
        layerId: layer.id,
        layerTitle: titleOf(layer),
        priority: layer.priority,
        signal,
      });
      descriptions.push(signal.describe);
    }
    candidates.sort(
      (a, b) => b.priority - a.priority || a.layerId.localeCompare(b.layerId),
    );
    const winner = candidates[0];
    if (winner) {
      edges.set(connection.id, {
        edgeId: connection.id,
        connection,
        signal: winner,
        descriptions,
      });
    }
  }

  const arcs: OwnedSignal<GrcArcSignal>[] = [];
  const ghostEdges: OwnedSignal<GrcGhostEdgeSignal>[] = [];
  const banners: OwnedSignal<GrcBannerSignal>[] = [];
  for (const layer of resolved.layers) {
    for (const signal of layer.forDiagram?.(context) ?? []) {
      const owned = {
        layerId: layer.id,
        layerTitle: titleOf(layer),
        priority: layer.priority,
        signal,
      };
      if (signal.kind === "arc") {
        arcs.push(owned as OwnedSignal<GrcArcSignal>);
      } else if (signal.kind === "ghost-edge") {
        ghostEdges.push(owned as OwnedSignal<GrcGhostEdgeSignal>);
      } else {
        banners.push(owned as OwnedSignal<GrcBannerSignal>);
      }
    }
  }
  banners.sort(
    (a, b) => b.priority - a.priority || a.layerId.localeCompare(b.layerId),
  );

  const legend: GrcLegendGroup[] = [];
  for (const layer of resolved.layers) {
    const entries = layer.legend?.(context) ?? [];
    if (entries.length > 0) {
      legend.push({ layerId: layer.id, title: titleOf(layer), entries });
    }
  }

  if (options.filter) {
    const dimmed = [...elements.values()].filter(
      (entry) => entry.resolution.dimmed,
    ).length;
    warnings.push(
      text.t("grc.engine.filterSummary", {
        filter: activeFilterLabel ?? options.filter.label,
        n: dimmed,
      }),
    );
  }

  return {
    view: options.view,
    context,
    layers: resolved.layers,
    elements,
    edges,
    arcs,
    ghostEdges,
    banners,
    legend,
    computedAt: data.computedAt,
    warnings,
  };
}

/**
 * The sentences of an element for the live region (§4.2).
 *
 * Order: first what the element is (supplied by the viewer), then the active
 * GRC layers in display order. Exactly the sentence structure from the plan:
 * "… 2 risks, highest residual value 16 of 25. Control coverage 1 of 3
 * effective. 1 open finding, overdue for 12 days. Comments: 2 open."
 */
export function describeElementForAnnouncement(
  model: GrcOverlayModel,
  elementId: string,
): string {
  return model.elements.get(elementId)?.accessibleSuffix ?? "";
}

/** All descriptions of an edge. */
export function describeEdgeForAnnouncement(
  model: GrcOverlayModel,
  edgeId: string,
): string {
  return model.edges.get(edgeId)?.descriptions.join(" ") ?? "";
}
