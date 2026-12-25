/**
 * The curated element set — what ARCTOS needs in domain terms, not what BPMN
 * offers.
 *
 * The basis is the inventory (`inventar_bpmn_elementtypen.csv`). In the real
 * dataset, **eight** node types occur there:
 *
 *   `bpmn:Task` (31×), `bpmn:StartEvent` (22×), `bpmn:EndEvent` (20×),
 *   `bpmn:UserTask` (10×), `bpmn:ServiceTask` (3×),
 *   `bpmn:ExclusiveGateway` (2×), `bpmn:CallActivity` (1×),
 *   `bpmn:SubProcess` (1×)
 *
 * — plus `bpmn:SequenceFlow` as the only edge kind. The full BPMN palette
 * (active today because `bpmn-js` gets no override, inventory editor
 * function 1) offers a good 60 entries, 52 of which are never used. That is
 * not a cosmetic problem: a palette in which the right choice has to be
 * searched for produces exactly the modelling errors that the GRC evaluation
 * can no longer catch later.
 *
 * Only the types that the **target picture** from Plan §3 needs and that are
 * missing today have therefore been added — each with its justification in
 * the table below. Everything else stays out and can be retrofitted via
 * {@link paletteCatalog}; the engine draws 35 types, the palette offers 17.
 *
 * | Addition | why | Plan |
 * |---|---|---|
 * | `bpmn:DataObjectReference`, `bpmn:DataStoreReference` | data categories and the record of processing activities hang off the data object; today the type is missing entirely | §3.9 |
 * | `bpmn:TextAnnotation` | carrier for element comments and review notes | §3.7 |
 * | `bpmn:Participant` | pools are the prerequisite for lanes, RACI and SoD | §3.11 |
 * | `bpmn:BusinessRuleTask` | attachment point of the DMN decision | §3.5 B5 |
 * | `bpmn:IntermediateCatchEvent`, `bpmn:BoundaryEvent` | disruption and deadline events of the outage simulation | §3.10 |
 * | `bpmn:ParallelGateway` | without a parallel gateway no concurrency can be modelled; the conformance evaluation needs it | §3.8 |
 * | `bpmn:Group` | domain bracket for sections, basis of the group views | §3.12 |
 */

import { getTypeLabel } from "../draw/semantic";
import {
  DEFAULT_BPMN_TEXT,
  type BpmnText,
  type BpmnTextKey,
} from "../i18n/text";
import type {
  BpmnShape,
  ModdleElement,
  PaletteGroup,
  PaletteItem,
  ReplaceOption,
} from "./types";

/**
 * Palette groups, in display order. The ids are data (`data-group` in the
 * DOM, `group` of a host's own palette item); only the label is text.
 */
const PALETTE_GROUP_TEXT: ReadonlyArray<{
  readonly id: string;
  readonly label: BpmnTextKey;
}> = [
  // [ARCTOS-FULL-2026-08-31 · OP-031] The tools group comes first: `F6`
  // leads into the palette, and the first button there should be the tool,
  // not the first element type.
  { id: "tools", label: "editor.catalog.group.tools" },
  { id: "events", label: "editor.catalog.group.events" },
  { id: "tasks", label: "editor.catalog.group.tasks" },
  { id: "gateways", label: "editor.catalog.group.gateways" },
  { id: "structure", label: "editor.catalog.group.structure" },
  { id: "data", label: "editor.catalog.group.data" },
  { id: "artifacts", label: "editor.catalog.group.artifacts" },
];

/** Palette groups in the language of `text`. */
export function paletteGroups(
  text: BpmnText = DEFAULT_BPMN_TEXT,
): PaletteGroup[] {
  return PALETTE_GROUP_TEXT.map((group) => ({
    id: group.id,
    label: text.t(group.label),
  }));
}

/** Palette groups in English, for code without a host. */
export const PALETTE_GROUPS: readonly PaletteGroup[] = paletteGroups();

/**
 * The set. Order = keyboard order in the palette.
 *
 * `bpmn:BoundaryEvent` is deliberately **not** here: a boundary event only
 * comes into being on its host and is therefore an action of the context
 * menu, not of the palette. A palette entry for it would have to reach into
 * nothing without a host.
 */
const DEFAULT_ITEM_TEXT: ReadonlyArray<
  Omit<PaletteItem, "title" | "description"> & {
    readonly title: BpmnTextKey;
    readonly description: BpmnTextKey;
  }
