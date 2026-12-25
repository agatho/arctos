/// <reference lib="dom" />

/**
 * The text alternative with GRC columns (Plan §4.3).
 *
 * `BpmnTextAlternative` supplies No./Name/Type/Lane/Predecessor/Successor.
 * Here **one column per active layer** is added — from the same `describe()`
 * method that also feeds the accessible name and the live region. The table
 * is therefore not a second representation that can go out of date, but the
 * same statement in a different form.
 *
 * A side effect that makes the effort doubly worthwhile: this table is the
 * answer to WCAG 1.4.10 (reflow at 320 px) — a diagram canvas cannot reflow,
 * a table can — and at the same time it is what people need for process
 * documentation anyway.
 */

import type { Scene } from "../draw/scene";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import {
  buildTextAlternative,
  type TextAlternativeRow,
} from "../viewer/TextAlternative";
import { buildGraphOrder, type GraphOrder } from "../viewer/order";
import type { GrcOverlayModel } from "./engine";
import { layerTitle } from "./layers";
import { viewPurpose, viewTitle } from "./views";

export interface GrcTextColumn {
  readonly layerId: string;
  readonly header: string;
}

export interface GrcTextRow extends TextAlternativeRow {
  /** Layer ID → text; if the entry is missing, the layer has nothing to say. */
  readonly grc: Readonly<Record<string, string>>;
}

export interface GrcTextAlternative {
  readonly columns: readonly GrcTextColumn[];
  readonly rows: readonly GrcTextRow[];
  readonly prose: string;
  /** Header lines, coverage ratios, filter notes — everything that sits above the picture. */
  readonly notes: readonly string[];
  readonly warnings: readonly string[];
}

export function buildGrcTextAlternative(
  scene: Scene,
  model: GrcOverlayModel,
  order?: GraphOrder,
): GrcTextAlternative {
  const text = model.context.text;
  const graph = order ?? buildGraphOrder(scene);
  const base = buildTextAlternative(scene, graph, text);

  const rows: GrcTextRow[] = base.rows.map((row) => {
    const shape = graph.byId.get(row.id)?.shape;
    const grc: Record<string, string> = {};
    if (shape) {
      const decoration = model.elements.get(row.id);

      // The column text is the union of the layer's general description and
      // the texts of the signals it actually draws on this element. That is
      // not a convenience but the structural guarantee of the brief: what is
      // drawn is also in the table — word for word, not paraphrased.
      const perLayer = new Map<string, string[]>();
      const add = (layerId: string, text: string | undefined): void => {
        if (text === undefined || text === "") {
          return;
        }
        const list = perLayer.get(layerId) ?? [];
        if (!list.includes(text)) {
          list.push(text);
        }
        perLayer.set(layerId, list);
      };

      for (const layer of model.layers) {
        add(layer.id, layer.describe(shape, model.context));
      }
      if (decoration) {
        for (const [, owned] of decoration.resolution.badges) {
          add(owned.layerId, owned.signal.describe);
        }
        const shapeSignal = decoration.resolution.shape;
        if (shapeSignal) {
          add(shapeSignal.layerId, shapeSignal.signal.describe);
        }
        for (const owned of decoration.resolution.gutter) {
          add(owned.layerId, owned.signal.describe);
        }
        const pin = decoration.resolution.pin;
        if (pin) {
          add(pin.layerId, pin.signal.describe);
        }
        const stripe = decoration.resolution.stripe;
        if (stripe) {
          add(stripe.layerId, stripe.signal.describe);
        }
      }
      for (const [layerId, texts] of perLayer) {
        grc[layerId] = texts.join(" ");
      }

      if (decoration?.resolution.overflow) {
        grc["_overflow"] = decoration.resolution.overflow.suppressed
          .map((entry) => entry.text)
          .join(" ");
      }
      if (decoration?.resolution.dimmed) {
        grc["_filter"] = text.t("grc.textAlternative.filtered");
      }
    }
    return { ...row, grc };
  });

  // Only columns that contain something somewhere — an empty column per
  // layer would be the fastest way to make the table unusable.
  const columns: GrcTextColumn[] = model.layers
    .filter((layer) => rows.some((row) => row.grc[layer.id] !== undefined))
    .map((layer) => ({ layerId: layer.id, header: layerTitle(layer, text) }));
  if (rows.some((row) => row.grc["_overflow"] !== undefined)) {
    columns.push({
      layerId: "_overflow",
      header: text.t("grc.overflow.title"),
    });
  }
  if (rows.some((row) => row.grc["_filter"] !== undefined)) {
    columns.push({
      layerId: "_filter",
      header: text.t("grc.textAlternative.filterHeader"),
    });
  }

  const notes = [
    text.t("grc.textAlternative.noteView", {
      view: viewTitle(model.view, text),
      purpose: viewPurpose(model.view, text),
    }),
    text.t("grc.textAlternative.noteAsOf", { computedAt: model.computedAt }),
    ...model.banners.map((banner) => banner.signal.describe),
    ...[...model.edges.values()].map((edge) =>
      text.t("grc.textAlternative.noteEdge", {
        id: edge.edgeId,
        descriptions: edge.descriptions.join(" "),
      }),
    ),
  ];

  return {
    columns,
    rows,
    prose: `${base.prose} ${grcProse(model)}`.trim(),
    notes,
    warnings: [...base.warnings, ...model.warnings],
  };
}

