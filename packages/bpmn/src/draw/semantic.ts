import type {
  BpmnConnection,
  BpmnElement,
  BpmnShape,
  ModdleElement,
} from "./types";
import { isConnection } from "./types";
import {
  DEFAULT_BPMN_TEXT,
  type BpmnText,
  type BpmnTextKey,
} from "../i18n/text";

/**
 * Type queries on the moddle tree.
 *
 * Deliberately *no* use of `moddle`'s `$instanceOf`: the drawing layer should
 * also work with plain object literals (tests, server-side rendering from the
 * DB). The few inheritance relationships the renderer needs are therefore
 * listed explicitly in tables.
 */

const EVENT_TYPES = new Set([
  "bpmn:StartEvent",
  "bpmn:EndEvent",
  "bpmn:IntermediateCatchEvent",
  "bpmn:IntermediateThrowEvent",
  "bpmn:BoundaryEvent",
  // [ARCTOS-FULL-2026-08-31 · OP-046] `bpmn:ImplicitThrowEvent` was missing
  // and was therefore drawn as a dashed "not supported" rectangle. It is an
  // event of the execution semantics (BPMN 2.0 §10.5.6) and is shown like a
  // throwing intermediate event — double border, filled symbol. It does not
  // occur in the existing corpus; that is a reason to keep it small, but not
  // one to show a rectangle with a type name for it.
  "bpmn:ImplicitThrowEvent",
]);

const TASK_TYPES = new Set([
  "bpmn:Task",
  "bpmn:UserTask",
  "bpmn:ServiceTask",
  "bpmn:SendTask",
  "bpmn:ReceiveTask",
  "bpmn:ManualTask",
  "bpmn:BusinessRuleTask",
  "bpmn:ScriptTask",
]);

const SUBPROCESS_TYPES = new Set([
  "bpmn:SubProcess",
  "bpmn:AdHocSubProcess",
  "bpmn:Transaction",
]);

const GATEWAY_TYPES = new Set([
  "bpmn:ExclusiveGateway",
  "bpmn:ParallelGateway",
  "bpmn:InclusiveGateway",
  "bpmn:EventBasedGateway",
  "bpmn:ComplexGateway",
]);

const DATA_TYPES = new Set([
  "bpmn:DataObjectReference",
  "bpmn:DataStoreReference",
  "bpmn:DataInput",
  "bpmn:DataOutput",
]);

const CONNECTION_TYPES = new Set([
  "bpmn:SequenceFlow",
  "bpmn:MessageFlow",
  "bpmn:Association",
  "bpmn:DataInputAssociation",
  "bpmn:DataOutputAssociation",
]);

/** All element types this renderer draws. */
export const SUPPORTED_SHAPE_TYPES: readonly string[] = [
  ...EVENT_TYPES,
  ...TASK_TYPES,
  ...SUBPROCESS_TYPES,
  "bpmn:CallActivity",
  ...GATEWAY_TYPES,
  ...DATA_TYPES,
  "bpmn:Participant",
  "bpmn:Lane",
  "bpmn:TextAnnotation",
  "bpmn:Group",
];

export const SUPPORTED_CONNECTION_TYPES: readonly string[] = [
  ...CONNECTION_TYPES,
];

export function isEvent(type: string): boolean {
  return EVENT_TYPES.has(type);
}

export function isTask(type: string): boolean {
  return TASK_TYPES.has(type);
}

export function isSubProcess(type: string): boolean {
  return SUBPROCESS_TYPES.has(type);
}

export function isGateway(type: string): boolean {
  return GATEWAY_TYPES.has(type);
}

export function isActivity(type: string): boolean {
  return isTask(type) || isSubProcess(type) || type === "bpmn:CallActivity";
}

export function isDataElement(type: string): boolean {
  return DATA_TYPES.has(type);
}

export function isSupportedShapeType(type: string): boolean {
  return SUPPORTED_SHAPE_TYPES.includes(type);
}

