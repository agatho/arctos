/**
 * The invariant checker — **built first, before a single line of
 * functionality was written** (SPIKE-ENTSCHEIDUNG, "checking tools first").
 *
 * The rationale is the central methodological insight of the spike: the two
 * most serious defects of the renderer strand were found not by the test
 * suite but by the eye. In the modelling layer there is no such eye — a
 * wrongly re-hung `flowNodeRef` looks perfectly right on screen and only
 * becomes apparent when a foreign tool can no longer read the file months
 * later. This checker **is** the eye.
 *
 * It is deliberately
 *
 *   - **total**: it never throws but returns a list of findings. A broken
 *     tree must remain checkable, otherwise one cannot report *why* it is
 *     broken;
 *   - **low on dependencies**: it needs `bpmn-moddle` objects and a
 *     structurally typed `elementRegistry`, but neither `diagram-js` nor this
 *     modelling layer. A property-test agent can run it over arbitrary
 *     operation sequences without instantiating the rest;
 *   - **deterministically sorted**: findings come in a stable order, so that
 *     deviations in test output remain diffable.
 *
 * Calling convention: {@link checkInvariants} returns findings,
 * {@link assertInvariants} throws with a readable summary message. In the
 * tests `assertInvariants` runs after **every** operation and after every
 * undo.
 */

import type { ElementRegistryLike, ModdleElement } from "./types";

// ---------------------------------------------------------------------------
// Befundtypen
// ---------------------------------------------------------------------------

export type InvariantCode =
  // Tree 1 ↔ tree 3 (semantic ↔ graphical)
  | "GRAPHIC_WITHOUT_SEMANTIC"
  | "GRAPHIC_SEMANTIC_NOT_IN_DOCUMENT"
  | "SEMANTIC_WITHOUT_GRAPHIC"
  | "GRAPHIC_ID_MISMATCH"
  // Tree 2 (DI)
  | "DI_WITHOUT_BPMN_ELEMENT"
  | "DI_ORPHANED"
  | "DI_DUPLICATE"
  | "DI_MISSING"
  | "DI_BOUNDS_INVALID"
  | "DI_WAYPOINTS_INVALID"
  | "DI_BOUNDS_MISMATCH"
  | "DI_WAYPOINTS_MISMATCH"
  | "DI_NOT_IN_PLANE"
  // References in the semantic tree
  | "FLOW_WITHOUT_SOURCE"
  | "FLOW_WITHOUT_TARGET"
  | "FLOW_SOURCE_NOT_IN_DOCUMENT"
  | "FLOW_TARGET_NOT_IN_DOCUMENT"
  | "OUTGOING_MISSING"
  | "INCOMING_MISSING"
  | "OUTGOING_STALE"
  | "INCOMING_STALE"
  | "DEFAULT_FLOW_DANGLING"
  | "DATA_ASSOCIATION_DANGLING"
  // Containment
  | "NODE_IN_TWO_CONTAINERS"
  | "PARENT_LINK_BROKEN"
  | "CONTAINER_MISMATCH"
  // IDs
  | "DUPLICATE_ID"
  | "MISSING_ID"
  // Lanes
  | "LANE_REF_NOT_IN_DOCUMENT"
  | "LANE_REF_FOREIGN_PROCESS"
  | "LANE_REF_DUPLICATE"
  | "LANE_REF_NOT_A_FLOWNODE"
  // Boundary Events
  | "BOUNDARY_WITHOUT_HOST"
  | "BOUNDARY_HOST_NOT_ACTIVITY"
  | "BOUNDARY_HOST_MISMATCH"
  | "BOUNDARY_HOST_FOREIGN_CONTAINER"
  // Kollaboration
  | "PARTICIPANT_PROCESS_MISSING"
  | "MESSAGE_FLOW_OUTSIDE_COLLABORATION";

export interface InvariantViolation {
  readonly code: InvariantCode;
  readonly message: string;
  /** BPMN id of the affected element, as far as it can be determined. */
  readonly elementId?: string;
}

export interface InvariantContext {
  /** Root of the moddle tree (`bpmn:Definitions`). */
  readonly definitions: ModdleElement;
  /**
   * Graphical model. If it is missing, only the checks over trees 1 and 2 run
   * — that is the mode in which a pure model property test works.
   */
  readonly elementRegistry?: ElementRegistryLike | undefined;
  /**
   * Checks that should not apply to this call. Every exception has to be
   * justified in the protocol; the default is "none".
   */
  readonly ignore?: readonly InvariantCode[] | undefined;
  /** Tolerance when comparing DI geometry and graphics (px). */
  readonly geometryTolerance?: number | undefined;
}

export class InvariantError extends Error {
  constructor(readonly violations: readonly InvariantViolation[]) {
    super(formatViolations(violations));
    this.name = "InvariantError";
  }
}

export function formatViolations(
  violations: readonly InvariantViolation[],
  label?: string,
): string {
  const head =
    (label ? `${label}: ` : "") +
    `${String(violations.length)} invariant violation(s)`;
  const body = violations
    .map(
      (v) =>
        `  - [${v.code}]${v.elementId ? ` <${v.elementId}>` : ""} ${v.message}`,
    )
    .join("\n");
  return `${head}\n${body}`;
}

