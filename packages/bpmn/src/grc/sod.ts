/**
 * F3 — Segregation of Duties between lanes (Plan §3.11).
 *
 * The strongest single finding a GRC process diagram can deliver: two
 * activities of the same process path whose responsible roles form an
 * incompatible pair. Today this question is answered in Excel in every
 * SOX/ICS audit.
 *
 * The check needs three things, two of which still have to be created: the
 * role assignment per step (`process_step_raci`, new), the lane assignment
 * (`process_lane`, new) and the rule set (`sod_rule`, new). The computation
 * kernel here therefore works against the contract, not against the schema.
 */

import type { BpmnShape } from "../draw/types";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import type {
  GrcElementData,
  GrcFindingSeverity,
  GrcOverlayData,
  GrcRoleRef,
  GrcSodRule,
} from "./contract";
import { laneOf, onCommonPath, type GrcGraph } from "./graph";

export interface SodConflict {
  readonly id: string;
  readonly ruleId: string;
  readonly severity: GrcFindingSeverity;
  readonly rationale: string | undefined;
  readonly frameworkRef: string | undefined;
  readonly a: SodEndpoint;
  readonly b: SodEndpoint;
  /** Finished sentence for arc label, ARIA and list. */
  readonly describe: string;
}

export interface SodEndpoint {
  readonly elementId: string;
  readonly elementName: string;
  readonly role: GrcRoleRef;
  readonly laneName: string | undefined;
}

/** Self-control: the performing role is responsible for the only control (§3.4/A4). */
export interface SelfControlFinding {
  readonly elementId: string;
  readonly elementName: string;
  readonly role: GrcRoleRef;
  readonly controlId: string;
  readonly controlTitle: string;
  readonly describe: string;
}

export interface SodResult {
  readonly conflicts: readonly SodConflict[];
  readonly selfControls: readonly SelfControlFinding[];
  /** Elements involved in at least one conflict. */
  readonly involved: ReadonlyMap<string, readonly SodConflict[]>;
}

/**
 * The owning role of a step.
 *
 * Order: *accountable* before *responsible* before lane role. Rationale:
 * whoever is accountable carries the segregation of duties; the lane is only
 * the fallback when nothing is maintained at the step (and today almost no
 * step has anything maintained).
 */
export function bearingRole(
  graph: GrcGraph,
  data: GrcOverlayData,
  shape: BpmnShape,
): GrcRoleRef | undefined {
  const element: GrcElementData | undefined = data.elements[shape.id];
  const raci = element?.raci;
  if (raci?.accountable) {
    return raci.accountable;
  }
  if (raci?.responsible) {
    return raci.responsible;
  }
  const lane = laneOf(graph, shape.id);
  return lane ? data.lanes?.[lane.id]?.role : undefined;
}

const ACTIVITY_PREFIXES = [
  "bpmn:Task",
  "bpmn:UserTask",
  "bpmn:ServiceTask",
  "bpmn:SendTask",
  "bpmn:ReceiveTask",
  "bpmn:ManualTask",
  "bpmn:ScriptTask",
  "bpmn:BusinessRuleTask",
  "bpmn:SubProcess",
  "bpmn:Transaction",
  "bpmn:AdHocSubProcess",
  "bpmn:CallActivity",
];

function isActivityShape(shape: BpmnShape): boolean {
  return ACTIVITY_PREFIXES.includes(shape.type);
}

/**
 * Finds all violations.
 *
 * Every unordered pair of activities is checked whose owning roles form a
 * rule pair **and** that lie in the same process path (reachability in the
 * graph). Without the path check, two activities in separate branches of an
 * exclusive gateway would be a false finding — they never occur together.
 *
 * **Deviation from the plan, deliberate:** §3.11 formulates the check over
 * two *different* roles that form a rule pair. That alone, however, is not
 * yet a finding — that two incompatible tasks are performed by two different
 * roles is the *desired* state. The actual violation is the case "the same
 * role is responsible for both tasks". That is why self-pairing
 * (`role_a_id = role_b_id`) is explicitly allowed and found here; pairing two
 * different roles remains possible because some rule sets do in fact object
 * to the mere proximity of two roles in the same path.
 */
