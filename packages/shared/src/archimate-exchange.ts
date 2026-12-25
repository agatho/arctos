// [OP-395] ArchiMate Open Exchange Format (The Open Group, schema 3.x):
// writing an organisation's architecture elements and relationships, and
// reading a model exported from Archi or another ArchiMate tool.
//
// Element types map onto the architecture types of the platform; types
// without a counterpart are reported, not guessed. Two relationships run the
// other way round in ArchiMate: Composition points from the whole to the part
// (here "composes" points from the part to the whole), and Assignment points
// from the node to what it hosts (here "runs_on" points from the application
// to the node).

import { XMLParser, XMLValidator } from "fast-xml-parser";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/";
const XSI = "http://www.w3.org/2001/XMLSchema-instance";

type Layer = "business" | "application" | "technology";

/** Platform type -> ArchiMate element type. */
const EXPORT_TYPE: Record<string, string> = {
  business_capability: "Capability",
  business_service: "BusinessService",
  business_function: "BusinessFunction",
  application: "ApplicationComponent",
  app_component: "ApplicationComponent",
  app_service: "ApplicationService",
  app_interface: "ApplicationInterface",
  data_object: "DataObject",
  server: "Node",
  network: "CommunicationNetwork",
  cloud_service: "TechnologyService",
  infrastructure_service: "TechnologyService",
  database: "SystemSoftware",
  provider: "BusinessActor",
};

/** ArchiMate element type -> platform type and layer. */
const IMPORT_TYPE: Record<string, { type: string; layer: Layer }> = {
  Capability: { type: "business_capability", layer: "business" },
  BusinessService: { type: "business_service", layer: "business" },
  BusinessFunction: { type: "business_function", layer: "business" },
  BusinessProcess: { type: "business_function", layer: "business" },
  BusinessActor: { type: "provider", layer: "technology" },
  ApplicationComponent: { type: "application", layer: "application" },
  ApplicationService: { type: "app_service", layer: "application" },
  ApplicationInterface: { type: "app_interface", layer: "application" },
  ApplicationFunction: { type: "app_service", layer: "application" },
  DataObject: { type: "data_object", layer: "application" },
  Node: { type: "server", layer: "technology" },
  Device: { type: "server", layer: "technology" },
  CommunicationNetwork: { type: "network", layer: "technology" },
  TechnologyService: { type: "infrastructure_service", layer: "technology" },
  SystemSoftware: { type: "database", layer: "technology" },
};

/** Platform relationship -> ArchiMate type; `swap` reverses the direction. */
const EXPORT_REL: Record<string, { type: string; swap: boolean }> = {
  realizes: { type: "Realization", swap: false },
  serves: { type: "Serving", swap: false },
  uses: { type: "Serving", swap: true },
  accesses: { type: "Access", swap: false },
  flows_to: { type: "Flow", swap: false },
  composes: { type: "Composition", swap: true },
  runs_on: { type: "Assignment", swap: true },
  deployed_on: { type: "Assignment", swap: true },
  depends_on: { type: "Association", swap: false },
};

const IMPORT_REL: Record<string, { type: string; swap: boolean }> = {
  Realization: { type: "realizes", swap: false },
  Serving: { type: "serves", swap: false },
  Access: { type: "accesses", swap: false },
  Flow: { type: "flows_to", swap: false },
  Triggering: { type: "flows_to", swap: false },
  Composition: { type: "composes", swap: true },
  Aggregation: { type: "composes", swap: true },
  Assignment: { type: "runs_on", swap: true },
  Association: { type: "depends_on", swap: false },
};

interface ArchimateElement {
  id: string;
  name: string;
  type: string;
  description?: string | null;
}

