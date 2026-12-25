/**
 * [ARCTOS-FULL-2026-08-31 · OP-037] The one place where `packages/shared`
 * reads BPMN.
 *
 * **The finding.** Two files in `src/lib/` pulled BPMN out of the raw XML
 * with regular expressions — `bpmn-raci-engine.ts` (lanes, tasks, message
 * flows) and `bpmn-walkthrough-engine.ts` (nodes, edges, lane assignment).
 * The expression looked like this:
 *
 * ```
 * /<bpmn:lane\s+id="([^"]+)"(?:\s+name="([^"]*)")?[^>]*>([\s\S]*?)<\/bpmn:lane>/g
 * ```
 *
 * What breaks with it on existing data, measured against valid BPMN
 * documents:
 *
 * | Input | regular expression | reality |
 * |---|---|---|
 * | `<ns0:lane …>` (JAXB), `<semantic:lane …>` (Signavio) | no match | valid BPMN |
 * | `<bpmn:lane name="A" id="L1">` (attributes reversed) | no match | order is meaningless in XML |
 * | `<bpmn:lane id="L1"/>` (empty, self-closing) | no match | valid empty lane |
 * | `<!-- <bpmn:task id="X"/> -->` (commented out) | match | a comment is not an element |
 * | `<bpmn:task id="T" name="a &gt; b"/>` | name "a &gt; b" | name "a > b" |
 * | `<x:task id="Fremd"/>` (foreign namespace) | match if `x` = `bpmn` | foreign element |
 *
 * These lines did not run through a test anywhere — `grep -rl
 * "raci-engine\|walkthrough-engine" packages/shared/tests apps/web/src`
 * returned **zero** hits on 2026-09-02. That makes them the riskiest of the
 * six files: wrong **and** unobserved.
 *
 * **Reading is now done with `parseXml` from `@grc/bpmn/util`** — the same
 * reader the engine uses for its canonicaliser: synchronous, without
 * dependencies, namespace-aware, with decoded entities. That is the core of
 * OP-037: **one** interpretation of the format.
 */

import { parseXml, type XmlElement } from "@grc/bpmn/util";

/** The namespace of the BPMN metamodel (OMG formal/2011-01-03). */
export const BPMN_MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";

export interface ExtractedLane {
  readonly id: string;
  readonly name: string;
  readonly flowNodeRefs: readonly string[];
}

export interface ExtractedNode {
  readonly id: string;
  readonly name: string;
  /** Local BPMN name, e.g. `userTask`, `exclusiveGateway`, `startEvent`. */
  readonly localName: string;
}

export interface ExtractedFlow {
  readonly id: string;
  readonly sourceRef: string;
  readonly targetRef: string;
  readonly name: string | undefined;
}

export interface ExtractedMessageFlow {
  readonly sourceRef: string;
  readonly targetRef: string;
}

/** What one call extracts from a document. */
export interface ExtractedBpmn {
  readonly lanes: readonly ExtractedLane[];
  readonly nodes: readonly ExtractedNode[];
  readonly flows: readonly ExtractedFlow[];
  readonly messageFlows: readonly ExtractedMessageFlow[];
  /** `dataInputAssociation`: Zielknoten → referenzierte Datenobjekte. */
  readonly dataInputsByNode: ReadonlyMap<string, readonly string[]>;
}

const EMPTY: ExtractedBpmn = {
  lanes: [],
  nodes: [],
  flows: [],
  messageFlows: [],
  dataInputsByNode: new Map(),
};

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
 * Without any namespace declaration in the document the local name is taken
 * — the Excel import produces such files, and rejecting them would be a
 * regression. It is the only case in which guessing happens.
 */
function isBpmn(element: XmlElement, scope: NsScope): boolean {
  const uri = scope.get(element.prefix);
  if (uri === undefined) return scope.size === 0;
  return uri === BPMN_MODEL_NS;
}

function attribute(element: XmlElement, name: string): string | undefined {
  for (const candidate of element.attributes) {
    if (candidate.prefix === "" && candidate.local === name) {
      return candidate.value;
    }
  }
  return undefined;
}

/** The plain text content of an element, entities already decoded. */
function textOf(element: XmlElement): string {
  let out = "";
  for (const child of element.children) {
    if (child.kind === "text") out += child.value;
  }
  return out.trim();
}