/**
 * Prose supplement: what the picture tells beyond the structure.
 *
 * Deliberately a paragraph of its own after the flow text — whoever wants to
 * understand the process reads the flow first; whoever reviews reads on.
 */
function grcProse(model: GrcOverlayModel): string {
  const sentences: string[] = [];
  for (const banner of model.banners) {
    sentences.push(banner.signal.describe);
  }
  for (const arc of model.arcs) {
    sentences.push(arc.signal.describe);
  }
  const flagged = [...model.elements.values()].filter(
    (decoration) => decoration.descriptions.length > 0,
  );
  if (flagged.length > 0) {
    sentences.push(
      model.context.text.count("grc.textAlternative.flagged", flagged.length, {
        view: viewTitle(model.view, model.context.text),
      }),
    );
  }
  return sentences.join(" ");
}

/**
 * Builds the table as real DOM.
 *
 * As in the viewer, deliberately DOM and not a string: only then can
 * `axe-core` check that header cells, caption and row association are
 * correct.
 */
export function renderGrcTextAlternativeTable(
  alternative: GrcTextAlternative,
  options: {
    readonly caption?: string;
    readonly id?: string;
    /** [OP-546] Host text for caption and headers; English without one. */
    readonly text?: BpmnText;
  } = {},
): HTMLTableElement {
  const text = options.text ?? DEFAULT_BPMN_TEXT;
  const table = document.createElement("table");
  if (options.id) {
    table.id = options.id;
  }
  table.className = "arctos-grc-text-alternative";

  const caption = document.createElement("caption");
  caption.textContent =
    options.caption ??
    text.t("grc.textAlternative.caption", {
      notes: alternative.notes.join(" "),
    });
  table.appendChild(caption);

  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of [
    text.t("grc.textAlternative.column.number"),
    text.t("grc.textAlternative.column.name"),
    text.t("grc.textAlternative.column.type"),
    text.t("grc.textAlternative.column.lane"),
    text.t("grc.textAlternative.column.predecessors"),
    text.t("grc.textAlternative.column.successors"),
    ...alternative.columns.map((column) => column.header),
  ]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headRow.appendChild(th);
  }
  head.appendChild(headRow);
  table.appendChild(head);

  const body = document.createElement("tbody");
  for (const row of alternative.rows) {
    const tr = document.createElement("tr");
    tr.dataset["elementId"] = row.id;

    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = String(row.index);
    tr.appendChild(th);

    const values = [
      row.name || text.t("grc.textAlternative.unnamed"),
      row.typeLabel,
      row.container || "—",
      row.predecessors.length > 0 ? row.predecessors.join(", ") : "—",
      row.successors.length > 0 ? row.successors.join(", ") : "—",
      ...alternative.columns.map((column) => row.grc[column.layerId] ?? "—"),
    ];
    for (const value of values) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  table.appendChild(body);
  return table;
}