> = [
  {
    id: "create.start-event",
    type: "bpmn:StartEvent",
    title: "editor.catalog.item.startEvent.title",
    group: "events",
    className: "bpmn-icon-start-event-none",
    description: "editor.catalog.item.startEvent.description",
  },
  {
    id: "create.intermediate-event",
    type: "bpmn:IntermediateCatchEvent",
    title: "editor.catalog.item.intermediateEvent.title",
    group: "events",
    className: "bpmn-icon-intermediate-event-none",
    description: "editor.catalog.item.intermediateEvent.description",
  },
  {
    id: "create.timer-event",
    type: "bpmn:IntermediateCatchEvent",
    title: "editor.catalog.item.timerEvent.title",
    group: "events",
    eventDefinitionType: "bpmn:TimerEventDefinition",
    className: "bpmn-icon-intermediate-event-catch-timer",
    description: "editor.catalog.item.timerEvent.description",
  },
  {
    id: "create.end-event",
    type: "bpmn:EndEvent",
    title: "editor.catalog.item.endEvent.title",
    group: "events",
    className: "bpmn-icon-end-event-none",
    description: "editor.catalog.item.endEvent.description",
  },
  {
    id: "create.task",
    type: "bpmn:Task",
    title: "editor.catalog.item.task.title",
    group: "tasks",
    className: "bpmn-icon-task",
    description: "editor.catalog.item.task.description",
  },
  {
    id: "create.user-task",
    type: "bpmn:UserTask",
    title: "editor.catalog.item.userTask.title",
    group: "tasks",
    className: "bpmn-icon-user-task",
    description: "editor.catalog.item.userTask.description",
  },
  {
    id: "create.service-task",
    type: "bpmn:ServiceTask",
    title: "editor.catalog.item.serviceTask.title",
    group: "tasks",
    className: "bpmn-icon-service-task",
    description: "editor.catalog.item.serviceTask.description",
  },
  {
    id: "create.business-rule-task",
    type: "bpmn:BusinessRuleTask",
    title: "editor.catalog.item.businessRuleTask.title",
    group: "tasks",
    className: "bpmn-icon-business-rule-task",
    description: "editor.catalog.item.businessRuleTask.description",
  },
  {
    id: "create.exclusive-gateway",
    type: "bpmn:ExclusiveGateway",
    title: "editor.catalog.item.exclusiveGateway.title",
    group: "gateways",
    className: "bpmn-icon-gateway-xor",
    description: "editor.catalog.item.exclusiveGateway.description",
  },
  {
    id: "create.parallel-gateway",
    type: "bpmn:ParallelGateway",
    title: "editor.catalog.item.parallelGateway.title",
    group: "gateways",
    className: "bpmn-icon-gateway-parallel",
    description: "editor.catalog.item.parallelGateway.description",
  },
  {
    id: "create.sub-process",
    type: "bpmn:SubProcess",
    title: "editor.catalog.item.subProcess.title",
    group: "structure",
    attrs: { isExpanded: true },
    className: "bpmn-icon-subprocess-expanded",
    description: "editor.catalog.item.subProcess.description",
  },
  {
    id: "create.call-activity",
    type: "bpmn:CallActivity",
    title: "editor.catalog.item.callActivity.title",
    group: "structure",
    className: "bpmn-icon-call-activity",
    description: "editor.catalog.item.callActivity.description",
  },
  {
    id: "create.participant",
    type: "bpmn:Participant",
    title: "editor.catalog.item.participant.title",
    group: "structure",
    className: "bpmn-icon-participant",
    description: "editor.catalog.item.participant.description",
  },
  {
    id: "create.data-object",
    type: "bpmn:DataObjectReference",
    title: "editor.catalog.item.dataObject.title",
    group: "data",
    className: "bpmn-icon-data-object",
    description: "editor.catalog.item.dataObject.description",
  },
  {
    id: "create.data-store",
    type: "bpmn:DataStoreReference",
    title: "editor.catalog.item.dataStore.title",
    group: "data",
    className: "bpmn-icon-data-store",
    description: "editor.catalog.item.dataStore.description",
  },
  {
    id: "create.text-annotation",
    type: "bpmn:TextAnnotation",
    title: "editor.catalog.item.textAnnotation.title",
    group: "artifacts",
    className: "bpmn-icon-text-annotation",
    description: "editor.catalog.item.textAnnotation.description",
  },
  {
    id: "create.group",
    type: "bpmn:Group",
    title: "editor.catalog.item.group.title",
    group: "artifacts",
    className: "bpmn-icon-group",
    description: "editor.catalog.item.group.description",
  },
];

/** The default set in the language of `text`. */
export function defaultPaletteItems(
  text: BpmnText = DEFAULT_BPMN_TEXT,
): PaletteItem[] {
  return DEFAULT_ITEM_TEXT.map((item) => ({
    ...item,
    title: text.t(item.title),
    description: text.t(item.description),
  }));
}

/** The default set in English, for code without a host. */
export const DEFAULT_PALETTE_ITEMS: readonly PaletteItem[] =
  defaultPaletteItems();