/** Checks and throws. The call the tests make after every operation. */
export function assertInvariants(
  context: InvariantContext,
  label?: string,
): void {
  const violations = checkInvariants(context);
  if (violations.length > 0) {
    const error = new InvariantError(violations);
    error.message = formatViolations(violations, label);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// moddle helpers
// ---------------------------------------------------------------------------

export function isModdle(value: unknown): value is ModdleElement {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { $type?: unknown }).$type === "string"
  );
}

function isType(element: ModdleElement, type: string): boolean {
  const fn = (element as { $instanceOf?: unknown }).$instanceOf;
  if (typeof fn === "function") {
    return (fn as (t: string) => boolean).call(element, type);
  }
  return element.$type === type;
}

function asArray(value: unknown): ModdleElement[] {
  return Array.isArray(value) ? value.filter(isModdle) : [];
}

/**
 * Property names that carry **references**, not containment.
 *
 * The tree walk below needs this distinction, because `moddle` does not offer
 * it at runtime: `flow.sourceRef` and `process.flowElements[0]` look
 * identical as object values. If the walk followed references, every element
 * would be "contained" several times and the check `NODE_IN_TWO_CONTAINERS`
 * would be meaningless.
 */
const REFERENCE_PROPERTIES: ReadonlySet<string> = new Set([
  "$parent",
  "sourceRef",
  "targetRef",
  "attachedToRef",
  "processRef",
  "bpmnElement",
  "flowNodeRef",
  "default",
  "defaultFlow",
  "incoming",
  "outgoing",
  "messageRef",
  "errorRef",
  "escalationRef",
  "signalRef",
  "dataStoreRef",
  "structureRef",
  "categoryValueRef",
  "operationRef",
  "resourceRef",
  "partitionElement",
  "loopDataInputRef",
  "loopDataOutputRef",
  "inputDataRef",
  "outputDataRef",
  "itemSubjectRef",
  "definitionalCollaborationRef",
  "initiatingParticipantRef",
  "participantRef",
  "innerParticipantRef",
  "outerParticipantRef",
  "correlationPropertyRef",
  "activityRef",
  "interfaceRef",
  "sourceElement",
  "targetElement",
  "supportedInterfaceRef",
]);

/**
 * Every element of the document, in document order, each with its
 * container. Containment is determined via the property name (see
 * {@link REFERENCE_PROPERTIES}), *not* via `$parent` — otherwise a wrongly
 * set `$parent` could itself render the check `PARENT_LINK_BROKEN`
 * ineffective.
 */
export function walkDocument(
  definitions: ModdleElement,
): Array<{ element: ModdleElement; owner?: ModdleElement; property?: string }> {
  const out: Array<{
    element: ModdleElement;
    owner?: ModdleElement;
    property?: string;
  }> = [];
  const seen = new Set<ModdleElement>();

  const visit = (
    element: ModdleElement,
    owner?: ModdleElement,
    property?: string,
  ): void => {
    if (seen.has(element)) {
      // A second containment path to the same object is exactly the defect
      // NODE_IN_TWO_CONTAINERS reports; the walk itself must therefore not
      // end up in a loop because of it.
      out.push({
        element,
        ...(owner ? { owner } : {}),
        ...(property ? { property } : {}),
      });
      return;
    }
    seen.add(element);
    out.push({
      element,
      ...(owner ? { owner } : {}),
      ...(property ? { property } : {}),
    });

    for (const key of Object.keys(element)) {
      if (key.startsWith("$") && key !== "$children") continue;
      if (REFERENCE_PROPERTIES.has(key)) continue;
      const value = element[key];
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (isModdle(entry)) visit(entry, element, key);
        }
      } else if (isModdle(value)) {
        visit(value, element, key);
      }
    }
  };

  visit(definitions);
  return out;
}

/** All elements of the document as a set — the basis of every reference check. */
export function documentElements(
  definitions: ModdleElement,
): Set<ModdleElement> {
  return new Set(walkDocument(definitions).map((e) => e.element));
}

// ---------------------------------------------------------------------------
// Accessors the checker needs itself (deliberately duplicated instead of
// imported from src/model/access.ts: the checker should still be able to say
// something when something is broken there)
// ---------------------------------------------------------------------------

function rootElements(definitions: ModdleElement): ModdleElement[] {
  return asArray(definitions["rootElements"]);
}

function flowElementsOf(container: ModdleElement): ModdleElement[] {
  return asArray(container["flowElements"]);
}

/** The `bpmn:Process`/`bpmn:SubProcess` in whose lane hierarchy `lane` sits. */
function processOfLane(
  ownerOf: ReadonlyMap<ModdleElement, ModdleElement | undefined>,
  lane: ModdleElement,
): ModdleElement | undefined {
  // lane → laneSet → (childLaneSet chain) → container
  let owner = ownerOf.get(lane);
  let guard = 0;
  while (owner && guard++ < 64) {
    if (isFlowElementContainer(owner)) return owner;
    owner = ownerOf.get(owner);
  }
  return undefined;
}

function isFlowElementContainer(element: ModdleElement): boolean {
  return (
    element.$type === "bpmn:Process" ||
    element.$type === "bpmn:SubProcess" ||
    element.$type === "bpmn:AdHocSubProcess" ||
    element.$type === "bpmn:Transaction"
  );
}

/** Container of every element — computed once, used everywhere. */
function buildOwnerMap(
  walked: ReturnType<typeof walkDocument>,
): Map<ModdleElement, ModdleElement | undefined> {
  const ownerOf = new Map<ModdleElement, ModdleElement | undefined>();
  for (const entry of walked) {
    if (!ownerOf.has(entry.element)) ownerOf.set(entry.element, entry.owner);
  }
  return ownerOf;
}

