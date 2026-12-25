/**
 * Types of the editor layer.
 *
 * The layer sits between the user's hand and the modelling layer. It holds
 * **no** model state of its own and knows **no** BPMN rules of its own: what
 * is allowed is answered by `rules` (from `src/modeling/BpmnRules.ts`), what
 * happens is carried out by `modeling`. Everything here is interaction.
 *
 * The services are deliberately typed via **structural** interfaces and not
 * via the classes from `diagram-js`: the runtime objects come from there, but
 * every service of this layer should also be testable over a stub — the same
 * decision that `src/modeling/types.ts` justifies.
 */

/// <reference lib="dom" />

import type {
  BpmnConnection,
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ModdleElement,
  Point,
} from "../modeling/types";

export type {
  BpmnConnection,
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ModdleElement,
  Point,
};

/**
 * Second axis from plan §2.4: does the interface show its controls even when
 * editing is not permitted?
 *
 * `full` shows them **disabled, with the reason** — right where `read`
 * follows from a missing permission (`processes/[id]`,
 * `readOnly = !canEdit`). `minimal` leaves them out — right where `read`
 * follows from the context (employee portal, version dialog); nobody wants
 * to see a permanently grey toolbar there.
 */
export type EditorChrome = "full" | "minimal";

/** Result of a rule query from `diagram-js`. */
export type RuleResult = boolean | string | null | undefined | object;

export interface RulesLike {
  allowed(action: string, context?: unknown): RuleResult;
}

export interface SelectionLike {
  get(): BpmnElement[];
  select(elements: BpmnElement | BpmnElement[] | null, add?: boolean): void;
  isSelected(element: BpmnElement): boolean;
  deselect(element: BpmnElement): void;
}

export interface ElementRegistryLike {
  get(id: string): BpmnElement | undefined;
  getAll(): BpmnElement[];
  getGraphics(element: BpmnElement | string): SVGElement | undefined;
}

