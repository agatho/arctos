// Sprint 3: BPMN XML Parser
// Extracts ProcessStep records from BPMN 2.0 XML for syncing to process_step table
//
// [ARCTOS-FULL-2026-08-31 · OP-037] **This file used to parse BPMN itself.**
//
// It was one of six in `packages/shared` (1,529 lines together) that used
// `fast-xml-parser` and string comparisons, while `packages/bpmn` reads the
// same format a second time. Two answers to the same question — and the
// second was measurably wrong:
//
//   parseBpmnXml(<bpmn:definitions …>)     → 3 steps
//   parseBpmnXml(<definitions …>)          → 3 steps
//   parseBpmnXml(<ns0:definitions …>)      → error "missing <bpmn:definitions>"
//   parseBpmnXml(<semantic:definitions …>) → error "missing <bpmn:definitions>"
//
// The old version compared **prefixes** (`parsed["bpmn:definitions"] ||
// parsed["definitions"]`) instead of namespaces. Tools based on JAXB write
// `ns0:`, Signavio writes `semantic:` — both files are valid BPMN 2.0. In
// operation that meant: `POST /api/v1/processes/import-bpmn-xml` rejected
// them with "Invalid BPMN XML", and saving a version (`versions/route.ts`)
// produced **not a single** `process_step` row — without an error message,
// because the caller catches the throw.
//
// Reading is now done with `parseXml` from `@grc/bpmn/util`: the same reader
// the engine uses for its canonicaliser, synchronous, without dependencies
// and **prefix-independent** — the decision is made via the namespace URI.
//
// Two differences in behaviour, both intended and both justified in the log
// (`docs/UMSETZUNG-WELLE-2B.md`):
//
//  1. **Document order instead of grouping by type.** `fast-xml-parser`
//     bundles identical tags; `sequenceOrder` therefore followed the order of
//     the tag *names*, not that of the elements. A diagram start → task →
//     end → task got the order start, task, task, end.
//  2. **Prefixes no longer play a role.** See above.

import { parseXml, XmlParseError, type XmlElement } from "@grc/bpmn/util";
import type { StepType } from "./types";

// ──────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────

export interface ParsedProcessStep {
  bpmnElementId: string;
  name: string | null;
  stepType: StepType;
  sequenceOrder: number;
}

// ──────────────────────────────────────────────────────────────
// BPMN element type to step_type mapping
//
// Local names, not prefixes: the namespace is checked separately.
// ──────────────────────────────────────────────────────────────

/** The namespace of the BPMN metamodel (OMG formal/2011-01-03). */
const BPMN_MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";

const BPMN_TASK_TYPES = new Set([
  "task",
  "userTask",
  "serviceTask",
  "sendTask",
  "receiveTask",
  "manualTask",
  "businessRuleTask",
  "scriptTask",
]);

const BPMN_GATEWAY_TYPES = new Set([
  "exclusiveGateway",
  "parallelGateway",
  "inclusiveGateway",
  "eventBasedGateway",
  "complexGateway",
]);

const BPMN_EVENT_TYPES = new Set([
  "startEvent",
  "endEvent",
  "intermediateCatchEvent",
  "intermediateThrowEvent",
  "boundaryEvent",
]);

const BPMN_SUBPROCESS_TYPES = new Set([
  "subProcess",
  "adHocSubProcess",
  "transaction",
]);

const BPMN_CALL_ACTIVITY_TYPES = new Set(["callActivity"]);

function getStepType(localName: string): StepType | null {
  if (BPMN_TASK_TYPES.has(localName)) return "task";
  if (BPMN_GATEWAY_TYPES.has(localName)) return "gateway";
  if (BPMN_EVENT_TYPES.has(localName)) return "event";
  if (BPMN_SUBPROCESS_TYPES.has(localName)) return "subprocess";
  if (BPMN_CALL_ACTIVITY_TYPES.has(localName)) return "call_activity";
  return null;
}

// ──────────────────────────────────────────────────────────────
// Parser
// ──────────────────────────────────────────────────────────────

/**
 * Resolution prefix → namespace URI, carried forward one level deeper.
 *
 * That is exactly the part the old version did not have. `xmlns:x="…"` binds
 * `x`, `xmlns="…"` binds the empty prefix, and both apply to the subtree
 * below.
 */
type NsScope = ReadonlyMap<string, string>;

function extendScope(element: XmlElement, parent: NsScope): NsScope {
  let scope: Map<string, string> | undefined;
  for (const attribute of element.attributes) {
    if (attribute.qname === "xmlns") {
      scope ??= new Map(parent);
      scope.set("", attribute.value);
    } else if (attribute.prefix === "xmlns") {
      scope ??= new Map(parent);
      scope.set(attribute.local, attribute.value);
    }
  }
  return scope ?? parent;
}

