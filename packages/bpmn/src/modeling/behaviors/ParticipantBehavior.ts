/**
 * The transition process diagram ↔ collaboration diagram.
 *
 * BPMN knows two roots for the same picture: a diagram without pools shows a
 * `bpmn:Process`, a diagram with pools a `bpmn:Collaboration`. The user
 * notices none of this — they drag a pool onto the canvas. The modelling
 * layer has to take care of the root change behind it, otherwise a pool
 * arises that is in the editor and missing from the file (Plan §2.3.1).
 *
 * Both directions run as a **composite command**: a small command with a
 * hand-written way back (`root.rebind`, three references) plus ordinary
 * modelling operations for everything else. A single `undo` reverts the whole
 * transition.
 *
 * **Way there** (first pool):
 *   1. create a `bpmn:Collaboration`, rebind the root to it;
 *   2. the new participant gets the **existing** process as `processRef` —
 *      not a new one, otherwise the previous content would hang on a process
 *      that nobody displays any more;
 *   3. everything that previously lay on the root moves into the pool.
 *
 * **Way back** (last pool is deleted):
 *   1. the content of the pool moves onto the root — **before** the delete
 *      cascade, otherwise `DeleteShapeHandler` takes it along;
 *   2. rebind the root back to the process, remove the collaboration.
 */

import CommandInterceptor from "diagram-js/lib/command/CommandInterceptor.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import type { BpmnFactory } from "../BpmnFactory";
import { planeFor } from "../di";
import { processOfParticipant } from "../cmd/RootRebindHandler";
import type {
  BpmnElement,
  BpmnParent,
  BpmnRoot,
  BpmnShape,
  ModdleElement,
} from "../types";
import { asArray, boOf, is, isShapeElement } from "../util";

const HIGH_PRIORITY = 2000;

interface ModelingLike {
  moveElements(
    shapes: BpmnElement[],
    delta: { x: number; y: number },
    target?: BpmnParent,
    hints?: Record<string, unknown>,
  ): void;
}

interface CommandStackLike {
  execute(command: string, context: Record<string, unknown>): void;
}

interface CanvasLike {
  getRootElement(): unknown;
}

export class ParticipantBehavior extends CommandInterceptor {
  static $inject = [
    "eventBus",
    "modeling",
    "commandStack",
    "canvas",
    "bpmnFactory",
  ];

  constructor(
    eventBus: EventBus,
    private readonly modeling: ModelingLike,
    private readonly commandStack: CommandStackLike,
    private readonly canvas: CanvasLike,
    private readonly bpmnFactory: BpmnFactory,
  ) {
    super(eventBus);

    this.preExecute(
      "shape.create",
      HIGH_PRIORITY,
      (event: { context?: Record<string, unknown> }) => {
        const context = event.context;
        if (!context) return;
        this.onCreateParticipant(context);
      },
    );

    this.postExecute(
      "shape.create",
      (event: { context?: Record<string, unknown> }) => {
        const context = event.context;
        if (!context) return;
        this.movePreviousContentIntoPool(context);
      },
    );

    this.preExecute(
      "shape.delete",
      HIGH_PRIORITY,
      (event: { context?: Record<string, unknown> }) => {
        const context = event.context;
        if (!context) return;
        this.onDeleteLastParticipant(context);
      },
    );
  }

  // -------------------------------------------------------------------------
  // Way there
  // -------------------------------------------------------------------------