export function computeSod(
  graph: GrcGraph,
  data: GrcOverlayData,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): SodResult {
  const rules = data.diagram?.sodRules ?? [];
  const activities = [...graph.shapes.values()]
    .filter(isActivityShape)
    .sort((a, b) => a.id.localeCompare(b.id));

  const conflicts: SodConflict[] = [];

  if (rules.length > 0) {
    for (let i = 0; i < activities.length; i += 1) {
      const first = activities[i];
      if (!first) {
        continue;
      }
      const roleA = bearingRole(graph, data, first);
      if (!roleA) {
        continue;
      }
      for (let j = i + 1; j < activities.length; j += 1) {
        const second = activities[j];
        if (!second) {
          continue;
        }
        const roleB = bearingRole(graph, data, second);
        if (!roleB) {
          continue;
        }
        const rule = rules.find(
          (candidate) =>
            (candidate.roleAId === roleA.id &&
              candidate.roleBId === roleB.id) ||
            (candidate.roleAId === roleB.id && candidate.roleBId === roleA.id),
        );
        if (!rule) {
          continue;
        }
        if (!onCommonPath(graph, first.id, second.id)) {
          continue;
        }
        conflicts.push(
          buildConflict(graph, data, rule, first, roleA, second, roleB, text),
        );
      }
    }
  }

  const involved = new Map<string, SodConflict[]>();
  for (const conflict of conflicts) {
    for (const endpoint of [conflict.a, conflict.b]) {
      const list = involved.get(endpoint.elementId) ?? [];
      list.push(conflict);
      involved.set(endpoint.elementId, list);
    }
  }

  return {
    conflicts,
    selfControls: computeSelfControls(graph, data, text),
    involved,
  };
}

function buildConflict(
  graph: GrcGraph,
  data: GrcOverlayData,
  rule: GrcSodRule,
  first: BpmnShape,
  roleA: GrcRoleRef,
  second: BpmnShape,
  roleB: GrcRoleRef,
  text: BpmnText,
): SodConflict {
  const a: SodEndpoint = {
    elementId: first.id,
    elementName: nameOf(first),
    role: roleA,
    laneName: laneName(graph, data, first),
  };
  const b: SodEndpoint = {
    elementId: second.id,
    elementName: nameOf(second),
    role: roleB,
    laneName: laneName(graph, data, second),
  };
  const rationale = rule.rationale;
  return {
    id: `${rule.id}:${first.id}:${second.id}`,
    ruleId: rule.id,
    severity: rule.severity,
    rationale,
    frameworkRef: rule.frameworkRef,
    a,
    b,
    describe:
      text.t("grc.sod.conflict", {
        severity: severityWord(rule.severity, text),
        a: a.elementName,
        roleA: a.role.name,
        b: b.elementName,
        roleB: b.role.name,
      }) +
      (rationale ? ` ${rationale}` : "") +
      (rule.frameworkRef
        ? ` ${text.t("grc.sod.reference", { reference: rule.frameworkRef })}`
        : ""),
  };
}

/**
 * Self-control (§3.4/A4).
 *
 * A step of the 1st line of defence whose **only** control is the
 * responsibility of the same role that performs the activity. The restriction
 * to exactly one control is intentional: if there is a second, independently
 * owned control, segregation is preserved.
 */
export function computeSelfControls(
  graph: GrcGraph,
  data: GrcOverlayData,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): readonly SelfControlFinding[] {
  const out: SelfControlFinding[] = [];
  for (const shape of [...graph.shapes.values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  )) {
    const element = data.elements[shape.id];
    const controls = element?.controls ?? [];
    if (controls.length !== 1) {
      continue;
    }
    const control = controls[0];
    if (!control?.ownerRole) {
      continue;
    }
    const performer =
      element?.raci?.responsible ?? bearingRole(graph, data, shape);
    if (!performer || performer.id !== control.ownerRole.id) {
      continue;
    }
    if (
      element?.lineOfDefense !== undefined &&
      element.lineOfDefense !== "first"
    ) {
      continue;
    }
    out.push({
      elementId: shape.id,
      elementName: nameOf(shape),
      role: performer,
      controlId: control.id,
      controlTitle: control.title,
      describe: text.t("grc.sod.selfControl", {
        step: nameOf(shape),
        role: performer.name,
        control: control.title,
      }),
    });
  }
  return out;
}

function laneName(
  graph: GrcGraph,
  data: GrcOverlayData,
  shape: BpmnShape,
): string | undefined {
  const lane = laneOf(graph, shape.id);
  if (!lane) {
    return undefined;
  }
  const fromData = data.lanes?.[lane.id]?.name;
  if (fromData) {
    return fromData;
  }
  const name = lane.businessObject.name;
  return typeof name === "string" && name !== "" ? name : undefined;
}

function nameOf(shape: BpmnShape): string {
  const name = shape.businessObject.name;
  return typeof name === "string" && name !== "" ? name : shape.id;
}

export function severityWord(
  severity: GrcFindingSeverity,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  switch (severity) {
    case "critical":
      return text.t("grc.severity.critical");
    case "high":
      return text.t("grc.severity.high");
    case "medium":
      return text.t("grc.severity.medium");
    default:
      return text.t("grc.severity.low");
  }
}