export interface PaletteCatalogOptions {
  /** Replaces the set entirely. */
  readonly items?: readonly PaletteItem[] | undefined;
  /** Additional entries, appended to their group. */
  readonly additions?: readonly PaletteItem[] | undefined;
  /** IDs that are not offered. */
  readonly exclude?: readonly string[] | undefined;
}

/**
 * Builds the set for an instance. Extensibility is part of the brief — an
 * industry configuration adds its types here without changing the provider.
 */
export function paletteCatalog(
  options: PaletteCatalogOptions = {},
  text: BpmnText = DEFAULT_BPMN_TEXT,
): PaletteItem[] {
  const base = options.items ?? defaultPaletteItems(text);
  const excluded = new Set(options.exclude ?? []);
  const all = [...base, ...(options.additions ?? [])].filter(
    (item) => !excluded.has(item.id),
  );

  const order = new Map(
    PALETTE_GROUPS.map((group, index) => [group.id, index]),
  );
  return all
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ga = order.get(a.item.group) ?? Number.MAX_SAFE_INTEGER;
      const gb = order.get(b.item.group) ?? Number.MAX_SAFE_INTEGER;
      return ga - gb || a.index - b.index;
    })
    .map((entry) => entry.item);
}

/** Groups that actually occur in the given set. */
export function groupsOf(
  items: readonly PaletteItem[],
  text: BpmnText = DEFAULT_BPMN_TEXT,
): PaletteGroup[] {
  const present = new Set(items.map((item) => item.group));
  const known = paletteGroups(text).filter((group) => present.has(group.id));
  const unknown = [...present]
    .filter((id) => !PALETTE_GROUPS.some((group) => group.id === id))
    .map((id) => ({ id, label: id }));
  return [...known, ...unknown];
}

// ---------------------------------------------------------------------------
// Type change
// ---------------------------------------------------------------------------

/**
 * Replacement targets per shape family.
 *
 * Only what has **the same role in the flow** is offered: a task becomes
 * another kind of task, a gateway another kind of branching. A change from
 * task to event is allowed (the rules do not forbid it), but it almost always
 * tears the edges apart — and a menu that mostly shows entries which then
 * delete edges is not a helpful menu.
 */
const DEFINITION_LABELS: Readonly<Record<string, BpmnTextKey>> = {
  "bpmn:MessageEventDefinition": "editor.catalog.definition.message",
  "bpmn:TimerEventDefinition": "editor.catalog.definition.timer",
  "bpmn:ErrorEventDefinition": "editor.catalog.definition.error",
  "bpmn:EscalationEventDefinition": "editor.catalog.definition.escalation",
  "bpmn:ConditionalEventDefinition": "editor.catalog.definition.conditional",
  "bpmn:SignalEventDefinition": "editor.catalog.definition.signal",
  "bpmn:TerminateEventDefinition": "editor.catalog.definition.terminate",
};

type ReplaceFamilies = Readonly<Record<string, readonly ReplaceOption[]>>;

/** The families per text object; built once per language. */
const FAMILIES_BY_TEXT = new WeakMap<BpmnText, ReplaceFamilies>();

function replaceFamilies(text: BpmnText): ReplaceFamilies {
  const cached = FAMILIES_BY_TEXT.get(text);
  if (cached) return cached;
  const families = buildReplaceFamilies(text);
  FAMILIES_BY_TEXT.set(text, families);
  return families;
}

