/**
 * Copying and pasting semantic objects.
 *
 * The core of the problem: `diagram-js`' `copy-paste` copies the **graphical**
 * tree. It does not care about the semantic tree — and that is exactly where
 * everything lives that ARCTOS values in an element: name, event definition
 * and above all `bpmn:extensionElements` with `arctos:grcMetadata` (risks,
 * controls, RACI, retention periods, BCM metrics).
 *
 * Two design decisions, neither of them obvious:
 *
 * **(1) An intermediate form instead of shared objects.** Copying produces a
 * *transcript* of plain values, not a reference to the moddle objects.
 * Pasting creates new moddle objects from it. If the objects were kept, the
 * pasted element would hang off the original's `$parent`; an undo would then
 * leave subtrees behind that are still in the tree but no longer belong to
 * anyone. `ReplaceShapeHandler` has had exactly this bug once before
 * (STUFE2-A1 §6b) — the same trap, a different place.
 *
 * **(2) References are not copied, contained objects are.** `moddle`
 * distinguishes the two in the descriptor (`isReference`), and it is read
 * here rather than guessed. If it is missing (hand-built object in a test), a
 * list of names serves as a fallback. A copied `sourceRef` would be a pointer
 * to an element of the original — pasting would create an edge connecting two
 * different diagrams.
 *
 * **What deliberately does not come along:** the `id`. It is reassigned on
 * paste because it has to be unique within the document. This is the one
 * place where ARCTOS' principle "the ID stays" (see `shape.replace`) does
 * *not* apply: a copy is a second element, and two elements with the same ID
 * would be an unreadable file.
 */

import type { ModdleElement } from "../types";

/** Transcript of a semantic object. */
export interface SemanticSnapshot {
  readonly type: string;
  readonly attrs: Readonly<Record<string, unknown>>;
  readonly children: Readonly<Record<string, readonly SemanticSnapshot[]>>;
  /** Unknown attributes that `moddle` kept verbatim. */
  readonly extraAttrs?: Readonly<Record<string, unknown>> | undefined;
  /**
   * Elements of an **unregistered** extension (Camunda, Signavio, …).
   *
   * `moddle` stores them as generic objects: no descriptor with properties,
   * but `$children` and `$body` instead. Skipping them would be silent data
   * loss of exactly the kind Plan §5.3 forbids — a copied task would lose its
   * Camunda configuration, and that would only be noticed in operation.
   */
  readonly generic?: boolean | undefined;
  /** Namespace of a generic element — `createAny` needs it. */
  readonly nsUri?: string | undefined;
  /** Text content of a generic element. */
  readonly body?: string | undefined;
  /** Child elements of a generic element. */
  readonly anyChildren?: readonly SemanticSnapshot[] | undefined;
}

/**
 * Properties that never belong in a copy: identity, structure, graphics
 * reference and the flow lists maintained on both sides.
 */
const NEVER_COPIED: ReadonlySet<string> = new Set([
  "id",
  "$type",
  "$parent",
  "$instanceOf",
  "$descriptor",
  "di",
  "incoming",
  "outgoing",
  "flowElements",
  "artifacts",
  "laneSets",
  "lanes",
  "childLaneSet",
  "flowNodeRef",
  "participants",
  "messageFlows",
  "sourceRef",
  "targetRef",
  "attachedToRef",
  "default",
  "processRef",
  "categoryValueRef",
  "dataInputAssociations",
  "dataOutputAssociations",
  "ioSpecification",
  "calledElement",
  "eventDefinitionRef",
]);

interface Descriptor {
  isGeneric?: boolean;
  ns?: { uri?: string };
  properties?: Array<{
    name?: string;
    isReference?: boolean;
    isMany?: boolean;
  }>;
}

