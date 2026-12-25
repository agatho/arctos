/**
 * Layer model of the GRC layer (Plan §3.3).
 *
 * A *layer* is a responsibility: for an element it answers exactly one domain
 * question and reports zero, one or more signals to fixed slots for it. It
 * does not draw itself — `decorate.ts` does that — and it knows neither DOM
 * nor coordinates. As a result every domain rule is checkable on its own.
 *
 * **The one non-negotiable rule** (§3.3.5, rule 3): every layer implements
 * `describe()`. Without this method it is not registered — enforced via the
 * interface *and* at runtime in {@link createLayerRegistry}, because
 * TypeScript types stop nobody at a JS call site.
 */

import type { BpmnConnection, BpmnShape } from "../draw/types";
import {
  DEFAULT_BPMN_TEXT,
  type BpmnText,
  type BpmnTextKey,
  type BpmnTextParams,
} from "../i18n/text";
import {
  asOfDate,
  conformanceGate,
  resolveTransitions,
  summarizeFramework,
  type ConformanceGate,
  type FrameworkSummary,
  type TransitionResolution,
} from "./analysis";
import type { GrcOverlayData, GrcValidationFinding } from "./contract";
import { buildGrcGraph, type GrcGraph } from "./graph";
import { computeSod, type SodResult } from "./sod";
import { simulateOutage, type OutageResult } from "./outage";
import type { Scene } from "../draw/scene";
import type {
  GrcDiagramSignal,
  GrcEdgeSignal,
  GrcElementSignal,
} from "./slots";
import { computeTrustBoundaries, type TrustResult } from "./trust";
import type { GrcTone } from "./tokens";

/**
 * A filter does **not hide** (§3.3.5 rule 1) — it dims. A BPMN diagram with
 * holes is misleading.
 */
export interface GrcFilter {
  readonly id: string;
  /** Label without a host translation (English for the built-in filters). */
  readonly label: string;
  /**
   * [OP-546] Catalogue key of the label. When set, the overlay asks the host
   * text for it and `label` is only the fallback.
   */
  readonly labelKey?: BpmnTextKey;
  readonly labelParams?: BpmnTextParams;
  matches(shape: BpmnShape, context: GrcLayerContext): boolean;
}

/** Everything a layer needs to know about the diagram — computed once. */
export interface GrcLayerContext {
  /** [OP-546] The text every sentence of every layer is built from. */
  readonly text: BpmnText;
  readonly scene: Scene;
  readonly graph: GrcGraph;
  readonly data: GrcOverlayData;
  /** Reference date of all deadlines. */
  readonly asOf: Date;
  readonly sod: SodResult;
  readonly trust: TrustResult;
  readonly outage: OutageResult | undefined;
  readonly conformance: ConformanceGate;
  readonly framework: FrameworkSummary | undefined;
  readonly filter: GrcFilter | undefined;
  /** Selected SoD conflict (only this arc is drawn). */
  readonly selectedConflictId: string | undefined;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-011] Modelling findings for the document
   * CURRENTLY being edited.
   *
   * They live in the context and not in the data set because they do not
   * come from the server: they arise from the moddle tree in the browser and
   * change with every operation (rationale on the type in `contract.ts`).
   * Without an attachment the list is empty and the layer stays silent — it
   * then does **not** claim that the model is free of errors; it says nothing
   * at all. That difference is the entire value of this layer: showing "not
   * checked" as "checked and fine" would be the most dangerous information a
   * modelling tool could give.
   */
  readonly validation: readonly GrcValidationFinding[];
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-012] Observed transitions, already resolved
   * to the connections of the scene.
   *
   * Computed once per drawing pass, like `sod` and `trust`: a layer that
   * repeated the resolution per edge would turn one calculation into n.
   */
  readonly transitions: TransitionResolution;
}

export interface GrcLegendEntry {
  readonly tone: GrcTone;
  readonly glyph: string;
  readonly text: string;
}