function buildReplaceFamilies(text: BpmnText): ReplaceFamilies {
  const optionsFor = (types: readonly string[]): ReplaceOption[] =>
    familyOptions(types, text);
  const withDefinitions = (
    type: string,
    definitions: ReadonlyArray<string | undefined>,
  ): ReplaceOption[] => definitionOptions(type, definitions, text);
  return {
    task: optionsFor([
      "bpmn:Task",
      "bpmn:UserTask",
      "bpmn:ServiceTask",
      "bpmn:BusinessRuleTask",
      "bpmn:ManualTask",
      "bpmn:SendTask",
      "bpmn:ReceiveTask",
      "bpmn:ScriptTask",
      "bpmn:CallActivity",
      "bpmn:SubProcess",
    ]),
    gateway: optionsFor([
      "bpmn:ExclusiveGateway",
      "bpmn:ParallelGateway",
      "bpmn:InclusiveGateway",
      "bpmn:EventBasedGateway",
    ]),
    startEvent: withDefinitions("bpmn:StartEvent", [
      undefined,
      "bpmn:MessageEventDefinition",
      "bpmn:TimerEventDefinition",
      "bpmn:ConditionalEventDefinition",
      "bpmn:SignalEventDefinition",
    ]),
    endEvent: withDefinitions("bpmn:EndEvent", [
      undefined,
      "bpmn:MessageEventDefinition",
      "bpmn:ErrorEventDefinition",
      "bpmn:EscalationEventDefinition",
      "bpmn:TerminateEventDefinition",
      "bpmn:SignalEventDefinition",
    ]),
    intermediateEvent: [
      ...withDefinitions("bpmn:IntermediateCatchEvent", [
        undefined,
        "bpmn:MessageEventDefinition",
        "bpmn:TimerEventDefinition",
        "bpmn:ConditionalEventDefinition",
        "bpmn:SignalEventDefinition",
      ]),
      ...withDefinitions("bpmn:IntermediateThrowEvent", [
        undefined,
        "bpmn:MessageEventDefinition",
        "bpmn:EscalationEventDefinition",
        "bpmn:SignalEventDefinition",
      ]),
    ],
    boundaryEvent: withDefinitions("bpmn:BoundaryEvent", [
      "bpmn:TimerEventDefinition",
      "bpmn:ErrorEventDefinition",
      "bpmn:EscalationEventDefinition",
      "bpmn:MessageEventDefinition",
      "bpmn:SignalEventDefinition",
      "bpmn:ConditionalEventDefinition",
    ]),
    data: optionsFor(["bpmn:DataObjectReference", "bpmn:DataStoreReference"]),
  };
}

function familyOptions(
  types: readonly string[],
  text: BpmnText,
): ReplaceOption[] {
  return types.map((type) => ({
    id: `replace.${type.replace("bpmn:", "").toLowerCase()}`,
    type,
    label: capitalize(getTypeLabel(type, text)),
  }));
}

function definitionOptions(
  type: string,
  definitions: ReadonlyArray<string | undefined>,
  text: BpmnText,
): ReplaceOption[] {
  return definitions.map((definition) => {
    const suffix = definition
      ? definition.replace("bpmn:", "").replace("EventDefinition", "")
      : "none";
    const typeLabel = capitalize(getTypeLabel(type, text));
    const definitionKey = definition
      ? DEFINITION_LABELS[definition]
      : undefined;
    const label = definition
      ? text.t("editor.catalog.withDefinition", {
          type: typeLabel,
          definition: definitionKey ? text.t(definitionKey) : suffix,
        })
      : text.t("editor.catalog.noTrigger", { type: typeLabel });
    return {
      id: `replace.${type.replace("bpmn:", "").toLowerCase()}.${suffix.toLowerCase()}`,
      type,
      label,
      eventDefinitionType: definition,
    };
  });
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value[0]!.toUpperCase() + value.slice(1);
}

/** Which shape family does an element belong to? */
export function replaceFamilyOf(type: string): string | undefined {
  if (type === "bpmn:BoundaryEvent") return "boundaryEvent";
  if (type === "bpmn:StartEvent") return "startEvent";
  if (type === "bpmn:EndEvent") return "endEvent";
  if (
    type === "bpmn:IntermediateCatchEvent" ||
    type === "bpmn:IntermediateThrowEvent"
  ) {
    return "intermediateEvent";
  }
  if (type.endsWith("Gateway")) return "gateway";
  if (
    type === "bpmn:DataObjectReference" ||
    type === "bpmn:DataStoreReference"
  ) {
    return "data";
  }
  if (
    type.endsWith("Task") ||
    type === "bpmn:CallActivity" ||
    type === "bpmn:SubProcess" ||
    type === "bpmn:Transaction"
  ) {
    return "task";
  }
  return undefined;
}

/**
 * Replacement targets for an element — **without** its own current state.
 *
 * The rules question ("may this element become that type at all?") is asked
 * by the caller via `rules.allowed("shape.replace", …)`; this only states what
 * makes sense to offer in domain terms.
 */
export function replaceOptionsFor(
  element: BpmnShape,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): ReplaceOption[] {
  const bo = element.businessObject as ModdleElement | undefined;
  const type = (bo?.$type ?? element.type ?? "") as string;
  const family = replaceFamilyOf(type);
  if (!family) return [];
  const options = replaceFamilies(text)[family] ?? [];
  const currentDefinition = eventDefinitionTypeOf(bo);
  return options.filter(
    (option) =>
      !(
        option.type === type &&
        (option.eventDefinitionType ?? undefined) === currentDefinition
      ),
  );
}

/** The element's `bpmn:TimerEventDefinition`, if it has one. */
export function eventDefinitionTypeOf(
  bo: ModdleElement | undefined,
): string | undefined {
  const definitions = bo?.["eventDefinitions"];
  if (!Array.isArray(definitions) || definitions.length === 0) return undefined;
  const first = definitions[0] as { $type?: unknown } | undefined;
  return typeof first?.$type === "string" ? first.$type : undefined;
}