function diagramPlanes(definitions: ModdleElement): ModdleElement[] {
  const out: ModdleElement[] = [];
  for (const diagram of asArray(definitions["diagrams"])) {
    const plane = diagram["plane"];
    if (isModdle(plane)) out.push(plane);
  }
  return out;
}

function planeElements(plane: ModdleElement): ModdleElement[] {
  return asArray(plane["planeElement"]);
}

function refId(value: unknown): string | undefined {
  if (isModdle(value))
    return typeof value.id === "string" ? value.id : undefined;
  return typeof value === "string" ? value : undefined;
}

function num(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function shortId(element: ModdleElement): string {
  return typeof element.id === "string" && element.id !== ""
    ? element.id
    : `<${element.$type}>`;
}

// ---------------------------------------------------------------------------
// The checker
// ---------------------------------------------------------------------------

interface GraphicLike {
  id?: unknown;
  businessObject?: unknown;
  di?: unknown;
  waypoints?: unknown;
  x?: unknown;
  y?: unknown;
  width?: unknown;
  height?: unknown;
  host?: unknown;
  labelTarget?: unknown;
  parent?: unknown;
  isImplicit?: unknown;
  children?: unknown;
}

export function checkInvariants(
  context: InvariantContext,
): InvariantViolation[] {
  const { definitions } = context;
  const ignore = new Set<InvariantCode>(context.ignore ?? []);
  const tolerance = context.geometryTolerance ?? 0.5;
  const violations: InvariantViolation[] = [];

  const add = (
    code: InvariantCode,
    message: string,
    elementId?: string,
  ): void => {
    if (ignore.has(code)) return;
    violations.push({
      code,
      message,
      ...(elementId !== undefined ? { elementId } : {}),
    });
  };

  const walked = walkDocument(definitions);
  const inDocument = new Set(walked.map((e) => e.element));
  const ownerOf = buildOwnerMap(walked);

  checkIds(walked, add);
  checkContainment(walked, definitions, add);
  checkFlowReferences(walked, inDocument, add);
  checkDefaultsAndData(walked, inDocument, add);
  checkBoundaryEvents(walked, ownerOf, inDocument, add);
  checkLanes(walked, ownerOf, inDocument, add);
  checkCollaboration(walked, definitions, inDocument, add);
  const diIndex = checkDi(walked, definitions, inDocument, add);

  if (context.elementRegistry) {
    checkGraphics(
      context.elementRegistry,
      walked,
      inDocument,
      diIndex,
      tolerance,
      add,
    );
  }

  return violations;
}

type Add = (code: InvariantCode, message: string, elementId?: string) => void;

// --- IDs -------------------------------------------------------------------

function checkIds(walked: ReturnType<typeof walkDocument>, add: Add): void {
  const byId = new Map<string, ModdleElement[]>();
  for (const { element } of walked) {
    const id = element["id"];
    if (typeof id !== "string" || id === "") {
      if (needsId(element)) {
        add("MISSING_ID", `${element.$type} without an id`);
      }
      continue;
    }
    if (!isDiagramIdentifier(element)) continue;
    const bucket = byId.get(id);
    if (bucket) {
      if (!bucket.includes(element)) bucket.push(element);
    } else {
      byId.set(id, [element]);
    }
  }
  for (const [id, elements] of [...byId.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (elements.length > 1) {
      add(
        "DUPLICATE_ID",
        `id ${id} is used by ${String(elements.length)} elements (${elements
          .map((e) => e.$type)
          .join(", ")})`,
        id,
      );
    }
  }
}

/**
 * Namespaces in which an `id` attribute is a **diagram identifier**.
 *
 * Everything else is an extension, and there `id` is a field of the foreign
 * schema — in ARCTOS a **foreign key**: `arctos:riskRef/@id` names the
 * identifier of a risk in the database, not that of a diagram element. Two
 * tasks carrying the same risk are the normal case (in the editor when a
 * task is copied, just as in every hand-maintained file) and not a duplicate
 * identifier. Before this restriction `DUPLICATE_ID` fired on exactly that —
 * `STUFE2-B1-EDITOR.md` §6, item 3.
 *
 * The uniqueness BPMN demands applies to `bpmn:`/`bpmndi:`/`dc:`/`di:`;
 * judging uniqueness within a foreign extension is not this checker's place
 * — it does not know their schema.
 */
const DIAGRAM_NAMESPACES: ReadonlySet<string> = new Set([
  "bpmn",
  "bpmndi",
  "dc",
  "di",
]);

function isDiagramIdentifier(element: ModdleElement): boolean {
  const type = element.$type;
  if (typeof type !== "string") return false;
  const colon = type.indexOf(":");
  // A type without a prefix comes from no extension.
  if (colon < 0) return true;
  return DIAGRAM_NAMESPACES.has(type.slice(0, colon));
}

/** Which types strictly need an id so that the DI can reference them? */
function needsId(element: ModdleElement): boolean {
  return (
    isType(element, "bpmn:FlowElement") ||
    isType(element, "bpmn:Participant") ||
    isType(element, "bpmn:Lane") ||
    isType(element, "bpmn:Process") ||
    isType(element, "bpmn:Collaboration") ||
    isType(element, "bpmn:Artifact")
  );
}

// --- Enthaltenheit ---------------------------------------------------------

function checkContainment(
  walked: ReturnType<typeof walkDocument>,
  definitions: ModdleElement,
  add: Add,
): void {
  const containers = new Map<
    ModdleElement,
    Array<{ owner: ModdleElement; property: string }>
  >();
  for (const entry of walked) {
    if (!entry.owner || !entry.property) continue;
    const list = containers.get(entry.element) ?? [];
    list.push({ owner: entry.owner, property: entry.property });
    containers.set(entry.element, list);
  }

  for (const [element, owners] of containers) {
    if (owners.length > 1) {
      const first = owners[0];
      const distinct = owners.filter(
        (o, i) =>
          owners.findIndex(
            (x) => x.owner === o.owner && x.property === o.property,
          ) === i,
      );
      if (distinct.length > 1 || owners.length > distinct.length) {
        add(
          "NODE_IN_TWO_CONTAINERS",
          `${element.$type} is in ${String(owners.length)} containers: ${owners
            .map((o) => `${shortId(o.owner)}.${o.property}`)
            .join(", ")}`,
          shortId(element),
        );
      } else if (first) {
        // same list twice — also a defect
        add(
          "NODE_IN_TWO_CONTAINERS",
          `${element.$type} is twice in ${shortId(first.owner)}.${first.property}`,
          shortId(element),
        );
      }
    }
    const owner = owners[0]?.owner;
    if (!owner) continue;
    if (!needsParentLink(element)) continue;
    const parent = element["$parent"];
    if (parent === undefined) {
      add(
        "PARENT_LINK_BROKEN",
        `${element.$type} has no $parent but belongs to ${shortId(owner)}`,
        shortId(element),
      );
    } else if (parent !== owner) {
      add(
        "PARENT_LINK_BROKEN",
        `${element.$type}.$parent points to ${isModdle(parent) ? shortId(parent) : String(parent)}, but it is contained in ${shortId(owner)}`,
        shortId(element),
      );
    }
  }

  if (definitions["$parent"] !== undefined && definitions["$parent"] !== null) {
    add("PARENT_LINK_BROKEN", "bpmn:Definitions has a $parent");
  }

  checkContainerKinds(walked, add);
}

/**
 * For which elements is `$parent` required?
 *
 * **Not for all** — this invariant was too strict, and the evidence for that
 * is the strongest there is: it also fired on `bpmn-js` in the comparison run
 * (verification report §3.8). `moddle-xml` serialises children via the
 * declared property, not via `$parent`; a `dc:Bounds` without a parent
 * reference goes through the round trip correctly, and the reference
 * implementation has not set it for a decade.
 *
 * An invariant firing on the reference is the cleanest proof of "too strict"
 * there is — and the reason the comparison run is more than a safety net.
 *
 * `$parent` is still required where it controls something: on elements with
 * their own identity that are referred to and whose re-hanging between
 * containers this layer handles itself. The pure geometry value objects
 * (`dc:Bounds`, `dc:Point`, `di:Waypoint`, `bpmndi:BPMNLabel`) are exempt.
 */
function needsParentLink(element: ModdleElement): boolean {
  const type = element.$type;
  if (type.startsWith("dc:") || type.startsWith("di:")) return false;
  if (type === "bpmndi:BPMNLabel") return false;
  return true;
}

/**
 * Does every element sit in a container that the BPMN schema provides for
 * its type at all?
 *
 * The reason for this check is a defect that building this layer turned up:
 * a node dropped on the root of a **collaboration diagram** ends up in
 * `collaboration.flowElements`. That property does not exist in the schema —
 * `moddle` accepts it in memory without complaint and **simply does not write
 * it on export**. In the editor the node is there, in the file it is missing.
 * No other finding of this checker shows it: the DI is right, the references
 * are right, the IDs are right. It is exactly the kind of defect
 * SPIKE-ENTSCHEIDUNG describes.
 */
function checkContainerKinds(
  walked: ReturnType<typeof walkDocument>,
  add: Add,
): void {
  for (const { element, owner, property } of walked) {
    if (!owner || !property) continue;

    if (element.$type === "bpmn:Participant") {
      if (owner.$type !== "bpmn:Collaboration") {
        add(
          "CONTAINER_MISMATCH",
          `Participant is in ${owner.$type}.${property} instead of a Collaboration`,
          shortId(element),
        );
      }
      continue;
    }

    if (element.$type === "bpmn:MessageFlow") continue; // own check

    if (isType(element, "bpmn:Artifact")) {
      if (
        !isFlowElementContainer(owner) &&
        owner.$type !== "bpmn:Collaboration"
      ) {
        add(
          "CONTAINER_MISMATCH",
          `${element.$type} is in ${owner.$type}.${property}`,
          shortId(element),
        );
      }
      continue;
    }

    if (isType(element, "bpmn:FlowElement") && property === "flowElements") {
      if (!isFlowElementContainer(owner)) {
        add(
          "CONTAINER_MISMATCH",
          `${element.$type} is in ${owner.$type}.flowElements — that property does not exist there, so the export silently loses the element`,
          shortId(element),
        );
      }
    }
  }
}

// --- Flows -----------------------------------------------------------------

function checkFlowReferences(
  walked: ReturnType<typeof walkDocument>,
  inDocument: ReadonlySet<ModdleElement>,
  add: Add,
): void {
  const flows = walked
    .map((e) => e.element)
    .filter(
      (e) => e.$type === "bpmn:SequenceFlow" || e.$type === "bpmn:MessageFlow",
    );
  const nodes = walked
    .map((e) => e.element)
    .filter(
      (e) => isType(e, "bpmn:FlowNode") || e.$type === "bpmn:Participant",
    );

  const seenFlows = new Set(flows);

  for (const flow of seenFlows) {
    const source = flow["sourceRef"];
    const target = flow["targetRef"];

    // According to BPMN 2.0, `incoming`/`outgoing` are defined as references
    // to **SequenceFlow**. A MessageFlow does *not* belong there — whoever
    // enters it there produces a file that a foreign tool rejects as
    // violating the schema. That is why two-sided consistency is required
    // only for sequence flows, and for message flows only that the end points
    // resolve.
    const twoSided = flow.$type === "bpmn:SequenceFlow";

    if (!isModdle(source)) {
      add(
        "FLOW_WITHOUT_SOURCE",
        `${flow.$type} without a sourceRef`,
        shortId(flow),
      );
    } else if (!inDocument.has(source)) {
      add(
        "FLOW_SOURCE_NOT_IN_DOCUMENT",
        `sourceRef ${shortId(source)} is not (or no longer) in the document`,
        shortId(flow),
      );
    } else if (twoSided && !asArray(source["outgoing"]).includes(flow)) {
      add(
        "OUTGOING_MISSING",
        `${shortId(source)}.outgoing does not contain ${shortId(flow)}`,
        shortId(flow),
      );
    }

    if (!isModdle(target)) {
      add(
        "FLOW_WITHOUT_TARGET",
        `${flow.$type} without a targetRef`,
        shortId(flow),
      );
    } else if (!inDocument.has(target)) {
      add(
        "FLOW_TARGET_NOT_IN_DOCUMENT",
        `targetRef ${shortId(target)} is not (or no longer) in the document`,
        shortId(flow),
      );
    } else if (twoSided && !asArray(target["incoming"]).includes(flow)) {
      add(
        "INCOMING_MISSING",
        `${shortId(target)}.incoming does not contain ${shortId(flow)}`,
        shortId(flow),
      );
    }
  }

  for (const node of new Set(nodes)) {
    for (const flow of asArray(node["outgoing"])) {
      if (!inDocument.has(flow)) {
        add(
          "OUTGOING_STALE",
          `${shortId(node)}.outgoing refers to ${shortId(flow)}, which is no longer in the document`,
          shortId(node),
        );
      } else if (flow["sourceRef"] !== node) {
        add(
          "OUTGOING_STALE",
          `${shortId(node)}.outgoing contains ${shortId(flow)}, whose sourceRef points elsewhere`,
          shortId(node),
        );
      }
    }
    for (const flow of asArray(node["incoming"])) {
      if (!inDocument.has(flow)) {
        add(
          "INCOMING_STALE",
          `${shortId(node)}.incoming refers to ${shortId(flow)}, which is no longer in the document`,
          shortId(node),
        );
      } else if (flow["targetRef"] !== node) {
        add(
          "INCOMING_STALE",
          `${shortId(node)}.incoming contains ${shortId(flow)}, whose targetRef points elsewhere`,
          shortId(node),
        );
      }
    }
  }
}

// --- default flow and data associations ------------------------------------

function checkDefaultsAndData(
  walked: ReturnType<typeof walkDocument>,
  inDocument: ReadonlySet<ModdleElement>,
  add: Add,
): void {
  for (const { element } of walked) {
    const def = element["default"];
    if (def !== undefined && def !== null) {
      if (!isModdle(def) || !inDocument.has(def)) {
        add(
          "DEFAULT_FLOW_DANGLING",
          `${shortId(element)}.default refers to a flow that no longer exists`,
          shortId(element),
        );
      } else if (!asArray(element["outgoing"]).includes(def)) {
        add(
          "DEFAULT_FLOW_DANGLING",
          `${shortId(element)}.default points to ${shortId(def)}, which is not (or no longer) an outgoing flow`,
          shortId(element),
        );
      }
    }

    for (const property of [
      "dataInputAssociations",
      "dataOutputAssociations",
    ] as const) {
      for (const assoc of asArray(element[property])) {
        const refs = [
          ...asArray(assoc["sourceRef"]),
          ...(isModdle(assoc["sourceRef"]) ? [assoc["sourceRef"]] : []),
          ...(isModdle(assoc["targetRef"]) ? [assoc["targetRef"]] : []),
        ];
        for (const ref of refs) {
          if (!inDocument.has(ref)) {
            add(
              "DATA_ASSOCIATION_DANGLING",
              `${property} of ${shortId(element)} refers to ${shortId(ref)}, which is no longer in the document`,
              shortId(element),
            );
          }
        }
      }
    }
  }
}

// --- Boundary Events -------------------------------------------------------

function checkBoundaryEvents(
  walked: ReturnType<typeof walkDocument>,
  ownerOf: ReadonlyMap<ModdleElement, ModdleElement | undefined>,
  inDocument: ReadonlySet<ModdleElement>,
  add: Add,
): void {
  for (const { element } of walked) {
    if (element.$type !== "bpmn:BoundaryEvent") continue;
    const host = element["attachedToRef"];
    if (!isModdle(host)) {
      add(
        "BOUNDARY_WITHOUT_HOST",
        "BoundaryEvent without an attachedToRef",
        shortId(element),
      );
      continue;
    }
    if (!inDocument.has(host)) {
      add(
        "BOUNDARY_WITHOUT_HOST",
        `attachedToRef ${shortId(host)} is no longer in the document`,
        shortId(element),
      );
      continue;
    }
    if (!isType(host, "bpmn:Activity")) {
      add(
        "BOUNDARY_HOST_NOT_ACTIVITY",
        `attachedToRef points to ${host.$type}, not to an activity`,
        shortId(element),
      );
    }
    const eventOwner = ownerOf.get(element);
    const hostOwner = ownerOf.get(host);
    if (eventOwner && hostOwner && eventOwner !== hostOwner) {
      add(
        "BOUNDARY_HOST_FOREIGN_CONTAINER",
        `BoundaryEvent lies in ${shortId(eventOwner)}, but its host lies in ${shortId(hostOwner)}`,
        shortId(element),
      );
    }
  }
}

// --- Lanes -----------------------------------------------------------------

function checkLanes(
  walked: ReturnType<typeof walkDocument>,
  ownerOf: ReadonlyMap<ModdleElement, ModdleElement | undefined>,
  inDocument: ReadonlySet<ModdleElement>,
  add: Add,
): void {
  const containers = walked
    .map((e) => e.element)
    .filter(isFlowElementContainer);

  for (const container of new Set(containers)) {
    const own = new Set(flowElementsOf(container));
    for (const laneSet of asArray(container["laneSets"])) {
      checkLaneSet(laneSet, container, own, inDocument, add);
    }
  }

  // Lanes whose process cannot be determined are a finding as well.
  for (const entry of walked) {
    if (entry.element.$type !== "bpmn:Lane") continue;
    if (!processOfLane(ownerOf, entry.element)) {
      add(
        "LANE_REF_FOREIGN_PROCESS",
        "Lane belongs to no process",
        shortId(entry.element),
      );
    }
  }
}

function checkLaneSet(
  laneSet: ModdleElement,
  container: ModdleElement,
  ownFlowElements: ReadonlySet<ModdleElement>,
  inDocument: ReadonlySet<ModdleElement>,
  add: Add,
): void {
  const claimedHere = new Map<ModdleElement, ModdleElement>();
  for (const lane of asArray(laneSet["lanes"])) {
    for (const node of asArray(lane["flowNodeRef"])) {
      if (!inDocument.has(node)) {
        add(
          "LANE_REF_NOT_IN_DOCUMENT",
          `flowNodeRef refers to ${shortId(node)}, which is no longer in the document`,
          shortId(lane),
        );
        continue;
      }
      if (!isType(node, "bpmn:FlowNode")) {
        add(
          "LANE_REF_NOT_A_FLOWNODE",
          `flowNodeRef refers to ${node.$type}`,
          shortId(lane),
        );
      }
      if (!ownFlowElements.has(node)) {
        add(
          "LANE_REF_FOREIGN_PROCESS",
          `flowNodeRef ${shortId(node)} is not one of the flowElements of ${shortId(container)}`,
          shortId(lane),
        );
      }
      const previous = claimedHere.get(node);
      if (previous && previous !== lane) {
        add(
          "LANE_REF_DUPLICATE",
          `${shortId(node)} is claimed by both ${shortId(previous)} and ${shortId(lane)} on the same level`,
          shortId(node),
        );
      } else {
        claimedHere.set(node, lane);
      }
    }
    const child = lane["childLaneSet"];
    if (isModdle(child)) {
      checkLaneSet(child, container, ownFlowElements, inDocument, add);
    }
  }
}

// --- Kollaboration ---------------------------------------------------------

function checkCollaboration(
  walked: ReturnType<typeof walkDocument>,
  definitions: ModdleElement,
  inDocument: ReadonlySet<ModdleElement>,
  add: Add,
): void {
  const collaborations = rootElements(definitions).filter(
    (e) => e.$type === "bpmn:Collaboration",
  );
  for (const collaboration of collaborations) {
    for (const participant of asArray(collaboration["participants"])) {
      const processRef = participant["processRef"];
      if (processRef === undefined || processRef === null) continue;
      if (!isModdle(processRef) || !inDocument.has(processRef)) {
        add(
          "PARTICIPANT_PROCESS_MISSING",
          `processRef of ${shortId(participant)} points nowhere`,
          shortId(participant),
        );
      }
    }
  }

  for (const { element, owner } of walked) {
    if (element.$type !== "bpmn:MessageFlow") continue;
    if (!owner || owner.$type !== "bpmn:Collaboration") {
      add(
        "MESSAGE_FLOW_OUTSIDE_COLLABORATION",
        `MessageFlow lies in ${owner ? owner.$type : "no container"} instead of a Collaboration`,
        shortId(element),
      );
    }
  }
}

// --- DI --------------------------------------------------------------------

interface DiIndex {
  byElement: Map<ModdleElement, ModdleElement>;
  planeOf: Map<ModdleElement, ModdleElement>;
  /** Elements that are actually drawn on a plane. */
  visible: Set<ModdleElement>;
}

function checkDi(
  walked: ReturnType<typeof walkDocument>,
  definitions: ModdleElement,
  inDocument: ReadonlySet<ModdleElement>,
  add: Add,
): DiIndex {
  const byElement = new Map<ModdleElement, ModdleElement>();
  const planeOf = new Map<ModdleElement, ModdleElement>();
  const planes = diagramPlanes(definitions);

  for (const plane of planes) {
    const seenHere = new Map<ModdleElement, ModdleElement>();
    for (const di of planeElements(plane)) {
      const ref = di["bpmnElement"];
      if (ref === undefined || ref === null) {
        add(
          "DI_WITHOUT_BPMN_ELEMENT",
          `${di.$type} without a bpmnElement`,
          shortId(di),
        );
        continue;
      }
      if (!isModdle(ref)) {
        add(
          "DI_ORPHANED",
          `${di.$type}.bpmnElement is an unresolved reference (${String(refId(ref))})`,
          shortId(di),
        );
        continue;
      }
      if (!inDocument.has(ref)) {
        add(
          "DI_ORPHANED",
          `${di.$type} refers to ${shortId(ref)}, which is no longer in the document`,
          shortId(ref),
        );
        continue;
      }
      const previous = seenHere.get(ref);
      if (previous) {
        add(
          "DI_DUPLICATE",
          `${shortId(ref)} has two DI entries in the same plane`,
          shortId(ref),
        );
      } else {
        seenHere.set(ref, di);
      }
      byElement.set(ref, di);
      planeOf.set(ref, plane);

      if (di.$type === "bpmndi:BPMNShape") {
        const bounds = di["bounds"];
        const b = isModdle(bounds)
          ? {
              x: num(bounds["x"]),
              y: num(bounds["y"]),
              width: num(bounds["width"]),
              height: num(bounds["height"]),
            }
          : undefined;
        if (
          !b ||
          b.x === undefined ||
          b.y === undefined ||
          b.width === undefined ||
          b.height === undefined ||
          b.width <= 0 ||
          b.height <= 0
        ) {
          add(
            "DI_BOUNDS_INVALID",
            `BPMNShape for ${shortId(ref)} has no usable bounds`,
            shortId(ref),
          );
        }
      } else if (di.$type === "bpmndi:BPMNEdge") {
        const waypoints = asArray(di["waypoint"]);
        const bad = waypoints.some(
          (w) => num(w["x"]) === undefined || num(w["y"]) === undefined,
        );
        if (waypoints.length < 2 || bad) {
          add(
            "DI_WAYPOINTS_INVALID",
            `BPMNEdge for ${shortId(ref)} has ${String(waypoints.length)} usable waypoints`,
            shortId(ref),
          );
        }
      }
    }
  }

  // Missing DI: every **visible** semantic element needs an entry.
  const visible = buildVisibleSet(definitions, byElement);
  for (const { element } of walked) {
    if (!isRenderableType(element) || !visible.has(element)) continue;
    if (!byElement.has(element)) {
      add("DI_MISSING", `${element.$type} has no DI entry`, shortId(element));
    }
  }

  return { byElement, planeOf, visible };
}

/**
 * Which semantic elements are **displayable**?
 *
 * Deliberately narrow: data objects without a reference, `bpmn:Message`,
 * categories and event definitions are not drawn and may therefore exist
 * without DI.
 */
function isRenderableType(element: ModdleElement): boolean {
  return (
    isType(element, "bpmn:FlowNode") ||
    element.$type === "bpmn:SequenceFlow" ||
    element.$type === "bpmn:MessageFlow" ||
    element.$type === "bpmn:Participant" ||
    element.$type === "bpmn:Lane" ||
    element.$type === "bpmn:DataObjectReference" ||
    element.$type === "bpmn:DataStoreReference" ||
    element.$type === "bpmn:TextAnnotation" ||
    element.$type === "bpmn:Group" ||
    element.$type === "bpmn:Association"
  );
}

/**
 * The elements that are actually **visible** on a plane — and only those
 * need a DI.
 *
 * The difference is not a detail: a **collapsed** subprocess
 * (`BPMNShape/@isExpanded="false"`, or without any DI of its own) does not
 * show its content, and BPMN consistently requires no diagram information
 * for that content. The existing corpus contains such files
 * (`synth-boundary-events`, `synth-nested-subprocesses`). A check that
 * demands a DI for every node across the board would report a defect there
 * that does not exist — and would be switched off after two false alarms. A
 * checker nobody believes is worthless.
 */
function buildVisibleSet(
  definitions: ModdleElement,
  diByElement: ReadonlyMap<ModdleElement, ModdleElement>,
): Set<ModdleElement> {
  const visible = new Set<ModdleElement>();

  const visitLaneSet = (laneSet: ModdleElement): void => {
    for (const lane of asArray(laneSet["lanes"])) {
      visible.add(lane);
      const child = lane["childLaneSet"];
      if (isModdle(child)) visitLaneSet(child);
    }
  };

  const visitContainer = (container: ModdleElement): void => {
    for (const laneSet of asArray(container["laneSets"])) visitLaneSet(laneSet);
    for (const artifact of asArray(container["artifacts"]))
      visible.add(artifact);
    for (const child of asArray(container["flowElements"])) {
      visible.add(child);
      for (const property of [
        "dataInputAssociations",
        "dataOutputAssociations",
      ] as const) {
        for (const assoc of asArray(child[property])) visible.add(assoc);
      }
      if (!isFlowElementContainer(child)) continue;
      const di = diByElement.get(child);
      // Without its own DI or collapsed: the content is not drawn.
      if (!di || di["isExpanded"] === false) continue;
      visitContainer(child);
    }
  };

  for (const plane of diagramPlanes(definitions)) {
    const root = plane["bpmnElement"];
    if (!isModdle(root)) continue;
    if (root.$type === "bpmn:Collaboration") {
      for (const participant of asArray(root["participants"])) {
        visible.add(participant);
        const process = participant["processRef"];
        if (isModdle(process)) visitContainer(process);
      }
      for (const flow of asArray(root["messageFlows"])) visible.add(flow);
      for (const artifact of asArray(root["artifacts"])) visible.add(artifact);
      continue;
    }
    visitContainer(root);
  }

  return visible;
}

// --- Graphics --------------------------------------------------------------

function checkGraphics(
  registry: ElementRegistryLike,
  walked: ReturnType<typeof walkDocument>,
  inDocument: ReadonlySet<ModdleElement>,
  di: DiIndex,
  tolerance: number,
  add: Add,
): void {
  const all = registry.getAll() as GraphicLike[];
  const semanticSeen = new Set<ModdleElement>();

  for (const element of all) {
    const id = typeof element.id === "string" ? element.id : "?";
    if (element.isImplicit === true) continue;

    const bo = element.businessObject;
    if (!isModdle(bo)) {
      add(
        "GRAPHIC_WITHOUT_SEMANTIC",
        "graphical element without a businessObject",
        id,
      );
      continue;
    }
    if (!inDocument.has(bo)) {
      add(
        "GRAPHIC_SEMANTIC_NOT_IN_DOCUMENT",
        `businessObject ${shortId(bo)} is not (or no longer) in the moddle tree`,
        id,
      );
      continue;
    }

    const isLabel =
      (element as { type?: unknown }).type === "label" ||
      (element.labelTarget !== undefined && element.labelTarget !== null);
    if (!isLabel) {
      if (bo.id !== undefined && bo.id !== id) {
        add(
          "GRAPHIC_ID_MISMATCH",
          `grafische id ${id} ≠ businessObject.id ${String(bo.id)}`,
          id,
        );
      }
      if (semanticSeen.has(bo)) {
        add(
          "GRAPHIC_ID_MISMATCH",
          `${shortId(bo)} is represented twice graphically`,
          id,
        );
      }
      semanticSeen.add(bo);
    }

    // Graphics ↔ DI
    if (isLabel) continue;
    const diElement = di.byElement.get(bo);
    if (!diElement) continue; // DI_MISSING has already reported this

    if (element.di !== undefined && element.di !== diElement) {
      add(
        "DI_NOT_IN_PLANE",
        `element.di points to a DI entry that is not (or no longer) in a plane of the document`,
        id,
      );
    }

    if (Array.isArray(element.waypoints)) {
      const graphic = (
        element.waypoints as Array<{ x: unknown; y: unknown }>
      ).map((p) => ({ x: num(p.x), y: num(p.y) }));
      const stored = asArray(diElement["waypoint"]).map((w) => ({
        x: num(w["x"]),
        y: num(w["y"]),
      }));
      if (
        graphic.length !== stored.length ||
        graphic.some((p, i) => {
          const s = stored[i];
          return (
            !s ||
            p.x === undefined ||
            p.y === undefined ||
            s.x === undefined ||
            s.y === undefined ||
            Math.abs(p.x - s.x) > tolerance ||
            Math.abs(p.y - s.y) > tolerance
          );
        })
      ) {
        add(
          "DI_WAYPOINTS_MISMATCH",
          `waypoints of the graphic (${String(graphic.length)}) differ from the DI (${String(stored.length)})`,
          id,
        );
      }
    } else if (typeof element.width === "number") {
      const bounds = diElement["bounds"];
      const b = isModdle(bounds)
        ? {
            x: num(bounds["x"]),
            y: num(bounds["y"]),
            width: num(bounds["width"]),
            height: num(bounds["height"]),
          }
        : undefined;
      if (b) {
        const diff = (a: unknown, c: number | undefined): boolean =>
          typeof a !== "number" ||
          c === undefined ||
          Math.abs(a - c) > tolerance;
        if (
          diff(element.x, b.x) ||
          diff(element.y, b.y) ||
          diff(element.width, b.width) ||
          diff(element.height, b.height)
        ) {
          add(
            "DI_BOUNDS_MISMATCH",
            `bounds of the graphic (${String(element.x)},${String(element.y)},${String(element.width)},${String(element.height)}) differ from the DI (${String(b.x)},${String(b.y)},${String(b.width)},${String(b.height)})`,
            id,
          );
        }
      }
    }

    // Boundary: graphical host ↔ attachedToRef
    if (bo.$type === "bpmn:BoundaryEvent") {
      const host = element.host as GraphicLike | undefined;
      const attachedTo = bo["attachedToRef"];
      const hostBo = host?.businessObject;
      if (isModdle(attachedTo) && hostBo !== attachedTo) {
        add(
          "BOUNDARY_HOST_MISMATCH",
          `grafischer Wirt ${host ? String(host.id) : "—"} ≠ attachedToRef ${shortId(attachedTo)}`,
          id,
        );
      }
    }
  }

  // Semantically present, graphically not: only for elements whose DI lies
  // in a plane that is currently displayed.
  const renderedPlanes = new Set<ModdleElement>();
  for (const element of all) {
    const bo = element.businessObject;
    if (!isModdle(bo)) continue;
    const plane = di.planeOf.get(bo);
    if (plane) renderedPlanes.add(plane);
  }
  if (renderedPlanes.size > 0) {
    for (const { element } of walked) {
      if (!isRenderableType(element) || !di.visible.has(element)) continue;
      const plane = di.planeOf.get(element);
      if (!plane || !renderedPlanes.has(plane)) continue;
      if (!semanticSeen.has(element)) {
        add(
          "SEMANTIC_WITHOUT_GRAPHIC",
          `${element.$type} lies in a rendered plane but has no graphical element`,
          shortId(element),
        );
      }
    }
  }
}