export function isSupportedConnectionType(type: string): boolean {
  return CONNECTION_TYPES.has(type);
}

/** Events that *throw* their symbol (drawn filled). */
export function isThrowing(type: string): boolean {
  return (
    type === "bpmn:EndEvent" ||
    type === "bpmn:IntermediateThrowEvent" ||
    // [ARCTOS-FULL-2026-08-31 · OP-046] An implicit throw event throws.
    type === "bpmn:ImplicitThrowEvent"
  );
}

/** The border is double for intermediate and boundary events. */
export function hasDoubleBorder(type: string): boolean {
  return (
    type === "bpmn:IntermediateCatchEvent" ||
    type === "bpmn:IntermediateThrowEvent" ||
    // [ARCTOS-FULL-2026-08-31 · OP-046]
    type === "bpmn:ImplicitThrowEvent" ||
    type === "bpmn:BoundaryEvent"
  );
}

/** The border is thick for the end event. */
export function hasThickBorder(type: string): boolean {
  return type === "bpmn:EndEvent";
}

function asElement(value: unknown): ModdleElement | undefined {
  if (
    value !== null &&
    typeof value === "object" &&
    "$type" in (value as object)
  ) {
    return value as ModdleElement;
  }
  return undefined;
}

function asElements(value: unknown): ModdleElement[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: ModdleElement[] = [];
  for (const entry of value) {
    const element = asElement(entry);
    if (element) {
      out.push(element);
    }
  }
  return out;
}

export type EventDefinitionType =
  | "message"
  | "timer"
  | "error"
  | "escalation"
  | "cancel"
  | "compensate"
  | "conditional"
  | "link"
  | "signal"
  | "terminate"
  | "multiple"
  | "parallelMultiple"
  | "none";

const EVENT_DEFINITION_MAP: Readonly<Record<string, EventDefinitionType>> = {
  "bpmn:MessageEventDefinition": "message",
  "bpmn:TimerEventDefinition": "timer",
  "bpmn:ErrorEventDefinition": "error",
  "bpmn:EscalationEventDefinition": "escalation",
  "bpmn:CancelEventDefinition": "cancel",
  "bpmn:CompensateEventDefinition": "compensate",
  "bpmn:ConditionalEventDefinition": "conditional",
  "bpmn:LinkEventDefinition": "link",
  "bpmn:SignalEventDefinition": "signal",
  "bpmn:TerminateEventDefinition": "terminate",
};

/**
 * Event kind from the `eventDefinitions`.
 *
 * Several definitions yield `multiple` or `parallelMultiple`, depending on
 * `parallelMultiple` on the event (BPMN 2.0, table 10.87).
 */
export function getEventDefinitionType(
  businessObject: ModdleElement,
): EventDefinitionType {
  const definitions = asElements(businessObject["eventDefinitions"]);
  if (definitions.length === 0) {
    return "none";
  }
  if (definitions.length > 1) {
    return businessObject["parallelMultiple"] === true
      ? "parallelMultiple"
      : "multiple";
  }
  const first = definitions[0];
  if (!first) {
    return "none";
  }
  return EVENT_DEFINITION_MAP[first.$type] ?? "none";
}

/** Non-interrupting boundary/event-sub-process start events: dashed border. */
export function isInterrupting(businessObject: ModdleElement): boolean {
  if (businessObject.$type === "bpmn:BoundaryEvent") {
    return businessObject["cancelActivity"] !== false;
  }
  if (businessObject.$type === "bpmn:StartEvent") {
    // `isInterrupting` is only set on event sub-process starts.
    return businessObject["isInterrupting"] !== false;
  }
  return true;
}

export interface ActivityMarkers {
  /** Collapsed sub-process/CallActivity: box with a plus. */
  readonly collapsed: boolean;
  readonly loop: boolean;
  readonly parallelMultiInstance: boolean;
  readonly sequentialMultiInstance: boolean;
  readonly compensation: boolean;
  readonly adHoc: boolean;
}

