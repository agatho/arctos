/**
 * Import: moddle tree + DI → `diagram-js` element tree.
 *
 * The viewer (`src/draw/scene.ts`) builds a **flat** scene from the same
 * data — that is enough for drawing. It is not enough for *editing*: a
 * modelling layer needs the real nesting, because every operation asks
 * "which container is this in?" (`flowElements`), "which pool?" (sequence vs.
 * message flow) and "on which host?" (boundary events). That is why a tree
 * with `parent`/`children`, `host`/`attachers` and `labelTarget` is built
 * here.
 *
 * ## Two deliberate interventions
 *
 * **1. Missing DI is filled in.** The corpus contains files without a
 * `BPMNPlane`, with incomplete DI and with `BPMNShape`s without bounds
 * (`repo-parser-no-di-section`, `repo-parser-partial-di`,
 * `synth-without-di-section`). Without filling in, such a diagram would have
 * elements that are in the model and visible on no plane — the invariant
 * checker reports that as `DI_MISSING`, and rightly so. The addition is
 * covered by Z-C: the output *may* contain more than the input. It can be
 * switched off (`repairMissingDi: false`), so that a pure round-trip
 * measurement run is not distorted by it.
 *
 * **2. Unusable elements are reported, not swallowed.** A sequence flow
 * whose `sourceRef` `moddle` silently discarded while reading
 * (SPIKE-ENTSCHEIDUNG, cause 2) gets no graphical element and appears as a
 * warning. It stays in the semantic tree and is written back unchanged on
 * export — swallowing it would be data loss, displaying it would be a lie.
 */

import type Canvas from "diagram-js/lib/core/Canvas.js";
import type { BpmnFactory } from "./BpmnFactory";
import type { BpmnElementFactory } from "./ElementFactory";
import {
  addDi,
  boundsOf,
  buildDiIndex,
  isCollapsedDi,
  labelBoundsOf,
  planeOfDiagram,
  planesOf,
  waypointsOf,
} from "./di";
import { fixImportDockings } from "./docking";
import { checkInvariants, type InvariantViolation } from "./invariants";
import { externalLabelBounds, hasExternalLabel, labelText } from "./labels";
import type {
  Bounds,
  BpmnConnection,
  BpmnElement,
  BpmnParent,
  BpmnRoot,
  BpmnShape,
  ModdleElement,
  Point,
} from "./types";
import {
  addToContainer,
  asArray,
  is,
  isModdleElement,
  setProperty,
} from "./util";
import { defaultSize } from "./BpmnFactory";
import { DEFAULT_BPMN_TEXT, textFrom, type BpmnText } from "../i18n/text";

export interface ImportDefinitionsOptions {
  /** Which `BPMNDiagram` plane is drawn. */
  readonly diagramIndex?: number;
  /** Fill in missing DI entries. Default `true`, see header comment. */
  readonly repairMissingDi?: boolean;
  /**
   * Complete `incoming`/`outgoing` from `sourceRef`/`targetRef`.
   * Default `true`, see {@link normalizeFlowRefs}.
   */
  readonly normalizeFlowRefs?: boolean;
}

export interface ImportDefinitionsResult {
  readonly definitions: ModdleElement;
  readonly root: BpmnRoot;
  readonly plane: ModdleElement;
  readonly warnings: readonly string[];
  readonly elementCount: number;
  /**
   * Invariant violations the **input file** already brought with it.
   *
   * They are collected *after* the import has repaired what is repairable,
   * and serve as a baseline: `ModelingSession.checkInvariants()` subtracts
   * exactly these findings. That way the checker reports what the modelling
   * layer broke, and not what the file brought with it — without a whole
   * check having to be switched off for it.
   *
   * The most common case is cause 2 from the spike evaluation: a
   * `BPMNShape` whose `bpmnElement` IDREF `moddle` silently discarded while
   * reading. After reading it can no longer be repaired — the pointer is
   * gone — but it is not the work of this layer either.
   */
  readonly preexistingViolations: readonly InvariantViolation[];
}