export interface GrcLayer {
  readonly id: string;
  /** [OP-546] Catalogue key of the title; see {@link layerTitle}. */
  readonly titleKey: BpmnTextKey;
  /** Higher priority wins the slot (§3.3.2). */
  readonly priority: number;
  /** Which function from §3.12 the layer belongs to (`F1`…`F18`, `A1`…`B5`). */
  readonly feature: string;
  /** Signals for a shape. Empty return = the layer occupies no slot. */
  forShape?(
    shape: BpmnShape,
    context: GrcLayerContext,
  ): readonly GrcElementSignal[];
  /** Edge decoration. */
  forEdge?(
    connection: BpmnConnection,
    context: GrcLayerContext,
  ): GrcEdgeSignal | undefined;
  /** Diagram-wide signals: arcs, ghost edges, header. */
  forDiagram?(context: GrcLayerContext): readonly GrcDiagramSignal[];
  /**
   * Text form for an element — **mandatory**.
   *
   * Returns `undefined` if the layer has nothing to say about this element.
   */
  describe(
    element: BpmnShape | BpmnConnection,
    context: GrcLayerContext,
  ): string | undefined;
  legend?(context: GrcLayerContext): readonly GrcLegendEntry[];
}

/** The title of a layer in the language of `text`. */
export function layerTitle(
  layer: GrcLayer,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return text.t(layer.titleKey);
}

/** The label of a filter in the language of `text`. */
export function filterLabel(
  filter: GrcFilter,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return filter.labelKey === undefined
    ? filter.label
    : text.t(filter.labelKey, filter.labelParams);
}

export interface GrcLayerRegistry {
  readonly byId: ReadonlyMap<string, GrcLayer>;
  readonly all: readonly GrcLayer[];
  get(id: string): GrcLayer | undefined;
}

/**
 * Registers layers and rejects those that do not fulfil the contract.
 *
 * This is the place where accessibility is enforced structurally: a layer
 * without `describe` does not get into the registry and consequently cannot
 * draw anything — instead of later leaving behind a colour without a text
 * equivalent.
 */
export function createLayerRegistry(
  layers: readonly GrcLayer[],
): GrcLayerRegistry {
  const byId = new Map<string, GrcLayer>();
  for (const layer of layers) {
    if (typeof layer.describe !== "function") {
      throw new Error(
        `Layer "${layer.id}" has no describe() method and is not registered (Plan §3.3.5, rule 3).`,
      );
    }
    if (byId.has(layer.id)) {
      throw new Error(`Duplicate layer ID: ${layer.id}`);
    }
    byId.set(layer.id, layer);
  }
  const all = [...byId.values()].sort(
    (a, b) => b.priority - a.priority || a.id.localeCompare(b.id),
  );
  return { byId, all, get: (id) => byId.get(id) };
}

export interface BuildContextOptions {
  readonly filter?: GrcFilter;
  readonly selectedConflictId?: string;
  /** [OP-011] Modelling findings; without them the layer stays silent. */
  readonly validation?: readonly GrcValidationFinding[];
  /** [OP-546] Host text; English without one. */
  readonly text?: BpmnText;
}

/** Builds the context once per drawing pass (§3.3.6: one calculation, not N). */
export function buildLayerContext(
  scene: Scene,
  data: GrcOverlayData,
  options: BuildContextOptions = {},
): GrcLayerContext {
  const graph = buildGrcGraph(scene);
  const text = options.text ?? DEFAULT_BPMN_TEXT;
  return {
    text,
    scene,
    graph,
    data,
    asOf: asOfDate(data),
    sod: computeSod(graph, data, text),
    trust: computeTrustBoundaries(graph, data, text),
    outage: simulateOutage(graph, data, text),
    conformance: conformanceGate(data, text),
    framework: summarizeFramework(data, data.diagram?.framework),
    filter: options.filter,
    selectedConflictId: options.selectedConflictId,
    validation: options.validation ?? [],
    transitions: resolveTransitions(graph, data.diagram?.transitions ?? []),
  };
}
