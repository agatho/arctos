/// <reference lib="dom" />

import type { Scene } from "../draw/scene";
import {
  getEventDefinitionLabel,
  getEventDefinitionType,
  getLabelText,
  getTypeLabel,
} from "../draw/semantic";
import type { BpmnShape } from "../draw/types";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import { buildGraphOrder, findContainerLabel, type GraphOrder } from "./order";

/**
 * Textual alternative to the image (plan §4.3, WCAG 1.1.1 and 1.4.10).
 *
 * Two forms from the same source:
 * - a **table** (no., name, type, lane, predecessors, successors)
 * - a **prose** description of the flow
 *
 * The numbering is the same as the keyboard order (`order.ts`), so that
 * "step 7" means the same thing in the diagram and in the table.
 */

export interface TextAlternativeRow {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly typeLabel: string;
  readonly container: string;
  readonly predecessors: readonly string[];
  readonly successors: readonly string[];
}

export interface TextAlternativeModel {
  readonly rows: readonly TextAlternativeRow[];
  readonly prose: string;
  readonly warnings: readonly string[];
}

function displayName(shape: BpmnShape, text: BpmnText): string {
  const name = getLabelText(shape);
  if (name) {
    return name;
  }
  const definition = getEventDefinitionType(shape.businessObject);
  const definitionLabel =
    definition === "none"
      ? ""
      : ` (${getEventDefinitionLabel(definition, text)})`;
  return `${getTypeLabel(shape.type, text)}${definitionLabel} ${shape.id}`;
}

export function buildTextAlternative(
  scene: Scene,
  order?: GraphOrder,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): TextAlternativeModel {
  const graph = order ?? buildGraphOrder(scene);

  const rows: TextAlternativeRow[] = graph.nodes.map((node) => {
    const shape = node.shape;
    const definition = getEventDefinitionType(shape.businessObject);
    const typeLabel =
      definition === "none"
        ? getTypeLabel(shape.type, text)
        : `${getTypeLabel(shape.type, text)}, ${getEventDefinitionLabel(definition, text)}`;

    return {
      index: node.index,
      id: shape.id,
      name: getLabelText(shape),
      type: shape.type,
      typeLabel,
      container: findContainerLabel(scene, shape) ?? "",
      predecessors: node.incoming
        .map((connection) =>
          connection.source ? displayName(connection.source, text) : "?",
        )
        .sort(),
      successors: node.outgoing
        .map((connection) =>
          connection.target ? displayName(connection.target, text) : "?",
        )
        .sort(),
    };
  });

  return {
    rows,
    prose: buildProse(scene, graph, text),
    warnings: scene.warnings,
  };
}

/**
 * Prose form of the flow.
 *
 * Deliberately sober and schematic: the text is meant to be copyable into
 * procedure documentation, not to sound literary.
 */
function buildProse(scene: Scene, graph: GraphOrder, text: BpmnText): string {
  if (graph.nodes.length === 0) {
    return text.t("viewer.textAlternative.empty");
  }

  const sentences: string[] = [];
  const starts = graph.nodes.filter(
    (node) => node.shape.type === "bpmn:StartEvent",
  );
  if (starts.length === 1 && starts[0]) {
    sentences.push(
      text.t("viewer.textAlternative.startsWith", {
        name: displayName(starts[0].shape, text),
      }),
    );
  } else if (starts.length > 1) {
    sentences.push(
      text.t("viewer.textAlternative.starts", {
        n: starts.length,
        names: starts
          .map((node) =>
            text.t("viewer.quoted", { text: displayName(node.shape, text) }),
          )
          .join(", "),
      }),
    );
  } else {
    sentences.push(text.t("viewer.textAlternative.noStart"));
  }

  for (const node of graph.nodes) {
    const shape = node.shape;
    if (shape.type === "bpmn:Lane" || shape.type === "bpmn:Participant") {
      continue;
    }
    const container = findContainerLabel(scene, shape);
    const where = container ? ` (${container})` : "";
    const successors = node.outgoing;
    const step = { index: node.index, name: displayName(shape, text), where };

    if (successors.length === 0) {
      sentences.push(text.t("viewer.textAlternative.stepEnds", step));
      continue;
    }
    if (successors.length === 1 && successors[0]) {
      const target = successors[0].target;
      sentences.push(
        text.t("viewer.textAlternative.stepLeadsTo", {
          ...step,
          target: target
            ? displayName(target, text)
            : text.t("viewer.textAlternative.unknownTarget"),
        }),
      );
      continue;
    }
    const branches = successors
      .map((connection) => {
        const label = getLabelText(connection);
        const target = connection.target
          ? displayName(connection.target, text)
          : text.t("viewer.textAlternative.unknown");
        return label
          ? text.t("viewer.textAlternative.branchLabelled", { label, target })
          : text.t("viewer.textAlternative.branch", { target });
      })
      .join(", ");
    sentences.push(
      text.t("viewer.textAlternative.stepBranches", {
        ...step,
        n: successors.length,
        branches,
      }),
    );
  }

  return sentences.join(" ");
}

/**
 * Builds the table as real DOM — not as a string.
 *
 * Reason: only that way can `axe-core` check that header cells, caption and
 * row association are right. A string would be a test that proves nothing.
 */
export function renderTextAlternativeTable(
  model: TextAlternativeModel,
  options: { caption?: string; id?: string; text?: BpmnText } = {},
): HTMLTableElement {
  const text = options.text ?? DEFAULT_BPMN_TEXT;
  const table = document.createElement("table");
  if (options.id) {
    table.id = options.id;
  }
  table.className = "arctos-bpmn-text-alternative";

  const caption = document.createElement("caption");
  caption.textContent =
    options.caption ?? text.t("viewer.textAlternative.caption");
  table.appendChild(caption);

  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of [
    text.t("viewer.textAlternative.column.index"),
    text.t("viewer.textAlternative.column.name"),
    text.t("viewer.textAlternative.column.type"),
    text.t("viewer.textAlternative.column.container"),
    text.t("viewer.textAlternative.column.predecessors"),
    text.t("viewer.textAlternative.column.successors"),
  ]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headRow.appendChild(th);
  }
  head.appendChild(headRow);
  table.appendChild(head);

  const body = document.createElement("tbody");
  for (const row of model.rows) {
    const tr = document.createElement("tr");
    tr.dataset["elementId"] = row.id;

    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = String(row.index);
    tr.appendChild(th);

    for (const value of [
      row.name || text.t("viewer.textAlternative.unnamed"),
      row.typeLabel,
      row.container || "—",
      row.predecessors.length > 0 ? row.predecessors.join(", ") : "—",
      row.successors.length > 0 ? row.successors.join(", ") : "—",
    ]) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  table.appendChild(body);
  return table;
}