interface Services {
  canvas: Canvas;
  elementFactory: BpmnElementFactory;
  bpmnFactory: BpmnFactory;
  /**
   * [OP-546] Text of the errors that end an import. They reach the user: the
   * web canvas shows the message of a failed load. English when absent.
   */
  text?: BpmnText;
}

interface OptionalInjector {
  get<T>(name: string, strict?: boolean): T | null;
}

export class BpmnImporter {
  static $inject = ["canvas", "elementFactory", "bpmnFactory", "injector"];

  private readonly text: BpmnText;

  constructor(
    private readonly canvas: Canvas,
    private readonly elementFactory: BpmnElementFactory,
    private readonly bpmnFactory: BpmnFactory,
    injector?: OptionalInjector | null,
  ) {
    this.text = textFrom(injector);
  }

  import(
    definitions: ModdleElement,
    options: ImportDefinitionsOptions = {},
  ): ImportDefinitionsResult {
    return importDefinitions(
      definitions,
      {
        canvas: this.canvas,
        elementFactory: this.elementFactory,
        bpmnFactory: this.bpmnFactory,
        text: this.text,
      },
      options,
    );
  }
}

export default BpmnImporter;

// ---------------------------------------------------------------------------

export function importDefinitions(
  definitions: ModdleElement,
  services: Services,
  options: ImportDefinitionsOptions = {},
): ImportDefinitionsResult {
  const { canvas, elementFactory, bpmnFactory } = services;
  const text = services.text ?? DEFAULT_BPMN_TEXT;
  const warnings: string[] = [];
  const repair = options.repairMissingDi !== false;

  bpmnFactory.setDefinitions(definitions);
  if (options.normalizeFlowRefs !== false) {
    normalizeFlowRefs(definitions, warnings);
  }

  const plane = resolvePlane(
    definitions,
    bpmnFactory,
    options,
    warnings,
    repair,
    text,
  );
  const rootBo = isModdleElement(plane["bpmnElement"])
    ? plane["bpmnElement"]
    : undefined;
  if (!rootBo) {
    throw new Error(text.t("modeling.import.planeWithoutRoot"));
  }

  const di = buildDiIndex(definitions);
  const cursor = new PlacementCursor();

  const ensureDi = (
    bo: ModdleElement,
    hint?: Bounds,
  ): ModdleElement | undefined => {
    const existing = di.get(bo);
    if (existing) {
      if (existing.$type === "bpmndi:BPMNShape" && !boundsOf(existing)) {
        if (!repair) return undefined;
        bpmnFactory.setBounds(
          existing,
          hint ?? cursor.next(defaultSize(bo.$type)),
        );
        warnings.push(`BPMNShape for ${String(bo.id)} had no bounds — added.`);
      }
      return existing;
    }
    if (!repair) return undefined;
    warnings.push(`${bo.$type} ${String(bo.id)} had no DI — added.`);
    const created = bpmnFactory.createDiShape(
      bo,
      hint ?? cursor.next(defaultSize(bo.$type)),
    );
    addDi(plane, created);
    di.set(bo, created);
    return created;
  };

  const ensureEdgeDi = (
    bo: ModdleElement,
    waypoints: readonly Point[],
  ): ModdleElement | undefined => {
    const existing = di.get(bo);
    if (existing) {
      if (waypointsOf(existing).length < 2) {
        if (!repair) return undefined;
        bpmnFactory.setWaypoints(existing, waypoints);
        warnings.push(
          `BPMNEdge for ${String(bo.id)} had < 2 waypoints — added.`,
        );
      }
      return existing;
    }
    if (!repair) return undefined;
    warnings.push(`${bo.$type} ${String(bo.id)} had no DI — added.`);
    const created = bpmnFactory.createDiEdge(bo, waypoints);
    addDi(plane, created);
    di.set(bo, created);
    return created;
  };

  // --- Root ---------------------------------------------------------------
  const root = elementFactory.createRootFor(rootBo, {
    id: typeof rootBo.id === "string" ? rootBo.id : "__root",
    di: plane,
  });
  canvas.setRootElement(root as never);

  const byBo = new Map<ModdleElement, BpmnElement>();
  const pendingConnections: Array<{ bo: ModdleElement; parent: BpmnParent }> =
    [];
  const pendingLabels: Array<BpmnElement> = [];

  // --- Shapes -------------------------------------------------------------

  const addShape = (
    bo: ModdleElement,
    parent: BpmnParent,
    host?: BpmnShape,
  ): BpmnShape | undefined => {
    const diElement = ensureDi(bo);
    const bounds = diElement ? boundsOf(diElement) : undefined;
    if (!bounds) {
      warnings.push(
        `${bo.$type} ${String(bo.id)} has no drawable bounds — skipped.`,
      );
      return undefined;
    }
    const shape = elementFactory.createShapeFor(bo, {
      ...bounds,
      di: diElement,
      collapsed: isCollapsedDi(diElement) ? true : undefined,
      ...(host ? { host } : {}),
    });
    canvas.addShape(shape as never, parent as never);
    byBo.set(bo, shape);
    if (hasExternalLabel(bo) && labelText(bo).trim() !== "") {
      pendingLabels.push(shape);
    }
    return shape;
  };

  /** A container carrying `flowElements`, with its lanes and children. */
  const buildContainer = (
    container: ModdleElement,
    parent: BpmnParent,
  ): void => {
    // Lanes first — they are the background and siblings of the nodes.
    for (const laneSet of asArray(container["laneSets"])) {
      buildLaneSet(laneSet, parent);
    }

    const nodes = asArray(container["flowElements"]);
    // Two passes: hosts first, then attachers. A boundary event whose host
    // does not exist yet would otherwise have no `host`.
    for (const bo of nodes) {
      if (isConnectionBo(bo) || is(bo, "bpmn:BoundaryEvent")) continue;
      const shape = addShape(bo, parent);
      if (shape && isContainerBo(bo) && shape.collapsed !== true) {
        buildContainer(bo, shape);
      }
    }
    for (const bo of nodes) {
      if (!is(bo, "bpmn:BoundaryEvent")) continue;
      const hostBo = bo["attachedToRef"];
      const host = isModdleElement(hostBo)
        ? (byBo.get(hostBo) as BpmnShape | undefined)
        : undefined;
      if (!host) {
        warnings.push(
          `BoundaryEvent ${String(bo.id)} has no resolvable host — skipped.`,
        );
        continue;
      }
      addShape(bo, host.parent ?? parent, host);
    }
    for (const bo of asArray(container["artifacts"])) {
      if (is(bo, "bpmn:Association")) {
        pendingConnections.push({ bo, parent });
        continue;
      }
      addShape(bo, parent);
    }
    for (const bo of nodes) {
      if (isConnectionBo(bo)) pendingConnections.push({ bo, parent });
    }
    for (const bo of nodes) {
      for (const property of [
        "dataInputAssociations",
        "dataOutputAssociations",
      ] as const) {
        for (const assoc of asArray(bo[property])) {
          pendingConnections.push({ bo: assoc, parent });
        }
      }
    }
  };

  const buildLaneSet = (laneSet: ModdleElement, parent: BpmnParent): void => {
    for (const lane of asArray(laneSet["lanes"])) {
      const shape = addShape(lane, parent);
      const child = lane["childLaneSet"];
      if (shape && isModdleElement(child)) buildLaneSet(child, shape);
    }
  };

  if (is(rootBo, "bpmn:Collaboration")) {
    for (const participant of asArray(rootBo["participants"])) {
      const shape = addShape(participant, root);
      if (!shape) continue;
      const process = participant["processRef"];
      if (isModdleElement(process)) buildContainer(process, shape);
    }
    for (const bo of asArray(rootBo["artifacts"])) {
      if (is(bo, "bpmn:Association")) {
        pendingConnections.push({ bo, parent: root });
      } else {
        addShape(bo, root);
      }
    }
    for (const bo of asArray(rootBo["messageFlows"])) {
      pendingConnections.push({ bo, parent: root });
    }
  } else {
    buildContainer(rootBo, root);
  }

  // --- Edges --------------------------------------------------------------

  for (const { bo, parent } of pendingConnections) {
    const sourceBo = firstRef(bo["sourceRef"]);
    const targetBo = firstRef(bo["targetRef"]);
    const source = sourceBo ? byBo.get(sourceBo) : undefined;
    const target = targetBo ? byBo.get(targetBo) : undefined;
    if (!source || !target) {
      warnings.push(
        `${bo.$type} ${String(bo.id)} has no resolvable endpoints — not drawn.`,
      );
      continue;
    }
    const fallback = straightWaypoints(source, target);
    const diElement = ensureEdgeDi(bo, fallback);
    const waypoints = diElement ? waypointsOf(diElement) : [];
    if (waypoints.length < 2) {
      warnings.push(
        `${bo.$type} ${String(bo.id)} has no waypoints — not drawn.`,
      );
      continue;
    }
    const connection = elementFactory.createConnectionFor(bo, {
      waypoints,
      di: diElement,
      source,
      target,
    });
    // [ARCTOS-FULL-2026-08-31 · OP-021] The imported DI lacks the logical
    // docking point (`di:waypoint` has no `original`). Without it, every later
    // edge computation takes the *cropped* point as the anchor, and that
    // anchor wanders further along the outline with every edit.
    // Rationale and measurement in `docking.ts`.
    fixImportDockings(connection);
    canvas.addConnection(connection as never, parent as never);
    byBo.set(bo, connection);
    if (hasExternalLabel(bo) && labelText(bo).trim() !== "") {
      pendingLabels.push(connection);
    }
  }

  // --- Labels -------------------------------------------------------------

  for (const target of pendingLabels) {
    const targetDi = target.di;
    const bounds = externalLabelBounds(
      target,
      isModdleElement(targetDi) ? targetDi : undefined,
    );
    const label = elementFactory.createLabel({
      ...bounds,
      id: `${target.id}_label`,
      labelTarget: target,
      businessObject: target.businessObject,
    });
    canvas.addShape(label as never, (target.parent ?? root) as never);
    if (isModdleElement(targetDi) && !labelBoundsOf(targetDi)) {
      // The computed box is **not** written into the DI. Only when the user
      // touches the label is a `BPMNLabel` created — otherwise merely opening
      // a foreign file would produce a diff across the whole diagram.
      void 0;
    }
  }

  const preexistingViolations = checkInvariants({ definitions });
  if (preexistingViolations.length > 0) {
    warnings.push(
      `The file brings ${String(preexistingViolations.length)} model error(s) that the import cannot repair: ${preexistingViolations
        .map((v) => `${v.code}${v.elementId ? ` <${v.elementId}>` : ""}`)
        .join(", ")}`,
    );
  }

  return {
    definitions,
    root,
    plane,
    warnings,
    elementCount: byBo.size,
    preexistingViolations,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Completes `incoming`/`outgoing` from `sourceRef`/`targetRef`.
 *
 * **Why this is necessary — a finding from building this layer.** BPMN
 * encodes the edge-node relationship *twice*: once on the flow (`sourceRef`,
 * `targetRef`), once on the node (`<bpmn:incoming>`, `<bpmn:outgoing>`).
 * `bpmn-moddle` fills `incoming`/`outgoing` **only** from the written-out
 * child elements; if they are missing from the file, the list stays empty
 * even though `sourceRef` is resolved. The existing corpus does write them
 * out throughout, but the Excel import and the AI generator do not have to
 * — and an editor working on the empty list detaches the wrong edges on the
 * first delete.
 *
 * The addition is covered by Z-C (no loss): the output may contain more than
 * the input. It can be switched off, so that a pure round-trip measurement
 * run can leave the input unchanged.
 */
export function normalizeFlowRefs(
  definitions: ModdleElement,
  warnings: string[],
): void {
  let added = 0;
  const visit = (container: ModdleElement): void => {
    for (const bo of asArray(container["flowElements"])) {
      if (is(bo, "bpmn:SequenceFlow")) {
        const source = firstRef(bo["sourceRef"]);
        const target = firstRef(bo["targetRef"]);
        if (source && !asArray(source["outgoing"]).includes(bo)) {
          addRefList(source, "outgoing", bo);
          added += 1;
        }
        if (target && !asArray(target["incoming"]).includes(bo)) {
          addRefList(target, "incoming", bo);
          added += 1;
        }
        continue;
      }
      if (Array.isArray(bo["flowElements"])) visit(bo);
    }
  };

  for (const root of asArray(definitions["rootElements"])) {
    if (is(root, "bpmn:Process")) visit(root);
  }
  if (added > 0) {
    warnings.push(
      `${String(added)} incoming/outgoing references were only encoded via sourceRef/targetRef and have been added.`,
    );
  }
}

function addRefList(
  owner: ModdleElement,
  property: string,
  target: ModdleElement,
): void {
  const existing = owner[property];
  if (Array.isArray(existing)) {
    existing.push(target);
    return;
  }
  owner[property] = [target];
}

function isConnectionBo(bo: ModdleElement): boolean {
  return is(bo, "bpmn:SequenceFlow");
}

function isContainerBo(bo: ModdleElement): boolean {
  return is(bo, "bpmn:SubProcess") || is(bo, "bpmn:Transaction");
}

function firstRef(value: unknown): ModdleElement | undefined {
  if (isModdleElement(value)) return value;
  if (Array.isArray(value)) {
    const first = value.find(isModdleElement);
    return first;
  }
  return undefined;
}

function straightWaypoints(source: BpmnElement, target: BpmnElement): Point[] {
  const mid = (element: BpmnElement): Point => {
    const shape = element as BpmnShape;
    if (typeof shape.width === "number") {
      return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
    }
    const connection = element as BpmnConnection;
    return connection.waypoints[0] ?? { x: 0, y: 0 };
  };
  return [mid(source), mid(target)];
}

/** Placement for elements that bring no DI: rows from left to right. */
class PlacementCursor {
  private x = 160;
  private y = 120;
  private rowHeight = 0;

  next(size: { width: number; height: number }): Bounds {
    if (this.x > 1200) {
      this.x = 160;
      this.y += this.rowHeight + 60;
      this.rowHeight = 0;
    }
    const bounds: Bounds = {
      x: this.x,
      y: this.y,
      width: size.width,
      height: size.height,
    };
    this.x += size.width + 60;
    this.rowHeight = Math.max(this.rowHeight, size.height);
    return bounds;
  }
}

/**
 * The plane that is drawn — if necessary a newly created one.
 *
 * A file without a `BPMNDiagram` is real in the existing corpus
 * (`synth-without-di-section`, `repo-parser-no-di-section`): the Excel import
 * and the AI generator do not write one. Without a plane there would be
 * nothing to edit.
 */
function resolvePlane(
  definitions: ModdleElement,
  bpmnFactory: BpmnFactory,
  options: ImportDefinitionsOptions,
  warnings: string[],
  repair: boolean,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): ModdleElement {
  const planes = planesOf(definitions);
  const index = options.diagramIndex ?? 0;
  const existing = planes[index];
  if (existing) {
    if (planes.length > 1) {
      warnings.push(
        `The document contains ${String(planes.length)} diagrams; editing no. ${String(index + 1)}.`,
      );
    }
    return existing;
  }
  if (!repair) {
    throw new Error(text.t("modeling.import.noPlane"));
  }

  const rootBo =
    asArray(definitions["rootElements"]).find((e) =>
      is(e, "bpmn:Collaboration"),
    ) ??
    asArray(definitions["rootElements"]).find((e) => is(e, "bpmn:Process"));
  if (!rootBo) {
    throw new Error(text.t("modeling.import.nothingToEdit"));
  }

  warnings.push("The document had no BPMNPlane — one has been created.");
  const diagram = bpmnFactory.create(
    "bpmndi:BPMNDiagram",
    {},
    { parent: definitions },
  );
  const plane = bpmnFactory.create("bpmndi:BPMNPlane", {}, { parent: diagram });
  setProperty(plane, "bpmnElement", rootBo);
  setProperty(plane, "planeElement", []);
  setProperty(diagram, "plane", plane);
  addToContainer(definitions, diagram, "diagrams");
  void planeOfDiagram;
  return plane;
}
