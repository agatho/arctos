/**
 * `BpmnModeling` — the public operating surface of the modelling layer.
 *
 * Extends `diagram-js`' `Modeling` with the commands BPMN needs and that do
 * not exist there: change properties, label, add/split/remove lanes. The
 * generic commands (`createShape`, `moveShape`, `resizeShape`, `connect`,
 * `removeElements`, `reconnect`, …) come from there unchanged — plan §2.2:
 * `CommandStack` **including undo/redo** is not rebuilt.
 *
 * One addition matters in substance: `connect` asks the rules **which** kind
 * of edge is created between two elements. Without that, every caller
 * (palette, context pad, keyboard, import) would have to repeat this decision
 * — and that is exactly where the message flows come from that are really
 * sequence flows.
 */

import BaseModeling from "diagram-js/lib/features/modeling/Modeling.js";
import type CommandStack from "diagram-js/lib/command/CommandStack.js";
import type ElementFactory from "diagram-js/lib/core/ElementFactory.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import UpdateLabelHandler from "./cmd/UpdateLabelHandler";
import UpdatePropertiesHandler from "./cmd/UpdatePropertiesHandler";
import {
  AddLaneHandler,
  RemoveLaneHandler,
  SplitLaneHandler,
} from "./cmd/LaneHandlers";
import ReplaceShapeHandler from "./cmd/ReplaceShapeHandler";
import RootRebindHandler from "./cmd/RootRebindHandler";
import type { LaneLocation } from "./lanes";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnShape,
  ModdleElement,
} from "./types";
import { boOf } from "./util";

interface RulesLike {
  allowed(action: string, context?: unknown): unknown;
}

interface CommandStackLike {
  execute(command: string, context: Record<string, unknown>): void;
}

export class BpmnModeling extends BaseModeling {
  static override $inject = [
    "eventBus",
    "elementFactory",
    "commandStack",
    "rules",
  ];

  private readonly stack: CommandStackLike;

  constructor(
    eventBus: EventBus,
    elementFactory: ElementFactory,
    commandStack: CommandStack,
    private readonly rules: RulesLike,
  ) {
    super(eventBus, elementFactory, commandStack);
    this.stack = commandStack as unknown as CommandStackLike;
  }

  override getHandlers(): Map<string, never> {
    const handlers = super.getHandlers() as unknown as Record<string, unknown>;
    return {
      ...handlers,
      "element.updateProperties": UpdatePropertiesHandler,
      // Replaces the generic handler of `diagram-js`: a type change in BPMN
      // is not a mere swap (properties, extensionElements, attachers, ID) —
      // see `cmd/ReplaceShapeHandler.ts`.
      "shape.replace": ReplaceShapeHandler,
      "element.updateLabel": UpdateLabelHandler,
      "root.rebind": RootRebindHandler,
      "lane.add": AddLaneHandler,
      "lane.split": SplitLaneHandler,
      "lane.remove": RemoveLaneHandler,
    } as unknown as Map<string, never>;
  }

  /**
   * Moves a shape — **together with everything attached to it**.
   *
   * [ARCTOS-FULL-2026-08-31 · OP-040] `diagram-js` separates two levels here:
   * `shape.move` moves exactly one shape, and `label-support` as well as
   * `attach-support` hang on the composite `elements.move`. Whoever calls
   * `moveShape` leaves the external label and every boundary event where they
   * are. `bpmn-js` has the same property, and `STUFE2-A1-MODELING.md` §7
   * item 7 calls it "only partially viable" and demands discipline from the
   * caller: "Operation paths must use `moveElements`, not `moveShape`."
   *
   * A rule that every caller has to remember is not a rule. The defect is
   * also of the unpleasant kind: a label left behind at the old position looks
   * like the label of another element — visible, but easy to overlook, and
   * permanently wrong in the DI. No invariant catches it, because the result
   * is well-formed BPMN.
   *
   * That is why the layer decides, not the caller: if the shape has labels or
   * attachers, the move runs via `moveElements` and takes them along. If it
   * has none — by far the more common case — it stays with the simple
   * `shape.move`, so that an undo goes back exactly one step.
   *
   * Measured on `synth-all-event-types`: `moveShape(E_Start_Message, +120/+40)`
   * left the label at x=125 while the event moved to x=245; on
   * `synth-boundary-events`, `Boundary_Timer` stayed at y=272 while its host
   * went to y=332.
   */
  override moveShape(
    shape: BpmnShape,
    delta: { x: number; y: number },
    newParent?: unknown,
    newParentIndex?: unknown,
    hints?: Record<string, unknown>,
  ): void {
    // In `diagram-js`, `newParentIndex` carries either an index **or** the
    // hints — the signature is overloaded there.
    const passedHints =
      typeof newParentIndex === "object" && newParentIndex !== null
        ? (newParentIndex as Record<string, unknown>)
        : hints;

    // **The termination condition.** `MoveHelper.moveClosure` — the inner part
    // of `elements.move` — calls this `moveShape` for *every* shape, and does
    // so with `{ recurse: false, layout: false }`. Without this check the
    // redirect below would call `moveElements` again and the two levels would
    // circle each other (measured: `RangeError: Maximum call stack size
    // exceeded`). `recurse === false` means "a composite move is already
    // running, this is its inner part" — and there `shape.move` is exactly
    // right, because `label-support` and `attach-support` hang on the outer
    // level.
    const insideComposite = passedHints?.["recurse"] === false;

    const baggage =
      !insideComposite &&
      ((Array.isArray(shape.labels) && shape.labels.length > 0) ||
        (Array.isArray(shape.attachers) && shape.attachers.length > 0));

    if (!baggage) {
      super.moveShape(
        shape as never,
        delta as never,
        newParent as never,
        newParentIndex as never,
        hints as never,
      );
      return;
    }

    // `elements.move` does not know `newParentIndex`. That is no loss: the
    // index orders siblings in the SVG, and a shape with attachments is never
    // inserted at a specific position in the child list — it is moved.
    // An explicitly passed index would silently disappear here, which is why
    // it is part of the error case instead of a silent assumption.
    if (typeof newParentIndex === "number") {
      throw new Error(
        `moveShape(${shape.id}, …, newParentIndex) is not defined for a shape with ` +
          "a label or attachers — the composite path via elements.move has no " +
          "child index. Use moveElements and set the order separately.",
      );
    }
    this.moveElements(
      [shape] as never,
      delta as never,
      newParent as never,
      passedHints as never,
    );
  }