/** Markers on the bottom edge of an activity (BPMN 2.0, table 10.3). */
export function getActivityMarkers(shape: BpmnShape): ActivityMarkers {
  const bo = shape.businessObject;
  const loopCharacteristics = asElement(bo["loopCharacteristics"]);
  const loopType = loopCharacteristics?.$type;
  const isMultiInstance = loopType === "bpmn:MultiInstanceLoopCharacteristics";
  const isSequential =
    isMultiInstance && loopCharacteristics?.["isSequential"] === true;

  return {
    collapsed: isCollapsed(shape),
    loop: loopType === "bpmn:StandardLoopCharacteristics",
    parallelMultiInstance: isMultiInstance && !isSequential,
    sequentialMultiInstance: isSequential,
    compensation: bo["isForCompensation"] === true,
    adHoc: bo.$type === "bpmn:AdHocSubProcess",
  };
}

/**
 * A sub-process counts as collapsed unless the DI sets `isExpanded` to `true`.
 * CallActivities are by definition always shown collapsed.
 */
export function isCollapsed(shape: BpmnShape): boolean {
  const type = shape.type;
  if (type === "bpmn:CallActivity") {
    return true;
  }
  if (!isSubProcess(type)) {
    return false;
  }
  const di = shape.di;
  if (di && "isExpanded" in di) {
    return di["isExpanded"] !== true;
  }
  return true;
}

/** Horizontal pool? BPMN DI attribute `isHorizontal`, default: horizontal. */
export function isHorizontal(shape: BpmnShape): boolean {
  const di = shape.di;
  if (di && "isHorizontal" in di) {
    return di["isHorizontal"] !== false;
  }
  return true;
}

/** A pool without a process reference is drawn as a "black box" without lanes. */
export function isBlackBoxPool(shape: BpmnShape): boolean {
  return (
    shape.type === "bpmn:Participant" && !shape.businessObject["processRef"]
  );
}

/** Conditional flow: `conditionExpression` and no gateway as the source. */
export function isConditionalFlow(connection: BpmnConnection): boolean {
  if (connection.type !== "bpmn:SequenceFlow") {
    return false;
  }
  if (!connection.businessObject["conditionExpression"]) {
    return false;
  }
  const sourceType = connection.source?.type;
  return sourceType === undefined || !isGateway(sourceType);
}

/** Default flow: the source element points at this edge via `default`. */
export function isDefaultFlow(connection: BpmnConnection): boolean {
  if (connection.type !== "bpmn:SequenceFlow") {
    return false;
  }
  const source = connection.source;
  if (!source) {
    return false;
  }
  const defaultRef = source.businessObject["default"];
  const referenced = asElement(defaultRef);
  if (referenced) {
    return referenced.id === connection.id;
  }
  return typeof defaultRef === "string" && defaultRef === connection.id;
}

export function isDirectedAssociation(connection: BpmnConnection): boolean {
  const direction = connection.businessObject["associationDirection"];
  return direction === "One" || direction === "Both";
}

/** The name that is drawn as the label. */
export function getLabelText(element: BpmnElement): string {
  const bo = element.businessObject;
  if (bo.$type === "bpmn:TextAnnotation") {
    const text = bo["text"];
    return typeof text === "string" ? text : "";
  }
  return typeof bo.name === "string" ? bo.name : "";
}

/**
 * Accessible role name for ARIA (§4.2): activities and gateways are
 * operable (`button`), artefacts and edges are purely presentational (`img`).
 */
export function getAriaRole(element: BpmnElement): "button" | "img" {
  if (isConnection(element)) {
    return "img";
  }
  const type = element.type;
  if (type === "bpmn:TextAnnotation" || type === "bpmn:Group") {
    return "img";
  }
  return "button";
}