/** Is this property a reference according to the metamodel? */
function isReferenceProperty(bo: ModdleElement, name: string): boolean {
  const descriptor = (bo as { $descriptor?: Descriptor }).$descriptor;
  const property = descriptor?.properties?.find((entry) => entry.name === name);
  if (property) return property.isReference === true;
  // Fallback for objects without a descriptor: BPMN naming convention.
  return name.endsWith("Ref") || name.endsWith("Refs");
}

function isModdle(value: unknown): value is ModdleElement {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { $type?: unknown }).$type === "string"
  );
}

function descriptorOf(bo: ModdleElement): Descriptor | undefined {
  return (bo as { $descriptor?: Descriptor }).$descriptor;
}

/**
 * Creates the transcript of a semantic object.
 *
 * `root` distinguishes the **identity** of the copied element from the
 * **payload** beneath it. That is no subtlety: `arctos:riskRef/@id` is a
 * foreign key into the ARCTOS database ("Risk 4711"), not the identifier of a
 * diagram element. If it were discarded like the element `id`, a copied task
 * would lose exactly the link for whose sake the copy carries GRC data at all
 * — and the loss would be silent.
 */
export function snapshotOf(bo: ModdleElement, root = true): SemanticSnapshot {
  const descriptor = descriptorOf(bo);
  if (descriptor?.isGeneric === true) {
    return snapshotOfGeneric(bo, descriptor);
  }
  const attrs: Record<string, unknown> = {};
  const children: Record<string, SemanticSnapshot[]> = {};

  for (const [name, value] of Object.entries(bo)) {
    if (name === "id" ? root : NEVER_COPIED.has(name)) continue;
    if (name.startsWith("$")) continue;
    if (isReferenceProperty(bo, name)) continue;

    if (isModdle(value)) {
      children[name] = [snapshotOf(value, false)];
      continue;
    }
    if (Array.isArray(value)) {
      const nested = value.filter(isModdle);
      if (nested.length === value.length && nested.length > 0) {
        children[name] = nested.map((entry) => snapshotOf(entry, false));
      } else if (nested.length === 0) {
        attrs[name] = value.map((entry) => entry as unknown);
      }
      continue;
    }
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      attrs[name] = value;
    }
  }

  const extra = (bo as { $attrs?: Record<string, unknown> }).$attrs;
  const extraAttrs =
    extra && typeof extra === "object"
      ? Object.fromEntries(
          Object.entries(extra).filter(([name]) => name !== "id"),
        )
      : undefined;

  return { type: bo.$type, attrs, children, extraAttrs };
}

/** Transcript of a generic (unregistered) element. */
function snapshotOfGeneric(
  bo: ModdleElement,
  descriptor: Descriptor,
): SemanticSnapshot {
  const attrs: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(bo)) {
    if (name.startsWith("$")) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      attrs[name] = value;
    }
  }
  const children = (bo as { $children?: unknown }).$children;
  const body = (bo as { $body?: unknown }).$body;
  const extra = (bo as { $attrs?: Record<string, unknown> }).$attrs;
  return {
    type: bo.$type,
    attrs,
    children: {},
    generic: true,
    nsUri: descriptor.ns?.uri ?? "",
    ...(typeof body === "string" ? { body } : {}),
    ...(Array.isArray(children)
      ? {
          anyChildren: children
            .filter(isModdle)
            .map((child) => snapshotOf(child, false)),
        }
      : {}),
    ...(extra && typeof extra === "object" ? { extraAttrs: { ...extra } } : {}),
  };
}

export interface FactoryLike {
  create(
    type: string,
    attrs?: Record<string, unknown>,
    options?: { parent?: ModdleElement; id?: string },
  ): ModdleElement;
  /** Access to `moddle.createAny` for generic elements. */
  readonly moddle?: {
    create(type: string, properties?: Record<string, unknown>): ModdleElement;
    createAny(
      name: string,
      nsUri: string,
      properties?: Record<string, unknown>,
    ): ModdleElement;
  };
}

