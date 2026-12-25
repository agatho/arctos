/**
 * Schema check over the **raw text** of a BPMN file.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-043] `STUFE2-A1-MODELING.md` §7.11 records:
 * "The invariants check referential integrity, not schema conformance. An
 * attribute with the wrong type (`cancelActivity="ja"`) does not stand out
 * here."
 *
 * **Why this is worse than it sounds — measured.** `bpmn-moddle` reads
 * `cancelActivity="ja"` and puts `false` into the model. Without a warning.
 * On save, `cancelActivity="false"` then ends up in the file. On a boundary
 * event `false` means "non-interrupting"; the schema default is `true`. A
 * typo thus turns into a **silent reinterpretation of the process**: a
 * boundary event that was meant to cancel the activity afterwards runs
 * alongside it — and the file claiming this was written by ARCTOS. The same
 * applies to `isInterrupting`, `isExecutable`, `isCollection`,
 * `parallelMultiple` and every other `Boolean`.
 *
 * Reproduced with `bpmn-moddle@10`:
 *
 * ```
 * <bpmn:boundaryEvent id="B" attachedToRef="T" cancelActivity="ja"/>
 *   → { cancelActivity: false }, warnings: []
 *   → Export: cancelActivity="false"
 * ```
 *
 * **That is why this file checks the text and not the tree.** The moment a
 * model exists, the information is already gone: `"ja"` has become `false`
 * and can no longer be told apart from a real `false`. A schema check that
 * works on the parsed model fundamentally cannot find this defect.
 *
 * **What is checked here — and what is not.** A full XSD run against
 * `BPMN20.xsd` would need an XSD processor; none of those present in the tree
 * is one, and bringing one along would mean taking on a dependency for one
 * checking step. Instead the schema that is there anyway is used: the
 * **metamodel of `bpmn-moddle`** is the machine-readable form of the same
 * declarations — types, attributes, default values, references. Checked with
 * it are:
 *
 *  1. **Lexical attribute types.** `Boolean`, `Integer`, `Real` against the
 *     spellings XML Schema Part 2 allows (`xsd:boolean` allows
 *     `true`/`false`/`1`/`0` and nothing else).
 *  2. **Unknown attributes** on known types, provided they are in the BPMN,
 *     DI, DC or BPMNDI namespace. Foreign namespaces are explicitly allowed
 *     (Camunda, Signavio, `arctos:`) and are not reported — preserving
 *     foreign extensions is a promise of this layer.
 *  3. **Unknown elements** in the same namespaces.
 *  4. **Empty mandatory identifiers**: an `id` attribute that is empty is not
 *     an `xsd:ID`.
 *
 * **Not** checked: content models (which children in which order),
 * cardinalities and the rules that BPMN 2.0 states in prose instead of in the
 * schema. Whoever needs that needs an XSD processor; this checker explicitly
 * does not say that a file without findings *is* schema-conformant.
 */

import { arctosModdle } from "../model/moddle";

/** Namespaces this check is responsible for. */
export const SCHEMA_NAMESPACES: readonly string[] = [
  "http://www.omg.org/spec/BPMN/20100524/MODEL",
  "http://www.omg.org/spec/BPMN/20100524/DI",
  "http://www.omg.org/spec/DD/20100524/DC",
  "http://www.omg.org/spec/DD/20100524/DI",
];

export type SchemaFindingKind =
  "attribute-type" | "unknown-attribute" | "unknown-element" | "empty-id";

export interface SchemaFinding {
  readonly kind: SchemaFindingKind;
  /** Qualified element name, as it appears in the document. */
  readonly element: string;
  /** `id` of the element, if it carries one — otherwise `undefined`. */
  readonly elementId?: string;
  readonly attribute?: string;
  readonly value?: string;
  /** The declared type that was checked against. */
  readonly expected?: string;
  /** 1-based line in the document. */
  readonly line: number;
  readonly detail: string;
}

interface PropertyDescriptor {
  readonly name: string;
  readonly type: string;
  readonly isAttr?: boolean;
  readonly isReference?: boolean;
}

interface TypeDescriptor {
  readonly properties: readonly PropertyDescriptor[];
}

interface Registry {
  getPackages(): readonly { prefix: string; uri: string }[];
}

/**
 * `xsd:boolean` — exactly four spellings. `"ja"`, `"yes"`, `"True"` and `""`
 * are not among them.
 */
const XSD_BOOLEAN = /^(?:true|false|1|0)$/;
/** `xsd:integer` — sign and digits, no exponent, no point. */
const XSD_INTEGER = /^[+-]?\d+$/;
/** `xsd:double`/`xsd:decimal` — decimal point and exponent allowed. */
const XSD_REAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/** `xsd:ID`/`xsd:IDREF` are NCNames: no colon, no leading digit. */
const XSD_NCNAME = /^[A-Za-z_][\w.-]*$/;