/**
 * Does this element belong to the BPMN metamodel?
 *
 * If the document declares **no** namespace at all, the local name is taken.
 * Such files occur in existing data (the Excel import produces them) and are
 * no reason to reject them — but they are also the only case in which
 * guessing happens.
 */
function isBpmn(element: XmlElement, scope: NsScope): boolean {
  const uri = scope.get(element.prefix);
  if (uri === undefined) return scope.size === 0;
  return uri === BPMN_MODEL_NS;
}

function attribute(element: XmlElement, name: string): string | undefined {
  for (const candidate of element.attributes) {
    // Unprefixed attributes; there is no `bpmn:id`, and a prefixed `id`
    // would be a foreign attribute.
    if (candidate.prefix === "" && candidate.local === name) {
      return candidate.value;
    }
  }
  return undefined;
}

export function parseBpmnXml(xml: string): ParsedProcessStep[] {
  let root: XmlElement;
  try {
    root = parseXml(xml).root;
  } catch (error) {
    // The reader's message is more precise than "invalid XML" — it names the
    // offset. The caller (`validateBpmnXml`) passes it on.
    throw error instanceof XmlParseError
      ? new Error(`Invalid BPMN XML: ${error.message}`)
      : error;
  }

  const rootScope = extendScope(root, new Map<string, string>());
  if (root.local !== "definitions" || !isBpmn(root, rootScope)) {
    throw new Error(
      "Invalid BPMN XML: missing <bpmn:definitions> root element",
    );
  }

  const processes: XmlElement[] = [];
  for (const child of root.children) {
    if (child.kind !== "element") continue;
    const scope = extendScope(child, rootScope);
    if (child.local === "process" && isBpmn(child, scope)) {
      processes.push(child);
    }
  }
  if (processes.length === 0) {
    throw new Error("Invalid BPMN XML: missing <bpmn:process> element");
  }

  const steps: ParsedProcessStep[] = [];
  for (const process of processes) {
    collectSteps(process, extendScope(process, rootScope), steps);
  }

  // Numbering only at the end — continuous across all pools, as before.
  steps.forEach((step, index) => {
    step.sequenceOrder = index + 1;
  });
  return steps;
}

/**
 * The steps of a container, in **document order**.
 *
 * A subprocess counts as a step itself and is entered afterwards — the same
 * order as before, only without the grouping by tag name.
 */
function collectSteps(
  container: XmlElement,
  scope: NsScope,
  steps: ParsedProcessStep[],
): void {
  for (const child of container.children) {
    if (child.kind !== "element") continue;
    const childScope = extendScope(child, scope);
    if (!isBpmn(child, childScope)) continue;

    const stepType = getStepType(child.local);
    if (stepType === null) continue;

    const id = attribute(child, "id");
    if (!id) continue;

    steps.push({
      bpmnElementId: id,
      name: attribute(child, "name") ?? null,
      stepType,
      // Reassigned at the end of `parseBpmnXml`.
      sequenceOrder: steps.length + 1,
    });

    if (stepType === "subprocess") {
      collectSteps(child, childScope, steps);
    }
  }
}

// ──────────────────────────────────────────────────────────────
// Validator
// ──────────────────────────────────────────────────────────────

export function validateBpmnXml(xml: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  try {
    const steps = parseBpmnXml(xml);

    // Must have at least one start event
    const hasStart = steps.some(
      (s) =>
        s.bpmnElementId.toLowerCase().includes("start") ||
        s.stepType === "event",
    );
    if (!hasStart) {
      errors.push("BPMN XML must contain at least one start event");
    }

    // Must have at least one end event
    const hasEnd = steps.some(
      (s) =>
        s.bpmnElementId.toLowerCase().includes("end") || s.stepType === "event",
    );
    if (!hasEnd) {
      errors.push("BPMN XML must contain at least one end event");
    }

    // Must have at least one task
    const hasTasks = steps.some((s) => s.stepType === "task");
    if (!hasTasks) {
      errors.push("BPMN XML must contain at least one task");
    }

    // Check for diagram layout (BPMNDiagram element)
    if (!xml.includes("BPMNDiagram") && !xml.includes("bpmndi:BPMNDiagram")) {
      errors.push(
        "BPMN XML must contain a BPMNDiagram element with layout coordinates",
      );
    }
  } catch (e) {
    errors.push(`XML parsing failed: ${(e as Error).message}`);
  }

  return { valid: errors.length === 0, errors };
}

// ──────────────────────────────────────────────────────────────
// Empty BPMN XML Template
// ──────────────────────────────────────────────────────────────

export const EMPTY_BPMN_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="StartEvent_1" name="Start" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1">
        <dc:Bounds x="179" y="159" width="36" height="36" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