  private onCreateParticipant(context: Record<string, unknown>): void {
    const shape = context["shape"] as BpmnShape | undefined;
    const bo = boOf(shape);
    if (!shape || !bo || !is(bo, "bpmn:Participant")) return;

    const root = this.root();
    const rootBo = boOf(root);
    if (!rootBo || !is(rootBo, "bpmn:Process")) return;

    const definitions = this.bpmnFactory.getDefinitions();
    const plane = definitions ? planeFor(definitions, rootBo) : undefined;
    if (!definitions || !plane) return;

    // The previous content of the root must be captured **before** the
    // rebinding: afterwards the root is a collaboration, and what lies there
    // could no longer be classified semantically.
    context["__previousRootChildren"] = [...(root.children ?? [])].filter(
      (child) => child !== shape,
    );

    const collaboration = this.bpmnFactory.create(
      "bpmn:Collaboration",
      {},
      { parent: definitions },
    );

    this.commandStack.execute("root.rebind", {
      root,
      plane,
      definitions,
      newBo: collaboration,
      addToRootElements: collaboration,
    });

    // The pool takes over the existing process. Without that, the updater
    // would create a second one, and the previous content would hang on a
    // process that no level shows any more.
    if (bo["processRef"] === undefined) bo["processRef"] = rootBo;
  }

  private movePreviousContentIntoPool(context: Record<string, unknown>): void {
    const shape = context["shape"] as BpmnShape | undefined;
    const previous = context["__previousRootChildren"] as
      BpmnElement[] | undefined;
    if (!shape || !previous || previous.length === 0) return;

    // Labels move with their target; moving them individually would lead to
    // double shifts.
    const movable = previous.filter(
      (element) => (element as BpmnShape).labelTarget === undefined,
    );
    if (movable.length === 0) return;
    this.modeling.moveElements(movable, { x: 0, y: 0 }, shape, {
      autoResize: false,
    });
  }

  // -------------------------------------------------------------------------
  // Way back
  // -------------------------------------------------------------------------

  private onDeleteLastParticipant(context: Record<string, unknown>): void {
    const shape = context["shape"] as BpmnShape | undefined;
    const bo = boOf(shape);
    if (!shape || !bo || !is(bo, "bpmn:Participant")) return;

    const root = this.root();
    const rootBo = boOf(root);
    if (!rootBo || !is(rootBo, "bpmn:Collaboration")) return;

    // Only if it is the last pool.
    const remaining = (root.children ?? []).filter(
      (child) => child !== shape && is(boOf(child), "bpmn:Participant"),
    );
    if (remaining.length > 0) return;

    const process = processOfParticipant(bo);
    if (!process) return;

    const definitions = this.bpmnFactory.getDefinitions();
    const plane = definitions ? planeFor(definitions, rootBo) : undefined;
    if (!definitions || !plane) return;

    // (1) **First** rebind the root, then move the content.
    //
    // The order is not arbitrary: `semanticContainerOf` reads the container
    // from the `businessObject` of the root. If the content were moved
    // first, the root would still be the collaboration — and the updater
    // would write the nodes into `collaboration.flowElements`, a property
    // the schema does not know and that the export silently drops. After the
    // rebinding the root is the process in which the nodes are anyway; the
    // move is then semantically a no-op and graphically exactly what it
    // should be.
    this.commandStack.execute("root.rebind", {
      root,
      plane,
      definitions,
      newBo: process,
      removeFromRootElements: rootBo,
    });

    // (2) Rescue the content — before the delete cascade. Lanes go with the pool.
    const content = [...(shape.children ?? [])].filter(
      (child) =>
        isShapeElement(child) &&
        !is(boOf(child), "bpmn:Lane") &&
        (child as BpmnShape).labelTarget === undefined,
    );
    if (content.length > 0) {
      this.modeling.moveElements(content, { x: 0, y: 0 }, root, {
        autoResize: false,
      });
    }
  }

  private root(): BpmnRoot {
    return this.canvas.getRootElement() as BpmnRoot;
  }
}

export default ParticipantBehavior;

/** The pools of a diagram — for rules and tests. */
export function participantsOf(root: BpmnParent | undefined): BpmnShape[] {
  const children = (root as BpmnShape | undefined)?.children ?? [];
  return children.filter(
    (child): child is BpmnShape =>
      isShapeElement(child) && is(boOf(child), "bpmn:Participant"),
  );
}

/** All `bpmn:Participant` of a moddle document. */
export function semanticParticipants(
  collaboration: ModdleElement,
): ModdleElement[] {
  return asArray(collaboration["participants"]);
}
