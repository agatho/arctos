/**
 * `ModelingSession` — an editable diagram in one call.
 *
 * It is deliberately **production code and not test infrastructure**: the
 * same class will later carry the React facade (`<BpmnCanvas mode="edit">`,
 * plan §2.4), the shadow-compare run from §5.4 and the property-based tests
 * of another work strand. It is the only place where the module list, the
 * import and the access to the three trees come together — so that nobody
 * writes a fourth variant of it.
 *
 * `assertInvariants()` belongs to the session, not to the tests: the checker
 * needs all three trees, and only here are they together.
 */

/// <reference lib="dom" />

import Diagram from "diagram-js";
import type Canvas from "diagram-js/lib/core/Canvas.js";
import type CommandStack from "diagram-js/lib/command/CommandStack.js";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";

import { exportXml, importXml } from "../model/io";
import drawModule from "../draw/index";
import modelingModule from "./index";
import type { BpmnImporter, ImportDefinitionsResult } from "./importer";
import {
  checkInvariants,
  formatViolations,
  InvariantError,
  type InvariantCode,
  type InvariantViolation,
} from "./invariants";
import type { BpmnModeling } from "./Modeling";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnRoot,
  BpmnShape,
  ModdleElement,
} from "./types";

export interface ModelingSessionOptions {
  /** Container for the SVG. Without a DOM (pure model tests) a stub suffices. */
  readonly container?: HTMLElement;
  /** Additional `diagram-js` modules (Move, Resize, Bendpoints, …). */
  readonly additionalModules?: readonly unknown[];
  /** Fill in missing DI on import. Default `true`. */
  readonly repairMissingDi?: boolean;
  /** Invariant checks that do not apply to this session. */
  readonly ignoreInvariants?: readonly InvariantCode[];
}

export class ModelingSession {
  readonly diagram: Diagram;
  readonly canvas: Canvas;
  readonly elementRegistry: ElementRegistry;
  readonly eventBus: EventBus;
  readonly commandStack: CommandStack;
  readonly modeling: BpmnModeling;

  private importResult: ImportDefinitionsResult | undefined;

  constructor(private readonly options: ModelingSessionOptions = {}) {
    const container =
      options.container ??
      (typeof document !== "undefined"
        ? document.createElement("div")
        : undefined);

    this.diagram = new Diagram({
      canvas: container ? { container } : {},
      modules: [
        drawModule,
        modelingModule,
        ...(options.additionalModules ?? []),
      ] as never,
    });

    this.canvas = this.diagram.get<Canvas>("canvas");
    this.elementRegistry = this.diagram.get<ElementRegistry>("elementRegistry");
    this.eventBus = this.diagram.get<EventBus>("eventBus");
    this.commandStack = this.diagram.get<CommandStack>("commandStack");
    this.modeling = this.diagram.get<BpmnModeling>("modeling");
  }

  /** Loads BPMN XML into the session. */
  async importXml(xml: string): Promise<ImportDefinitionsResult> {
    const { definitions } = await importXml(xml);
    return this.importDefinitions(definitions);
  }

  importDefinitions(definitions: ModdleElement): ImportDefinitionsResult {
    const importer = this.diagram.get<BpmnImporter>("bpmnImporter");
    const result = importer.import(definitions, {
      repairMissingDi: this.options.repairMissingDi !== false,
    });
    this.importResult = result;
    return result;
  }

  /** Writes the current model state as BPMN XML. */
  async exportXml(): Promise<string> {
    return exportXml(this.definitions(), { preferPreservedSource: false });
  }

  definitions(): ModdleElement {
    const definitions = this.importResult?.definitions;
    if (!definitions) {
      throw new Error("No diagram is loaded in this session.");
    }
    return definitions;
  }

  root(): BpmnRoot {
    const root = this.importResult?.root;
    if (!root) {
      throw new Error("No diagram is loaded in this session.");
    }
    return root;
  }

  plane(): ModdleElement {
    const plane = this.importResult?.plane;
    if (!plane) {
      throw new Error("No diagram is loaded in this session.");
    }
    return plane;
  }

  get<T>(service: string): T {
    return this.diagram.get<T>(service);
  }

  element(id: string): BpmnElement {
    const element = this.elementRegistry.get(id) as BpmnElement | undefined;
    if (!element) {
      throw new Error(`There is no element with the id ${id}.`);
    }
    return element;
  }

  shape(id: string): BpmnShape {
    return this.element(id) as BpmnShape;
  }

  connection(id: string): BpmnConnection {
    return this.element(id) as BpmnConnection;
  }

  has(id: string): boolean {
    return this.elementRegistry.get(id) !== undefined;
  }

  undo(): void {
    this.commandStack.undo();
  }

  redo(): void {
    this.commandStack.redo();
  }

  /**
   * Findings of the invariant checker across all three trees — **without**
   * those the input file already brought with it.
   *
   * The subtraction is done per finding (code **and** element), not per
   * check: a second defect of the same kind on a different element is
   * reported. Only that way does the statement "this operation broke nothing"
   * remain reliable, even on a file that already brings a defect with it.
   */
  checkInvariants(): InvariantViolation[] {
    const violations = checkInvariants({
      definitions: this.definitions(),
      elementRegistry: this.elementRegistry as never,
      ignore: this.options.ignoreInvariants,
    });
    const baseline = new Set(this.preexistingViolations().map(keyOfViolation));
    if (baseline.size === 0) return violations;
    return violations.filter((v) => !baseline.has(keyOfViolation(v)));
  }

  /** Defects the input file already brought with it. */
  preexistingViolations(): readonly InvariantViolation[] {
    return this.importResult?.preexistingViolations ?? [];
  }

  /** Like {@link checkInvariants}, but throws — the call after every operation. */
  assertInvariants(label?: string): void {
    const violations = this.checkInvariants();
    if (violations.length === 0) return;
    const error = new InvariantError(violations);
    error.message = formatViolations(violations, label);
    throw error;
  }

  destroy(): void {
    this.diagram.destroy();
  }
}

/** Finding identity for subtracting the baseline: check **and** element. */
function keyOfViolation(violation: InvariantViolation): string {
  return `${violation.code}\u0000${violation.elementId ?? ""}`;
}

/** Convenient entry point: create a session and load XML. */
export async function createModelingSession(
  xml: string,
  options: ModelingSessionOptions = {},
): Promise<ModelingSession> {
  const session = new ModelingSession(options);
  await session.importXml(xml);
  return session;
}