/**
 * Opening, self-closing and closing tags in one pass.
 *
 * All three together are needed, because an element name alone is not
 * decidable: `<bpmn:incoming>` is **not a type** but a property of
 * `bpmn:FlowNode`, and `<di:waypoint>` one of `bpmndi:BPMNEdge`. Without the
 * parent stack the checker would report every other line of a valid document
 * as an unknown element — measured: 10 findings in
 * `synth-without-di-section` alone, all of them wrong.
 */
const TAG =
  /<(\/)?([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)((?:\s+[^<>]*?)?)(\/)?>/g;
const ATTRIBUTE = /([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)\s*=\s*"([^"]*)"/g;
const COMMENT_OR_PI =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>/g;

function lineOf(xml: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < xml.length; i += 1) {
    if (xml.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/** Prefix → namespace from the document's `xmlns:` declarations. */
function namespaceBindings(xml: string): Map<string, string> {
  const bindings = new Map<string, string>();
  const pattern = /xmlns(?::([A-Za-z_][\w.-]*))?\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    bindings.set(match[1] ?? "", match[2] ?? "");
  }
  return bindings;
}

/** Namespace → moddle prefix (`bpmn`, `bpmndi`, `dc`, `di`, `arctos`, …). */
function moddlePrefixes(): Map<string, string> {
  const registry = (arctosModdle as unknown as { registry: Registry }).registry;
  const out = new Map<string, string>();
  for (const pkg of registry.getPackages()) out.set(pkg.uri, pkg.prefix);
  return out;
}

function descriptorFor(qualified: string): TypeDescriptor | undefined {
  try {
    const type = arctosModdle.getType(qualified) as
      { $descriptor?: TypeDescriptor } | undefined;
    return type?.$descriptor;
  } catch {
    // `getType` throws for an unknown name. That is not an error here but
    // the answer "I don't know that one" — and it is evaluated above.
    return undefined;
  }
}

/**
 * The moddle type name for a document tag, or `undefined` if the tag is in
 * none of the checked namespaces.
 *
 * BPMN writes element names in lower case (`<bpmn:boundaryEvent>`), the
 * types are capitalised (`bpmn:BoundaryEvent`) — the same transcription
 * `bpmn-moddle` performs when reading.
 */
function typeNameOf(
  tag: string,
  bindings: ReadonlyMap<string, string>,
  prefixes: ReadonlyMap<string, string>,
): { qualified: string; known: boolean } | undefined {
  const colon = tag.indexOf(":");
  const prefix = colon === -1 ? "" : tag.slice(0, colon);
  const local = colon === -1 ? tag : tag.slice(colon + 1);
  const uri = bindings.get(prefix);
  if (!uri || !SCHEMA_NAMESPACES.includes(uri)) return undefined;
  const moddlePrefix = prefixes.get(uri);
  if (!moddlePrefix) return undefined;
  const qualified = `${moddlePrefix}:${local.charAt(0).toUpperCase()}${local.slice(1)}`;
  return { qualified, known: descriptorFor(qualified) !== undefined };
}

/** Is `tag` a property of `parentType` declared in the metamodel? */
function isDeclaredProperty(
  parentType: string | undefined,
  tag: string,
): boolean {
  if (!parentType) return false;
  const descriptor = descriptorFor(parentType);
  if (!descriptor) return false;
  const local = tag.includes(":") ? tag.slice(tag.indexOf(":") + 1) : tag;
  return descriptor.properties.some((property) => {
    const name = property.name.includes(":")
      ? property.name.slice(property.name.indexOf(":") + 1)
      : property.name;
    return name === local;
  });
}

function lexicallyValid(type: string, value: string): boolean {
  switch (type) {
    case "Boolean":
      return XSD_BOOLEAN.test(value);
    case "Integer":
      return XSD_INTEGER.test(value);
    case "Real":
      return XSD_REAL.test(value);
    default:
      return true;
  }
}

/**
 * Checks a BPMN document against the metamodel.
 *
 * Returns the findings in document order. An empty list means "no finding
 * of these four kinds" — see the restriction in the file header.
 */
export function checkSchema(xml: string): SchemaFinding[] {
  const findings: SchemaFinding[] = [];
  const bindings = namespaceBindings(xml);
  const prefixes = moddlePrefixes();

  // Replace comments, PIs and CDATA with spaces of the same length: that way
  // all line numbers and offsets stay put, and a `<task>` in a comment is not
  // read as an element.
  const scannable = xml.replace(COMMENT_OR_PI, (block) =>
    block.replace(/[^\n]/g, " "),
  );

  TAG.lastIndex = 0;
  let tagMatch: RegExpExecArray | null;
  /** The open elements, each with its moddle type name (if known). */
  const stack: (string | undefined)[] = [];
  while ((tagMatch = TAG.exec(scannable)) !== null) {
    const closing = tagMatch[1] === "/";
    const tag = tagMatch[2] ?? "";
    const attributeBlock = tagMatch[3] ?? "";
    const selfClosing = tagMatch[4] === "/";
    if (closing) {
      stack.pop();
      continue;
    }
    const line = lineOf(scannable, tagMatch.index);
    const resolved = typeNameOf(tag, bindings, prefixes);
    const parentType = stack[stack.length - 1];
    if (!selfClosing)
      stack.push(resolved?.known ? resolved.qualified : undefined);
    if (!resolved) continue;

    const attributes = new Map<string, string>();
    ATTRIBUTE.lastIndex = 0;
    let attributeMatch: RegExpExecArray | null;
    while ((attributeMatch = ATTRIBUTE.exec(attributeBlock)) !== null) {
      attributes.set(attributeMatch[1] ?? "", attributeMatch[2] ?? "");
    }
    const elementId = attributes.get("id");

    if (!resolved.known) {
      // Second attempt: in BPMN, element names are not only types but also
      // **properties** of their parent element — `<bpmn:incoming>` is a
      // property of `bpmn:FlowNode`, `<di:waypoint>` one of
      // `bpmndi:BPMNEdge`. Both are in the metamodel, just in a different
      // place.
      if (isDeclaredProperty(parentType, tag)) continue;
      findings.push({
        kind: "unknown-element",
        element: tag,
        ...(elementId === undefined ? {} : { elementId }),
        line,
        detail:
          `<${tag}> is in the BPMN namespace but is not declared there ` +
          `(looked up as ${resolved.qualified}).`,
      });
      continue;
    }

    const descriptor = descriptorFor(resolved.qualified);
    const byName = new Map<string, PropertyDescriptor>();
    for (const property of descriptor?.properties ?? []) {
      if (property.isAttr !== true) continue;
      const local = property.name.includes(":")
        ? property.name.slice(property.name.indexOf(":") + 1)
        : property.name;
      byName.set(local, property);
    }

    for (const [name, value] of attributes) {
      if (name === "xmlns" || name.startsWith("xmlns:")) continue;
      if (name.includes(":")) {
        // Foreign attribute (`camunda:assignee`, `xsi:type`, …). Deliberately
        // not checked: foreign vocabularies stay untouched, and this layer
        // does not know their schema.
        continue;
      }
      const property = byName.get(name);
      if (!property) {
        findings.push({
          kind: "unknown-attribute",
          element: tag,
          ...(elementId === undefined ? {} : { elementId }),
          attribute: name,
          value,
          line,
          detail: `${resolved.qualified} has no attribute "${name}".`,
        });
        continue;
      }
      if (name === "id" && value.trim() === "") {
        findings.push({
          kind: "empty-id",
          element: tag,
          attribute: name,
          value,
          line,
          detail: `<${tag}> carries an empty id; xsd:ID does not allow that.`,
        });
        continue;
      }
      if (!lexicallyValid(property.type, value)) {
        findings.push({
          kind: "attribute-type",
          element: tag,
          ...(elementId === undefined ? {} : { elementId }),
          attribute: name,
          value,
          expected: property.type,
          line,
          detail:
            `${resolved.qualified}/@${name} is declared as ${property.type}, ` +
            `the document has "${value}". ` +
            (property.type === "Boolean"
              ? "bpmn-moddle silently reads `false` from it and writes that " +
                "back on the next save — so the value is not discarded " +
                "but reinterpreted."
              : "The value is discarded or reinterpreted on reading."),
        });
        continue;
      }
      if (
        property.isReference === true &&
        value !== "" &&
        !XSD_NCNAME.test(value)
      ) {
        findings.push({
          kind: "attribute-type",
          element: tag,
          ...(elementId === undefined ? {} : { elementId }),
          attribute: name,
          value,
          expected: "IDREF",
          line,
          detail:
            `${resolved.qualified}/@${name} is a reference and must be an ` +
            `NCName; "${value}" is not one.`,
        });
      }
    }
  }
  return findings;
}

/** One line per finding, in the form a check report needs. */
export function formatSchemaFindings(
  findings: readonly SchemaFinding[],
): string {
  return findings
    .map(
      (finding) =>
        `  line ${finding.line}  [${finding.kind}] ${finding.element}` +
        (finding.elementId ? `#${finding.elementId}` : "") +
        (finding.attribute ? `/@${finding.attribute}` : "") +
        `\n      ${finding.detail}`,
    )
    .join("\n");
}
