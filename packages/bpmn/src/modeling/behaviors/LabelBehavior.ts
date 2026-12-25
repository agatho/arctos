/**
 * Label behaviour (brief, item 7).
 *
 * `diagram-js`' `label-support` carries half the load: it moves labels with
 * their target and deletes them with it. What is missing is the BPMN question
 * **when there is one at all**:
 *
 *  - events, gateways, data objects and edges carry their label outside — but
 *    only if they have a name;
 *  - tasks and sub-processes carry it inside, i.e. no shape of its own at
 *    all;
 *  - if the name is cleared, the shape disappears again instead of remaining
 *    in the diagram and in the DI as an empty, invisible box.
 *
 * The last point is deliberately different from `bpmn-js`, where empty labels
 * survive as ghost boxes and leave `BPMNLabel` entries without content behind
 * on export.
 */

import CommandInterceptor from "diagram-js/lib/command/CommandInterceptor.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import {
  connectionLabelPosition,
  defaultLabelBounds,
  labelText,
  needsLabelShape,
} from "../labels";
import type { BpmnElement, BpmnParent, BpmnShape } from "../types";
import { boOf, isConnectionElement, isLabel } from "../util";

interface ModelingLike {
  createLabel(
    labelTarget: BpmnElement,
    position: { x: number; y: number },
    label: Record<string, unknown>,
    parent?: BpmnParent,
  ): BpmnShape;
  removeShape(shape: BpmnShape): void;
}

export class LabelBehavior extends CommandInterceptor {
  static $inject = ["eventBus", "modeling"];

  constructor(
    eventBus: EventBus,
    private readonly modeling: ModelingLike,
  ) {
    super(eventBus);

    this.postExecute(
      ["shape.create", "connection.create"],
      (event: { context?: Record<string, unknown> }) => {
        const context = event.context;
        if (!context) return;
        const element = (context["shape"] ?? context["connection"]) as
          BpmnElement | undefined;
        if (!element || isLabel(element)) return;
        this.ensureLabel(element);
      },
    );

    this.postExecute(
      "element.updateLabel",
      (event: { context?: Record<string, unknown> }) => {
        const context = event.context;
        const element = context?.["element"] as BpmnElement | undefined;
        if (!element) return;
        const target = isLabel(element)
          ? ((element as BpmnShape).labelTarget ?? element)
          : element;
        this.ensureLabel(target);
      },
    );
  }

  /** Creates or removes the label shape — depending on the text. */
  private ensureLabel(element: BpmnElement): void {
    const existing = Array.isArray(element.labels)
      ? element.labels[0]
      : undefined;
    const wanted = needsLabelShape(element);

    if (wanted && !existing) {
      const position = isConnectionElement(element)
        ? connectionLabelPosition(element)
        : centerOf(defaultLabelBounds(element));
      this.modeling.createLabel(
        element,
        position,
        {
          id: `${element.id}_label`,
          businessObject: boOf(element),
          type: "label",
        },
        element.parent,
      );
      return;
    }

    if (!wanted && existing) {
      this.modeling.removeShape(existing);
    }
  }
}

function centerOf(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}): { x: number; y: number } {
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

/** Tests only: does this element have the label state it should have? */
export function labelStateIsConsistent(element: BpmnElement): boolean {
  const labels = Array.isArray(element.labels) ? element.labels : [];
  const wanted = needsLabelShape(element);
  if (wanted) return labels.length === 1;
  return labels.length === 0 || labelText(boOf(element)).trim() !== "";
}

export default LabelBehavior;