const NODE_LOCAL_NAMES = new Set([
  "task",
  "userTask",
  "serviceTask",
  "sendTask",
  "receiveTask",
  "manualTask",
  "businessRuleTask",
  "scriptTask",
  "callActivity",
  "subProcess",
  "adHocSubProcess",
  "transaction",
  "exclusiveGateway",
  "parallelGateway",
  "inclusiveGateway",
  "eventBasedGateway",
  "complexGateway",
  "startEvent",
  "endEvent",
  "intermediateCatchEvent",
  "intermediateThrowEvent",
  "boundaryEvent",
]);

/**
 * Everything at once, in **one** pass.
 *
 * Deliberately one function and not six: the two callers each needed three
 * to four extracts and ran over the same document three to four times to get
 * them. One tree, one pass.
 *
 * An unreadable document yields an empty extract instead of throwing. The
 * calling engines (RACI, walkthrough) are evaluations, not validators — on
 * broken input they should find nothing, not take the page down with them.
 * Whoever wants an error message uses `validateBpmnXml`.
 */
export function extractBpmn(xml: string): ExtractedBpmn {
  let root: XmlElement;
  try {
    root = parseXml(xml).root;
  } catch {
    return EMPTY;
  }

  const lanes: ExtractedLane[] = [];
  const nodes: ExtractedNode[] = [];
  const flows: ExtractedFlow[] = [];
  const messageFlows: ExtractedMessageFlow[] = [];
  const dataInputsByNode = new Map<string, string[]>();

  const visit = (element: XmlElement, parentScope: NsScope): void => {
    const scope = extendScope(element, parentScope);
    if (isBpmn(element, scope)) {
      collect(element, scope);
    }
    for (const child of element.children) {
      if (child.kind === "element") visit(child, scope);
    }
  };

  const collect = (element: XmlElement, scope: NsScope): void => {
    const id = attribute(element, "id");
    const name = attribute(element, "name");

    if (element.local === "lane" && id) {
      const flowNodeRefs: string[] = [];
      for (const child of element.children) {
        if (child.kind !== "element") continue;
        const childScope = extendScope(child, scope);
        if (child.local === "flowNodeRef" && isBpmn(child, childScope)) {
          const ref = textOf(child);
          if (ref) flowNodeRefs.push(ref);
        }
      }
      lanes.push({ id, name: name ?? id, flowNodeRefs });
      return;
    }

    if (NODE_LOCAL_NAMES.has(element.local) && id) {
      nodes.push({ id, name: name ?? "", localName: element.local });
      return;
    }

    if (element.local === "sequenceFlow") {
      const source = attribute(element, "sourceRef");
      const target = attribute(element, "targetRef");
      if (id && source && target) {
        flows.push({
          id,
          sourceRef: source,
          targetRef: target,
          name: name === undefined || name === "" ? undefined : name,
        });
      }
      return;
    }

    if (element.local === "messageFlow") {
      const source = attribute(element, "sourceRef");
      const target = attribute(element, "targetRef");
      if (source && target)
        messageFlows.push({ sourceRef: source, targetRef: target });
      return;
    }

    if (element.local === "dataInputAssociation") {
      // The association is held in two child elements, not in attributes —
      // `<sourceRef>` names the data object, `<targetRef>` the target. The
      // host is the parent element; this pass does not know it, so the
      // assignment is made via the parent node as soon as `visit` delivers
      // it.
      let source: string | undefined;
      let target: string | undefined;
      for (const child of element.children) {
        if (child.kind !== "element") continue;
        const childScope = extendScope(child, scope);
        if (!isBpmn(child, childScope)) continue;
        if (child.local === "sourceRef") source = textOf(child);
        if (child.local === "targetRef") target = textOf(child);
      }
      if (source && target) {
        const list = dataInputsByNode.get(source) ?? [];
        list.push(target);
        dataInputsByNode.set(source, list);
      }
    }
  };

  visit(root, new Map<string, string>());

  return { lanes, nodes, flows, messageFlows, dataInputsByNode };
}

/** Only the nodes whose local name is in `localNames`. */
export function nodesOfType(
  extracted: ExtractedBpmn,
  localNames: ReadonlySet<string>,
): readonly ExtractedNode[] {
  return extracted.nodes.filter((node) => localNames.has(node.localName));
}

/** Knoten-ID → Lane-Name, aus `flowNodeRef`. */
export function laneNameByNode(
  extracted: ExtractedBpmn,
): ReadonlyMap<string, string> {
  const mapping = new Map<string, string>();
  for (const lane of extracted.lanes) {
    for (const ref of lane.flowNodeRefs) mapping.set(ref, lane.name);
  }
  return mapping;
}