export interface CanvasViewbox {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

export interface CanvasLike {
  getContainer(): HTMLElement;
  getRootElement(): BpmnParent;
  getGraphics(element: BpmnElement | string): SVGElement;
  viewbox(): CanvasViewbox;
  zoom(): number;
  scrollToElement(element: BpmnElement | string, padding?: number): void;
  hasMarker(element: BpmnElement | string, marker: string): boolean;
  addMarker(element: BpmnElement | string, marker: string): void;
  removeMarker(element: BpmnElement | string, marker: string): void;
}

export interface EventBusLike {
  on(
    event: string | string[],
    priorityOrCallback: number | ((event: never) => unknown),
    callback?: (event: never) => unknown,
  ): void;
  off(event: string | string[], callback: (event: never) => unknown): void;
  fire(event: string, payload?: unknown): unknown;
}

export interface CommandStackLike {
  execute(command: string, context: Record<string, unknown>): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
}

/** What the editor layer needs from the modelling layer — no more. */
export interface ModelingLike {
  createShape(
    shape: Record<string, unknown> | BpmnShape,
    position: Point,
    target: BpmnParent,
    hints?: Record<string, unknown>,
  ): BpmnShape;
  appendShape(
    source: BpmnShape,
    shape: Record<string, unknown> | BpmnShape,
    position: Point,
    target: BpmnParent,
    hints?: Record<string, unknown>,
  ): BpmnShape;
  connect(
    source: BpmnElement,
    target: BpmnElement,
    attrs?: Record<string, unknown>,
    hints?: Record<string, unknown>,
  ): BpmnConnection;
  removeElements(elements: BpmnElement[]): void;
  moveElements(
    shapes: BpmnElement[],
    delta: Point,
    target?: BpmnParent,
    hints?: Record<string, unknown>,
  ): void;
  resizeShape(shape: BpmnShape, newBounds: Bounds): void;
  updateLabel(element: BpmnElement, newLabel: string): void;
  updateProperties(
    element: BpmnElement,
    properties: Record<string, unknown>,
  ): void;
  updateWaypoints(connection: BpmnConnection, waypoints: Point[]): void;
  reconnectStart(
    connection: BpmnConnection,
    newSource: BpmnElement,
    docking: Point | Point[],
  ): void;
  reconnectEnd(
    connection: BpmnConnection,
    newTarget: BpmnElement,
    docking: Point | Point[],
  ): void;
  replaceShape(
    oldShape: BpmnShape,
    newData: Record<string, unknown>,
    hints?: Record<string, unknown>,
  ): BpmnShape;
  alignElements(elements: BpmnElement[], alignment: Alignment): void;
  distributeElements(groups: unknown[], axis: string, dimension: string): void;
  addLane(shape: BpmnShape, location?: "top" | "bottom"): void;
  removeLane(shape: BpmnShape): void;
  updateAttachment(shape: BpmnShape, newHost: BpmnShape | null): void;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Alignment =
  "top" | "right" | "bottom" | "left" | "center" | "middle";

export interface ElementFactoryLike {
  createShape(attrs: Record<string, unknown>): BpmnShape;
  createConnection(attrs: Record<string, unknown>): BpmnConnection;
  createLabel(attrs: Record<string, unknown>): BpmnShape;
}

export interface BpmnFactoryLike {
  create(
    type: string,
    attrs?: Record<string, unknown>,
    options?: { parent?: ModdleElement; id?: string },
  ): ModdleElement;
  nextId(type: string): string;
}

export interface AutoPlaceLike {
  append(
    source: BpmnShape,
    shape: BpmnShape | Record<string, unknown>,
    hints?: Record<string, unknown>,
  ): BpmnShape;
}

export interface DraggingLike {
  cancel(): void;
  active(): unknown;
}

export interface CreateLike {
  start(
    event: Event,
    elements: BpmnElement | BpmnElement[],
    context?: Record<string, unknown>,
  ): void;
}

export interface ConnectLike {
  start(
    event: Event | null,
    start: BpmnElement,
    connectionStart?: Point | Record<string, unknown>,
    autoActivate?: boolean,
  ): void;
}

export interface CopyPasteLike {
  copy(elements: BpmnElement[], hints?: { clip: boolean }): unknown;
  paste(context?: Record<string, unknown>): BpmnElement[] | undefined;
  duplicate(
    elements: BpmnElement[],
    context?: Record<string, unknown>,
  ): BpmnElement[] | undefined;
  cut(elements: BpmnElement[]): unknown;
}

export interface ClipboardLike {
  get(): unknown;
  isEmpty(): boolean;
}

export interface AlignElementsLike {
  trigger(elements: BpmnElement[], alignment: Alignment): void;
}

export interface DistributeElementsLike {
  trigger(elements: BpmnElement[], orientation: string): unknown;
}

export interface GridSnappingLike {
  snapValue(value: number, constraints?: unknown): number;
  isActive(): boolean;
  setActive(active: boolean): void;
}

/** Configuration of the editor layer (`config.editor` in the `didi` bootstrap). */
export interface EditorConfig {
  /** Does the set-up show its controls when not editing? */
  readonly chrome?: EditorChrome;
  /** Is editing in progress? Otherwise derived from the module list. */
  readonly editable?: boolean;
  /** Reason that a disabled palette states. */
  readonly disabledReason?: string;
  /** Grid step for moving by keyboard. */
  readonly gridStep?: number;
  /** Fine step size (Alt pressed). */
  readonly fineStep?: number;
  /** Add to or replace palette entries. */
  readonly paletteItems?: readonly PaletteItem[];
  /** Hide individual entries (IDs from the catalogue). */
  readonly hidePaletteItems?: readonly string[];
}

/** An entry of the curated palette. */
export interface PaletteItem {
  /** Stable identifier, also `data-action` in the DOM. */
  readonly id: string;
  /** BPMN type that is created. */
  readonly type: string;
  /** Human-readable name (German) — also the accessible name. */
  readonly title: string;
  /** Group of the palette. */
  readonly group: string;
  /** Event definition, if the type needs one. */
  readonly eventDefinitionType?: string | undefined;
  /** Further attributes of the graphical element (`isExpanded`, …). */
  readonly attrs?: Readonly<Record<string, unknown>> | undefined;
  /** CSS class for the icon. */
  readonly className?: string | undefined;
  /** Short description for the status announcement. */
  readonly description?: string | undefined;
}

export interface PaletteGroup {
  readonly id: string;
  readonly label: string;
}

/** A target of the type change. */
export interface ReplaceOption {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly eventDefinitionType?: string | undefined;
  readonly attrs?: Readonly<Record<string, unknown>> | undefined;
}