/**
 * Human-readable type name for screen-reader texts and text alternatives.
 *
 * [OP-546] Translated through `text`; a type without a catalogue entry falls
 * back to its local name (`bpmn:Foo` becomes `Foo`).
 */
export function getTypeLabel(
  type: string,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const key = TYPE_LABEL_KEYS[type];
  return key ? text.t(key) : type.replace(/^bpmn:/, "");
}

const TYPE_LABEL_KEYS: Readonly<Record<string, BpmnTextKey>> = {
  "bpmn:StartEvent": "draw.type.startEvent",
  "bpmn:EndEvent": "draw.type.endEvent",
  "bpmn:IntermediateCatchEvent": "draw.type.intermediateCatchEvent",
  "bpmn:IntermediateThrowEvent": "draw.type.intermediateThrowEvent",
  "bpmn:BoundaryEvent": "draw.type.boundaryEvent",
  "bpmn:Task": "draw.type.task",
  "bpmn:UserTask": "draw.type.userTask",
  "bpmn:ServiceTask": "draw.type.serviceTask",
  "bpmn:SendTask": "draw.type.sendTask",
  "bpmn:ReceiveTask": "draw.type.receiveTask",
  "bpmn:ManualTask": "draw.type.manualTask",
  "bpmn:BusinessRuleTask": "draw.type.businessRuleTask",
  "bpmn:ScriptTask": "draw.type.scriptTask",
  "bpmn:CallActivity": "draw.type.callActivity",
  "bpmn:SubProcess": "draw.type.subProcess",
  "bpmn:AdHocSubProcess": "draw.type.adHocSubProcess",
  "bpmn:Transaction": "draw.type.transaction",
  "bpmn:ExclusiveGateway": "draw.type.exclusiveGateway",
  "bpmn:ParallelGateway": "draw.type.parallelGateway",
  "bpmn:InclusiveGateway": "draw.type.inclusiveGateway",
  "bpmn:EventBasedGateway": "draw.type.eventBasedGateway",
  "bpmn:ComplexGateway": "draw.type.complexGateway",
  "bpmn:DataObjectReference": "draw.type.dataObjectReference",
  "bpmn:DataStoreReference": "draw.type.dataStoreReference",
  "bpmn:DataInput": "draw.type.dataInput",
  "bpmn:DataOutput": "draw.type.dataOutput",
  "bpmn:Participant": "draw.type.participant",
  "bpmn:Lane": "draw.type.lane",
  "bpmn:TextAnnotation": "draw.type.textAnnotation",
  "bpmn:Group": "draw.type.group",
  "bpmn:SequenceFlow": "draw.type.sequenceFlow",
  "bpmn:ImplicitThrowEvent": "draw.type.implicitThrowEvent",
  "bpmn:MessageFlow": "draw.type.messageFlow",
  "bpmn:Association": "draw.type.association",
  "bpmn:DataInputAssociation": "draw.type.dataInputAssociation",
  "bpmn:DataOutputAssociation": "draw.type.dataOutputAssociation",
};

const EVENT_DEFINITION_LABEL_KEYS: Readonly<
  Record<Exclude<EventDefinitionType, "none">, BpmnTextKey>
> = {
  message: "draw.eventDefinition.message",
  timer: "draw.eventDefinition.timer",
  error: "draw.eventDefinition.error",
  escalation: "draw.eventDefinition.escalation",
  cancel: "draw.eventDefinition.cancel",
  compensate: "draw.eventDefinition.compensate",
  conditional: "draw.eventDefinition.conditional",
  link: "draw.eventDefinition.link",
  signal: "draw.eventDefinition.signal",
  terminate: "draw.eventDefinition.terminate",
  multiple: "draw.eventDefinition.multiple",
  parallelMultiple: "draw.eventDefinition.parallelMultiple",
};

/** Name of an event trigger; empty for `none`. */
export function getEventDefinitionLabel(
  type: EventDefinitionType,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return type === "none" ? "" : text.t(EVENT_DEFINITION_LABEL_KEYS[type]);
}