/**
 * Builds new moddle objects from a transcript.
 *
 * The IDs are assigned by the factory (`BpmnFactory` counts across the
 * **whole** document, `src/modeling/ids.ts`); `$parent` is set as soon as the
 * container is known — both are conditions of the invariant checker.
 */
export function materialize(
  factory: FactoryLike,
  snapshot: SemanticSnapshot,
  parent?: ModdleElement,
): ModdleElement {
  if (snapshot.generic === true) {
    return materializeGeneric(factory, snapshot, parent);
  }
  // Only the copied element itself goes through the element factory and gets
  // a fresh identifier there that is free across the document. Everything
  // beneath it is created directly via `moddle`: event definitions and GRC
  // data need no diagram identifier, and a foreign key such as
  // `arctos:riskRef/@id` would be rejected by the factory as an identifier
  // already in use.
  const element = parent
    ? createNested(factory, snapshot, parent)
    : factory.create(snapshot.type, { ...snapshot.attrs });
  for (const [name, entries] of Object.entries(snapshot.children)) {
    const created = entries.map((child) =>
      materialize(factory, child, element),
    );
    element[name] =
      created.length === 1 && !isManyLike(element, name) ? created[0] : created;
  }
  if (snapshot.extraAttrs && Object.keys(snapshot.extraAttrs).length > 0) {
    const existing = (element as { $attrs?: Record<string, unknown> }).$attrs;
    element["$attrs"] = { ...(existing ?? {}), ...snapshot.extraAttrs };
  }
  return element;
}

/**
 * Rebuild a generic element.
 *
 * `moddle.createAny` is the intended route for this: it creates an object
 * with the descriptor the writer needs to output it unchanged again. Without
 * `moddle` — say in a test with a dummy factory — the element is left out
 * instead of creating an object that the export later silently swallows.
 */
function materializeGeneric(
  factory: FactoryLike,
  snapshot: SemanticSnapshot,
  parent?: ModdleElement,
): ModdleElement {
  const moddle = factory.moddle;
  if (!moddle) {
    throw new Error(
      `The generic element ${snapshot.type} cannot be copied without moddle.`,
    );
  }
  const element = moddle.createAny(snapshot.type, snapshot.nsUri ?? "", {
    ...snapshot.attrs,
  });
  if (parent) element["$parent"] = parent;
  if (snapshot.body !== undefined) element["$body"] = snapshot.body;
  if (snapshot.extraAttrs && Object.keys(snapshot.extraAttrs).length > 0) {
    element["$attrs"] = { ...snapshot.extraAttrs };
  }
  if (snapshot.anyChildren && snapshot.anyChildren.length > 0) {
    element["$children"] = snapshot.anyChildren.map((child) =>
      materialize(factory, child, element),
    );
  }
  return element;
}

function createNested(
  factory: FactoryLike,
  snapshot: SemanticSnapshot,
  parent: ModdleElement,
): ModdleElement {
  const moddle = factory.moddle;
  const element = moddle
    ? moddle.create(snapshot.type, { ...snapshot.attrs })
    : factory.create(snapshot.type, { ...snapshot.attrs }, { parent });
  element["$parent"] = parent;
  return element;
}

function isManyLike(bo: ModdleElement, name: string): boolean {
  const descriptor = (bo as { $descriptor?: Descriptor }).$descriptor;
  const property = descriptor?.properties?.find((entry) => entry.name === name);
  if (property) return property.isMany === true;
  return name.endsWith("s");
}

/** Does the transcript carry GRC data? Needed for the announcement. */
export function hasGrcMetadata(snapshot: SemanticSnapshot): boolean {
  const nested = [
    ...Object.values(snapshot.children).flat(),
    ...(snapshot.anyChildren ?? []),
  ];
  for (const child of nested) {
    if (child.type.startsWith("arctos:")) return true;
    if (hasGrcMetadata(child)) return true;
  }
  return false;
}