interface ArchimateRelationship {
  id: string;
  sourceId: string;
  targetId: string;
  type: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Exchange-format identifiers must be NCNames: they cannot start with a digit. */
function ident(id: string): string {
  return `id-${id}`;
}

/**
 * Writes the model. Elements of a type without ArchiMate counterpart, and
 * relationships touching them, are left out and counted.
 */
export function buildArchimateExchange(input: {
  modelName: string;
  elements: ArchimateElement[];
  relationships: ArchimateRelationship[];
}): { xml: string; skippedElements: number; skippedRelationships: number } {
  const written = new Set<string>();
  const elementXml: string[] = [];
  let skippedElements = 0;
  for (const el of input.elements) {
    const type = EXPORT_TYPE[el.type];
    if (!type) {
      skippedElements += 1;
      continue;
    }
    written.add(el.id);
    const doc = el.description
      ? `\n      <documentation xml:lang="en">${escapeXml(el.description)}</documentation>`
      : "";
    elementXml.push(
      `    <element identifier="${ident(el.id)}" xsi:type="${type}">\n      <name xml:lang="en">${escapeXml(el.name)}</name>${doc}\n    </element>`,
    );
  }

  const relXml: string[] = [];
  let skippedRelationships = 0;
  for (const rel of input.relationships) {
    const map = EXPORT_REL[rel.type];
    if (!map || !written.has(rel.sourceId) || !written.has(rel.targetId)) {
      skippedRelationships += 1;
      continue;
    }
    const [source, target] = map.swap
      ? [rel.targetId, rel.sourceId]
      : [rel.sourceId, rel.targetId];
    relXml.push(
      `    <relationship identifier="${ident(rel.id)}" source="${ident(source)}" target="${ident(target)}" xsi:type="${map.type}" />`,
    );
  }

  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="model">`,
    `  <name xml:lang="en">${escapeXml(input.modelName)}</name>`,
    elementXml.length
      ? `  <elements>\n${elementXml.join("\n")}\n  </elements>`
      : "",
    relXml.length
      ? `  <relationships>\n${relXml.join("\n")}\n  </relationships>`
      : "",
    `</model>`,
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
  return { xml: xml + "\n", skippedElements, skippedRelationships };
}

interface ParsedElement {
  identifier: string;
  name: string;
  type: string;
  layer: Layer;
  description: string | null;
}

interface ParsedRelationship {
  identifier: string;
  sourceIdentifier: string;
  targetIdentifier: string;
  type: string;
}

interface ParsedModel {
  elements: ParsedElement[];
  relationships: ParsedRelationship[];
  /** ArchiMate types found that have no counterpart, with their counts. */
  skippedElementTypes: Record<string, number>;
  skippedRelationships: number;
}

/**
 * The five predefined entities and character references only: entities a
 * DOCTYPE declares stay as written (the parser does not expand any).
 */
function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function text(node: unknown): string | null {
  if (node === undefined || node === null) return null;
  const first = Array.isArray(node) ? node[0] : node;
  if (typeof first === "string" || typeof first === "number") {
    return decodeXml(String(first));
  }
  if (first && typeof first === "object" && "#text" in first) {
    return decodeXml(String((first as Record<string, unknown>)["#text"]));
  }
  return null;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

/** Reads a model; throws an Error with a readable message on bad input. */
export function parseArchimateExchange(xml: string): ParsedModel {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    removeNSPrefix: true,
    // No entity expansion: a model file is data, not a document to resolve.
    processEntities: false,
    trimValues: true,
  });
  const valid = XMLValidator.validate(xml);
  if (valid !== true) {
    throw new Error(
      `not readable as XML: ${valid.err.msg} (line ${valid.err.line})`,
    );
  }
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `not readable as XML: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const model = doc.model as Record<string, unknown> | undefined;
  if (!model || typeof model !== "object") {
    throw new Error("no <model> root element: not an ArchiMate exchange file");
  }

  const elements: ParsedElement[] = [];
  const skippedElementTypes: Record<string, number> = {};
  const known = new Set<string>();
  const elementsNode = model.elements as Record<string, unknown> | undefined;
  for (const raw of asArray(
    elementsNode?.element as
      Record<string, unknown> | Record<string, unknown>[],
  )) {
    const identifier = raw["@identifier"];
    const archType = raw["@type"];
    if (typeof identifier !== "string" || typeof archType !== "string") {
      continue;
    }
    const map = IMPORT_TYPE[archType];
    if (!map) {
      skippedElementTypes[archType] = (skippedElementTypes[archType] ?? 0) + 1;
      continue;
    }
    const name = (text(raw.name) ?? "").slice(0, 500) || identifier;
    elements.push({
      identifier,
      name,
      type: map.type,
      layer: map.layer,
      description: text(raw.documentation),
    });
    known.add(identifier);
  }

  const relationships: ParsedRelationship[] = [];
  let skippedRelationships = 0;
  const relNode = model.relationships as Record<string, unknown> | undefined;
  for (const raw of asArray(
    relNode?.relationship as
      Record<string, unknown> | Record<string, unknown>[],
  )) {
    const map =
      typeof raw["@type"] === "string" ? IMPORT_REL[raw["@type"]] : undefined;
    const source = raw["@source"];
    const target = raw["@target"];
    if (
      !map ||
      typeof source !== "string" ||
      typeof target !== "string" ||
      !known.has(source) ||
      !known.has(target)
    ) {
      skippedRelationships += 1;
      continue;
    }
    const [from, to] = map.swap ? [target, source] : [source, target];
    relationships.push({
      identifier: String(raw["@identifier"] ?? `${from}-${to}`),
      sourceIdentifier: from,
      targetIdentifier: to,
      type: map.type,
    });
  }

  return { elements, relationships, skippedElementTypes, skippedRelationships };
}