  /**
   * Connects two elements with the kind of edge the rules suggest.
   * If they suggest none, nothing is created — silently creating a sequence
   * flow would be the convenient and wrong way.
   */
  override connect(
    source: BpmnElement,
    target: BpmnElement,
    attrs?: Record<string, unknown>,
    hints?: Record<string, unknown>,
  ): BpmnConnection {
    const suggestion = this.rules.allowed("connection.create", {
      source,
      target,
    }) as { type?: string } | boolean | null;

    let type = attrs?.["type"];
    if (
      typeof type !== "string" &&
      suggestion &&
      typeof suggestion === "object"
    ) {
      type = suggestion.type;
    }
    if (typeof type !== "string") {
      throw new Error(
        `The BPMN rules allow no connection between ${source.id} and ${target.id}.`,
      );
    }

    return super.connect(
      source as never,
      target as never,
      { ...attrs, type } as never,
      hints as never,
    ) as unknown as BpmnConnection;
  }

  /**
   * Type change of an element.
   *
   * `newData.type` is the target type; `eventDefinitionType` sets the event
   * definition at the same time. The ID is preserved, because ARCTOS refers
   * to BPMN elements from the database via it — `hints.newId` switches that
   * off.
   */
  override replaceShape(
    oldShape: BpmnShape,
    newData: Record<string, unknown>,
    hints?: Record<string, unknown>,
  ): BpmnShape {
    const context: Record<string, unknown> = { oldShape, newData, hints };
    this.stack.execute("shape.replace", context);
    return context["newShape"] as BpmnShape;
  }

  /** Change semantic properties of an element (incl. `id`). */
  updateProperties(
    element: BpmnElement,
    properties: Record<string, unknown>,
  ): void {
    this.stack.execute("element.updateProperties", { element, properties });
  }

  /**
   * Change properties of any moddle object below the element — for example
   * an `arctos:grcMetadata`. Separate, so that a properties panel does not
   * have to pretend the businessObject is the target.
   */
  updateModdleProperties(
    element: BpmnElement,
    moddleElement: ModdleElement,
    properties: Record<string, unknown>,
  ): void {
    this.stack.execute("element.updateProperties", {
      element,
      moddleElement,
      properties,
    });
  }

  /** Set the label; creates or removes the external label shape. */
  updateLabel(element: BpmnElement, newLabel: string): void {
    this.stack.execute("element.updateLabel", { element, newLabel });
  }

  /** Insert a lane above/below (or left/right of) `shape`. */
  addLane(shape: BpmnShape, location: LaneLocation = "bottom"): void {
    this.stack.execute("lane.add", { shape, location });
  }

  /** Split a lane (or lane-less pool) into `count` strips. */
  splitLane(shape: BpmnShape, count: number): void {
    this.stack.execute("lane.split", { shape, count });
  }

  /** Remove a lane and close the gap. */
  removeLane(shape: BpmnShape): void {
    this.stack.execute("lane.remove", { shape });
  }

  /** The BPMN type of an element — a convenience for callers. */
  typeOf(element: BpmnElement): string {
    return boOf(element)?.$type ?? "";
  }
}

export default BpmnModeling;
