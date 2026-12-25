/**
 * The computational core of the overlay endpoint from plan §3.3.6.
 *
 * `GET /api/v1/processes/:id/diagram-overlay` returns exactly the payload the
 * GRC diagram layer expects (`packages/bpmn/src/grc/contract.ts`, described
 * in `docs/bpmn-engine/STUFE2-A2-GRC.md` §4.1). This file contains the
 * **pure** mapping from database rows to `GrcOverlayData` — no `fetch`, no
 * Drizzle, no `Date.now()`. The route next to it does nothing but fetch the
 * rows and hand them in here; that makes the part that matters to the domain
 * testable without a database.
 *
 * **The rule above everything: invent nothing.** Where today's schema does
 * not carry a contract field, the field is omitted. It gets no substitute
 * value, no estimate and no placeholder title. An audit tool that presents a
 * gap as a statement is worse than one that shows the gap. `MISSING_TODAY`
 * below lists every omitted field with its reason; a test checks that the
 * fields named there are actually absent from the result.
 *
 * The difference to `components/bpmn/bpmn-grc-bridge.ts` (the precursor that
 * built from today's client routes): there were only counts there, i.e.
 * placeholder controls without a title. Here the controls themselves come
 * from the database, with effectiveness, last test and last evidence — and
 * the join `process_step_risk ⋈ risk_control ⋈ process_step_control`, which
 * the plan in §3.3.6 explicitly puts into the endpoint and not the client.
 */

import type {
  GrcActivityMatchKind,
  GrcAsset,
  GrcBia,
  GrcComments,
  GrcConformanceElement,
  GrcConformanceSummary,
  GrcDataCategory,
  GrcFrameworkMapping,
  GrcFrameworkSelection,
  GrcIncident,
  GrcKri,
  GrcObservedTransition,
  GrcControl,
  GrcControlEffectiveness,
  GrcCriticality,
  GrcElementData,
  GrcFinding,
  GrcFindingSeverity,
  GrcLaneData,
  GrcLaneQualification,
  GrcLineOfDefense,
  GrcObjectRef,
  GrcOutageScenario,
  GrcOverlayData,
  GrcRaci,
  GrcRisk,
  GrcRoleRef,
  GrcRopa,
  GrcSimulation,
  GrcSodRule,
  GrcWorkItem,
} from "@grc/bpmn/grc";

/* ------------------------------------------------------------------ *
 * Input shapes — one row each, as the query returns them
 * ------------------------------------------------------------------ */

export interface StepRow {
  readonly id: string;
  readonly bpmnElementId: string | null;
  readonly lineOfDefense: string | null;
  readonly calledProcessId: string | null;
  readonly raciResponsibleRoleId: string | null;
  readonly raciAccountableRoleId: string | null;
  /** `process_step.step_key` since migration 0445. */
  readonly stepKey?: string | null;
}

export interface RiskRow {
  readonly processStepId: string;
  readonly riskId: string;
  readonly title: string | null;
  readonly residualScore: number | null;
  readonly inherentScore: number | null;
  readonly ownerName: string | null;
  readonly treatmentStrategy: string | null;
}

export interface ControlRow {
  readonly processStepId: string;
  readonly controlId: string;
  readonly title: string | null;
  readonly status: string | null;
  readonly lastTestedAt: string | null;
  readonly lastTestResult: string | null;
  readonly lastEvidenceAt: string | null;
  /** `control.is_key` since migration 0453. */
  readonly isKey?: boolean | null;
  /** `control.owner_role_id` since migration 0453 — the role, not the user. */
  readonly ownerRoleId?: string | null;
  /** `control.evidence_due_at` since migration 0453. */
  readonly evidenceDueAt?: string | null;
}

/** `risk_control` — the link that makes F1 computable in the first place. */
export interface RiskControlRow {
  readonly riskId: string;
  readonly controlId: string;
}

export interface FindingRow {
  readonly processStepId: string;
  readonly id: string;
  readonly title: string | null;
  readonly severity: string | null;
  readonly status: string | null;
  /** `finding.remediation_due_date` — the due date of the action (§3.4/A3). */
  readonly dueAt: string | null;
}

export interface AssetRow {
  readonly processStepId: string;
  readonly assetId: string;
  readonly name: string | null;
  readonly protectionGoalClass: number | null;
  readonly confidentiality: number | null;
  readonly integrity: number | null;
  readonly availability: number | null;
  readonly ownerName: string | null;
}

export interface RoleRow {
  readonly id: string;
  readonly name: string | null;
}

export interface CommentRow {
  readonly processStepId: string;
  readonly totalThreads: number;
  readonly openThreads: number;
  readonly lastAt: string | null;
  readonly lastAuthor: string | null;
}

/** `simulation_activity_param` — `activity_id` is the BPMN element ID. */
export interface SimulationRow {
  readonly activityId: string;
  readonly durationMostLikely: number | null;
  readonly costPerExecution: number | null;
  readonly executions: number | null;
}

/**
 * `process_framework_mapping` with the step reference from migration 0443.
 *
 * Before 0443 the table carried the mapping only on the process; F8 was
 * therefore structurally without data. The column is nullable — rows without
 * a step are still process-level statements and are not queried here.
 */
export interface FrameworkRow {
  readonly processStepId: string;
  readonly id: string;
  readonly frameworkCode: string | null;
  readonly entryCode: string | null;
  readonly entryTitle: string | null;
  readonly mappingStrength: string | null;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-015] Display name from `catalog.name` via
   * `process_framework_mapping.catalog_id`.
   *
   * The contract requires `frameworkName` as a mandatory field, and until
   * Wave 3b the **code** was delivered under that name — the chip showed
   * `iso-27001` instead of "ISO/IEC 27001:2022 Annex A". The display name was
   * there all along: `catalog.name` (checked in the migrated schema, 20
   * catalogues with full names), reachable via the already existing, nullable
   * column `catalog_id`. If the link is missing, the code stays — an
   * abbreviation is true, a name reverse-engineered from the code would be a
   * guess.
   */
  readonly frameworkName?: string | null;
}

export interface DmnRow {
  readonly processStepId: string;
  readonly id: string;
  readonly name: string | null;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-012] `process_event_transition_map` (0476) —
 * observed transitions as a node pair.
 *
 * Edge identifiers are stored in no table of this schema; resolving them to
 * the connections is done by the diagram layer (`resolveTransitions`).
 */
export interface TransitionRow {
  readonly fromElementId: string;
  readonly toElementId: string;
  readonly frequency: number;
  readonly probability: number | null;
  readonly isModelled: boolean;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-008] `kri` über `risk_id` ⋈ `process_step_risk`
 * — the source of F15.
 *
 * **Why the values come from `kri` and not from `kri_measurement`.** The
 * traffic-light state, the trend and the last measurement time are computed
 * from the direction on every measurement and written back to the row
 * (`POST /api/v1/kris/:id/measurements`). Recomputing them here from the
 * time series would produce a second truth about the same question — and the
 * two would diverge at the first difference in the thresholds.
 *
 * `hasThresholds` is formed in the query and not derived here: otherwise the
 * three threshold columns would travel through the response just for this.
 */
export interface KriRow {
  readonly processStepId: string;
  readonly id: string;
  readonly name: string | null;
  readonly unit: string | null;
  readonly direction: string | null;
  readonly value: number | null;
  readonly alertStatus: string | null;
  readonly trend: string | null;
  readonly measuredAt: string | null;
  readonly frequency: string | null;
  readonly hasThresholds: boolean;
  readonly riskId: string | null;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-004] `security_incident` mit `process_step_id`
 * (migration 0454) — the source of F14.
 *
 * `isOpen` arrives here **computed** by the query and not as a status string:
 * which of the seven lifecycle stages counts as closed is a domain decision
 * and belongs in one place, not in every layer that reads the value.
 */
export interface IncidentRow {
  readonly processStepId: string;
  readonly id: string;
  readonly title: string | null;
  readonly severity: string | null;
  readonly status: string | null;
  readonly isOpen: boolean;
  readonly detectedAt: string | null;
  readonly isDataBreach: boolean | null;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-005] `work_item` mit `process_step_id`
 * (migration 0454) — the source of F16.
 *
 * **Only open** actions are returned; the query filters out completed,
 * obsolete and cancelled ones. Unlike incidents (F14) this is right here: a
 * completed action is not an event that happened at the step, but a task
 * that is off the table.
 */
export interface WorkItemRow {
  readonly processStepId: string;
  readonly id: string;
  readonly name: string | null;
  readonly status: string | null;
  readonly typeKey: string | null;
  readonly dueAt: string | null;
  readonly responsibleName: string | null;
}

/**
 * Aggregate of a called process (§3.4/A5, roll-up).
 *
 * Computed on the server, because the client does not know the other diagram.
 */
export interface CalledProcessRow {
  readonly processId: string;
  readonly name: string | null;
  readonly riskCount: number;
  readonly maxResidualScore: number;
  readonly residualScoreSum: number;
  readonly coveredScoreSum: number;
  readonly openFindings: number;
}

/* ------------------------------------------------------------------ *
 * STUFE2-E — the rows of the ten new tables (migrations 0444–0452)
 * ------------------------------------------------------------------ */

/**
 * `process_lane` (0444) including the resolved owner.
 *
 * The key is the **BPMN element ID**, not the row ID: the contract keeps
 * `lanes` as a record over diagram elements, and the diagram layer looks
 * them up there by shape ID.
 */
export interface LaneRow {
  readonly bpmnElementId: string;
  readonly name: string | null;
  readonly kind: string | null;
  readonly roleId: string | null;
  readonly orgUnitId: string | null;
  readonly orgUnitName: string | null;
  readonly vendorId: string | null;
  readonly vendorName: string | null;
  readonly vendorRiskClass: string | null;
  readonly isExternal: boolean | null;
  readonly thirdCountry: string | null;
}

/**
 * Ratios per lane role, fetched separately.
 *
 * They do not belong to the lane but to its role — and they are an
 * aggregation over memberships, trainings and acknowledgements. Without a
 * mandatory training or mandatory distribution in the tenant there is **no**
 * ratio: "0 %" would mean "nobody is trained", and that would be a statement
 * the data does not support.
 */
export interface LaneRatioRow {
  readonly roleId: string;
  readonly memberCount: number;
  readonly trainedCount: number;
  readonly acknowledgedCount: number;
  readonly hasMandatoryTraining: boolean;
  readonly hasMandatoryPolicy: boolean;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-010] Which roles work in a lane.
 *
 * The lane carries exactly **one** role (`process_lane.custom_role_id`) — the
 * owning one. More roles work in it: the RACI roles of the steps assigned to
 * it. Since migration 0445 that assignment is a column
 * (`process_step.lane_step_id`) and no longer geometric guesswork; precisely
 * for that reason the breakdown can now be substantiated and could not be
 * before.
 */
export interface LaneRoleRow {
  /** BPMN element ID of the lane. */
  readonly bpmnElementId: string;
  readonly roleId: string;
}

/** `process_step_raci` (0447) — the home of C and I. */
export interface RaciRow {
  readonly processStepId: string;
  readonly roleId: string;
  readonly raciRole: string;
}

/** `sod_rule` (0446) — the rule set of F3. */
export interface SodRuleRow {
  readonly id: string;
  readonly roleAId: string;
  readonly roleBId: string;
  readonly severity: string | null;
  readonly rationale: string | null;
  readonly frameworkRef: string | null;
}

/** `process_step_ropa` (0448) with the status of the linked DPIA. */
export interface RopaRow {
  readonly processStepId: string;
  readonly isProcessingActivity: boolean;
  readonly purpose: string | null;
  readonly legalBasis: string | null;
  readonly retentionMonths: number | null;
  readonly retentionBasis: string | null;
  readonly requiresDpia: boolean;
  readonly dpiaId: string | null;
  readonly dpiaStatus: string | null;
  readonly transferThirdCountry: boolean;
  readonly transferCountry: string | null;
  readonly transferSafeguard: string | null;
}

/** `process_step_data_category` ⋈ `ropa_data_category` (0448). */
export interface DataCategoryRow {
  readonly processStepId: string;
  readonly id: string;
  readonly title: string | null;
  readonly isSpecialCategory: boolean;
}

/** `process_step_recipient` (0448), name via `vendor` or `eam_org_unit`. */
export interface RecipientRow {
  readonly processStepId: string;
  readonly id: string;
  readonly title: string | null;
}

/** `process_step_bia` (0449) — in minutes, not in hours. */
export interface BiaRow {
  readonly processStepId: string;
  readonly criticality: string | null;
  readonly mtpdMinutes: number | null;
  readonly rtoMinutes: number | null;
  readonly rpoMinutes: number | null;
  readonly workaround: string | null;
  readonly workaroundMaxDurationMinutes: number | null;
}

/** `process_step_document` ⋈ `document` (0450). */
export interface DocumentRow {
  readonly processStepId: string;
  readonly id: string;
  readonly title: string | null;
}

/** Per step from `process_event_activity_map` ⋈ `process_event` (0451). */
export interface ConformanceElementRow {
  readonly processStepId: string;
  readonly matchKind: string | null;
  readonly observedCases: number | null;
  readonly reworkLoops: number | null;
}

/** Diagram-wide conformance metrics — the gatekeeper of F7. */
export interface ConformanceSummaryRow {
  readonly coverageRatio: number | null;
  readonly unmappedActivities: readonly string[] | null;
  readonly totalTraces: number | null;
  readonly conformantTraces: number | null;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-014] One row from
 * `process_conformance_result.deviation_edges` (migration 0465).
 *
 * Optional in `OverlayQueryResult` so that the route can supply it later
 * without this mapping changing: if the query is missing, the field is
 * missing — and `deviations` is omitted instead of standing there empty.
 */
export interface ConformanceDeviationRow {
  readonly fromElementId: string | null;
  readonly toElementId: string | null;
  readonly frequency: number | null;
  readonly share: number | null;
}

export interface OverlayQueryResult {
  readonly steps: readonly StepRow[];
  readonly risks: readonly RiskRow[];
  readonly controls: readonly ControlRow[];
  readonly riskControls: readonly RiskControlRow[];
  readonly findings: readonly FindingRow[];
  readonly assets: readonly AssetRow[];
  readonly roles: readonly RoleRow[];
  readonly comments: readonly CommentRow[];
  readonly frameworks: readonly FrameworkRow[];
  readonly simulation: readonly SimulationRow[];
  readonly dmn: readonly DmnRow[];
  readonly calledProcesses: readonly CalledProcessRow[];
  /** [OP-008] Risk indicators at the step (F15). */
  readonly kris?: readonly KriRow[];
  /** [OP-012] Observed transitions of the most recent analysis run. */
  readonly transitions?: readonly TransitionRow[];
  /** [OP-004] Incidents at the step (F14); optional, because `?layers=` deselects them. */
  readonly incidents?: readonly IncidentRow[];
  /** [OP-005] Open actions at the step (F16); optional, as above. */
  readonly workItems?: readonly WorkItemRow[];
  // --- STUFE2-E; all optional, so that existing tests and partial queries
  //     (`?layers=`) build unchanged.
  readonly lanes?: readonly LaneRow[];
  readonly laneRatios?: readonly LaneRatioRow[];
  /** [OP-010] Roles per lane — basis of the breakdown of F17. */
  readonly laneRoles?: readonly LaneRoleRow[];
  readonly raci?: readonly RaciRow[];
  readonly sodRules?: readonly SodRuleRow[];
  readonly ropa?: readonly RopaRow[];
  readonly dataCategories?: readonly DataCategoryRow[];
  readonly recipients?: readonly RecipientRow[];
  readonly bia?: readonly BiaRow[];
  readonly documents?: readonly DocumentRow[];
  readonly conformanceElements?: readonly ConformanceElementRow[];
  readonly conformanceSummary?: ConformanceSummaryRow | undefined;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-014] Deviating transitions of the most
   * recent analysis run. Optional — see `ConformanceDeviationRow`.
   */
  readonly conformanceDeviations?: readonly ConformanceDeviationRow[];
}

export interface BuildOverlayOptions {
  /** Mandatory field of the contract — an argument, so no test depends on the clock. */
  readonly computedAt: string;
  readonly processId: string;
  readonly processName?: string | undefined;
  readonly versionId?: string | undefined;
  readonly ttlSeconds?: number | undefined;
  /**
   * Selection for the outage simulation (F6).
   *
   * Comes from the query parameters and **not** from the database: which
   * asset fails is a question of the viewer, not a stored fact. Without a
   * selection the endpoint returns no `diagram.outage`, and `simulateOutage`
   * returns `undefined` — the layer stays silent.
   */
  readonly outage?: GrcOutageScenario | undefined;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-016] Framework selection of view F8.
   *
   * Likewise a selection and not a stored fact — with the difference that it
   * is a lasting working preference and is therefore stored per user
   * (`user_diagram_preference.framework_code`, migration 0475). The route
   * resolves "parameter before preference"; only the result arrives here.
   * Without a selection there is no `diagram.framework`, and
   * `summarizeFramework` returns `undefined` instead of a coverage ratio
   * across all frameworks together.
   */
  readonly framework?: GrcFrameworkSelection | undefined;
}

/* ------------------------------------------------------------------ *
 * What stays empty today — as evaluable data, not as prose
 * ------------------------------------------------------------------ */

/**
 * Contract fields this endpoint does **not** fill, with the reason.
 *
 * Each row names the schema requirement from `STUFE2-A2-GRC.md` §5. As long
 * as the table or column named there is missing, the endpoint does not
 * return the field at all — and the corresponding layer reports no signal
 * instead of inventing one.
 */
export const MISSING_TODAY: ReadonlyArray<{
  readonly field: string;
  readonly reason: string;
}> = [
  // [ARCTOS-FULL-2026-08-31 · OP-015] `elements[].frameworks[].frameworkName`
  // has been removed here — for two reasons, and the second is the more
  // important one.
  //
  // 1. The display name is now delivered: the query joins
  //    `process_framework_mapping.catalog_id` with `catalog.name`. Where the
  //    mapping names a catalogue, the chip shows "ISO/IEC 27001:2022 Annex A"
  //    instead of `iso-27001`.
  // 2. But the field was **never** missing. The contract lists
  //    `frameworkName` as a mandatory field, and the mapping always set it —
  //    until now with the code as its value. A field that is always present
  //    does not belong in a list of missing fields; the entry described a
  //    CONTENT, not a gap. That is the same finding as OP-017, only the other
  //    way round, and the probes in the guard test are the answer to both:
  //    they check instead of believing a claim.
  {
    field: "elements[].conformance.meanDurationMinutes, .isBottleneck",
    reason:
      '[ARCTOS-FULL-2026-08-31 · OP-013] process_event carries exactly one timestamp per event and no lifecycle attribute (start/complete). Without a start AND an end there is no duration, and without a duration no bottleneck; the difference to the next event of the same case would be the waiting time before it, not the processing time. RE-MEASURED in wave 3b, and the finding goes deeper than the column: the XES importer (event-logs/upload/route.ts, parseXes) reads only concept:name, time:timestamp and org:resource and hard-codes additionalData to {} — the string "lifecycle" does not occur once in the whole repository, although lifecycle:transition is part of the XES standard and present in every real log. A lifecycle column on process_event would therefore today be a column nobody fills — the same second truth for which migration 0453 did not create control.last_test_result. Parser first, then column, then metric. Handed over to the mining track.',
  },
  {
    field: "diagram.conformance.deviations",
    reason:
      "[ARCTOS-FULL-2026-08-31 · OP-014] The measure exists since migration 0465 (process_conformance_result.deviation_edges) and is collected by the process-mining-conformance cron; buildDiagramOverlay returns it as soon as rows.conformanceDeviations is filled. Until the route runs the query (handed over to track 1a, see docs/UMSETZUNG-WELLE-1B.md) the field is omitted — omitted meaning: not collected, not claimed empty. The earlier reason — fitness_gaps lists nodes, the contract requires an edge pair — is thereby resolved.",
  },
  // [ARCTOS-FULL-2026-08-31 · OP-004/OP-005] `elements[].incidents` and
  // `.workItems` have been removed. The reason they were listed here was
  // right — "delivering a field that no layer reads is ballast" — and it no
  // longer applies: layers F14 (`incident`) and F16 (`work-item`) are built,
  // active in three views, and the endpoint queries both columns. The order
  // was therefore the right one: first the reader, then the field.
  // [ARCTOS-FULL-2026-08-31 · OP-017] `elements[].controls[].lastTestResult`
  // and `.lastEvidenceAt` were listed here until Wave 3b — wrongly, and the
  // entry has been removed. This list holds fields the endpoint does NOT
  // deliver. Both are delivered, however; measured against the same input
  // the guard below works with, the result is
  // `{lastTestedAt:"2026-01-01", lastTestResult:"passed", lastEvidenceAt:…}`.
  // The reason they were listed here was their ORIGIN — derived (most recent
  // `control_test` or `evidence(entity_type='control')`) rather than read
  // from a column — and an origin is not an absence. Migration 0453
  // deliberately did not create the two columns: a stored copy that nothing
  // updates would, after the next control test, show "last tested: passed"
  // for a control that failed yesterday (STUFE2-E-SCHEMA.md §2.1). The
  // derivation IS the solution.
  //
  // An entry that lists a delivered field as missing is exactly the danger
  // the counter-guard was written against: it invites the next reading to
  // create a column that makes the product worse. The guard test in
  // `grc-overlay.test.ts` that asserts no field is listed which the endpoint
  // now delivers names both fields explicitly and keeps the entry out.
  {
    field: "edges",
    reason:
      "[ARCTOS-FULL-2026-08-31 · OP-012] The NUMBERS exist since migration 0476 (process_event_transition_map): frequency and observed branching ratio per transition, collected by the process-mining-conformance cron. What still does not exist is the KEY of this record — the BPMN id of a SequenceFlow is stored in no table of the schema (process_step holds nodes, nothing holds edges), and this endpoint does not parse BPMN. It could therefore only invent an edge id. diagram.transitions is returned as a node pair instead; the diagram layer resolves it through the scene (resolveTransitions), just as conformance.deviations since 0465. carriesPersonalData is no longer needed regardless: computeTrustBoundaries derives the personal-data flag from the ROPA record of the edge ends.",
  },
  // [ARCTOS-FULL-2026-08-31 · OP-016] `diagram.framework` has been removed.
  // The reason it was listed here was right and the consequence wrong:
  // "selection parameter of view F8, not a stored fact — it belongs to the
  // view selection of the UI". But that is exactly where it did not exist,
  // and a selection parameter without a control is not a selection but a
  // hard-wiring to "none at all": the "Compliance & evidence" view never
  // showed a coverage level, although the mappings exist.
  //
  // Since Wave 3b it has both — a control (`GrcViewSelect`, second select
  // field) and a memory (`user_diagram_preference.framework_code`,
  // migration 0475) — and the endpoint outputs the field as soon as a choice
  // has been made. Without a choice it stays omitted: that is not an
  // absence, but the absence of a question.
];

/* ------------------------------------------------------------------ *
 * The mapping
 * ------------------------------------------------------------------ */

const LOD_VALUES = new Set<GrcLineOfDefense>([
  "first",
  "second",
  "third",
  "oversight",
]);
const SEVERITIES = new Set<GrcFindingSeverity>([
  "low",
  "medium",
  "high",
  "critical",
]);

/**
 * `finding_severity` (ISO 19011, migration 0293) → the four levels of the
 * contract.
 *
 * **This table is the reason the mapping must not guess.** The schema has
 * ten values, none of them called `low`/`medium`/`high`/`critical` — a naive
 * copy of the string would have dropped *every* finding to `medium` and
 * thereby made a major nonconformity look like a remark. The mapping follows
 * the colour order the application itself already uses
 * (`components/control/finding-severity-badge.tsx`), and for the top level
 * explicitly the same set with which `controls/findings-summary` forms its
 * `criticalCount` (`major_nonconformity`, `significant_nonconformity`).
 */
const SEVERITY_MAP: Readonly<Record<string, GrcFindingSeverity>> = {
  major_nonconformity: "critical",
  significant_nonconformity: "critical",
  minor_nonconformity: "high",
  insignificant_nonconformity: "high",
  opportunity_for_improvement: "medium",
  improvement_requirement: "medium",
  observation: "low",
  recommendation: "low",
  conforming: "low",
  positive: "low",
};
const CLOSED_FINDING_STATUS = new Set([
  "closed",
  "verified",
  "remediated",
  "accepted",
]);
const IN_PROGRESS_FINDING_STATUS = new Set([
  "in_progress",
  "in_remediation",
  "remediation_planned",
]);

/**
 * `control.status` → `GrcControlEffectiveness`.
 *
 * The mapping is deliberately narrow: **only** `effective` counts as
 * effective, exactly as in `GET /control-coverage`, which forms the same
 * count. A `designed` or `implemented` means "designed or implemented", not
 * "tested and effective" — outputting it as `partial` would claim a testing
 * status nobody has established. `partial` therefore only arises where a
 * control test actually yielded `partially_effective` (see
 * {@link effectivenessFor}).
 */
function statusEffectiveness(status: string | null): GrcControlEffectiveness {
  switch (status) {
    case "effective":
      return "effective";
    case "ineffective":
      return "ineffective";
    default:
      return "untested";
  }
}

/**
 * Effectiveness of a control from its status **and** its last test.
 *
 * A test that yielded `partially_effective` is the only source for the
 * `partial` level in today's schema; it is only used when the status itself
 * says nothing more precise (`designed`/`implemented`/`retired`). An
 * explicitly set status `effective`/`ineffective` wins, because it is the
 * assessment the rest of the application works with.
 */
function effectivenessFor(row: ControlRow): GrcControlEffectiveness {
  const fromStatus = statusEffectiveness(row.status);
  if (fromStatus !== "untested") return fromStatus;
  if (row.lastTestResult === "partially_effective") return "partial";
  return fromStatus;
}

/** `control_test.toe_result` → the three-valued field of the contract. */
function testResultFor(value: string | null): GrcControl["lastTestResult"] {
  switch (value) {
    case "effective":
      return "passed";
    case "ineffective":
      return "failed";
    case "partially_effective":
      return "partial";
    default:
      return undefined;
  }
}

/**
 * `asset.protection_goal_class` (1–4) → `GrcCriticality`.
 *
 * By trigger the column is `GREATEST(C, I, A)` and thus exactly the
 * four-level protection requirement (Schutzbedarf) class the contract keeps
 * as criticality. Without a value the asset is omitted — outputting an asset
 * without a protection requirement as "low" would be an all-clear nobody
 * has given.
 */
function criticalityFor(value: number | null): GrcCriticality | undefined {
  switch (value) {
    case 4:
      return "very_high";
    case 3:
      return "high";
    case 2:
      return "medium";
    case 1:
      return "low";
    default:
      return undefined;
  }
}

const CIA_LETTER: Readonly<Record<number, string>> = {
  1: "N",
  2: "M",
  3: "H",
  4: "S",
};

function ciaFor(row: AssetRow): string | undefined {
  const parts = [row.confidentiality, row.integrity, row.availability].map(
    (value) =>
      typeof value === "number" ? (CIA_LETTER[value] ?? undefined) : undefined,
  );
  if (parts.some((part) => part === undefined)) return undefined;
  return parts.join("/");
}

export /**
 * `process_framework_mapping.mapping_strength` → `GrcFrameworkMapping.coverage`.
 *
 * The column has three values (migration 0334): `covers`, `partial`,
 * `references`. The first two translate directly. `references` means
 * "mentioned, but does not cover" — in the contract that is a **gap**, not
 * partial coverage: a requirement that is only referred to is not met, and
 * showing it as half met in the heatmap would be the kind of sugar-coating
 * that makes people stop believing the diagram.
 */
function toCoverage(value: string | null): GrcFrameworkMapping["coverage"] {
  switch (value) {
    case "covers":
      return "covered";
    case "partial":
      return "partial";
    default:
      return "gap";
  }
}

export function toSeverity(value: string | null): GrcFindingSeverity {
  const normalized = nonEmpty(value)?.toLowerCase();
  if (!normalized) return "medium";
  const mapped = SEVERITY_MAP[normalized];
  if (mapped) return mapped;
  // A value that already has the contract form is taken over (fixtures,
  // external sources). Everything unknown stays `medium` — not `low`: an
  // unknown rating must not appear as an all-clear.
  return SEVERITIES.has(normalized as GrcFindingSeverity)
    ? (normalized as GrcFindingSeverity)
    : "medium";
}

/**
 * The contract knows three states, `finding_status` more.
 *
 * Everything the application treats as done becomes `closed`; everything
 * unknown stays `open`, because an overlooked finding is more expensive than
 * one shown too many.
 */
function toFindingStatus(value: string | null): GrcFinding["status"] {
  const normalized = nonEmpty(value)?.toLowerCase();
  if (!normalized) return "open";
  if (CLOSED_FINDING_STATUS.has(normalized)) return "closed";
  if (IN_PROGRESS_FINDING_STATUS.has(normalized)) return "in_progress";
  return "open";
}

/** Two- to three-letter abbreviation for display on the element. */
function shortFor(name: string): string | undefined {
  const words = name.split(/[\s/_-]+/u).filter((word) => word.length > 0);
  if (words.length === 0) return undefined;
  if (words.length === 1) {
    const single = words[0] ?? "";
    return single.slice(0, 2).toUpperCase();
  }
  return words
    .slice(0, 3)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

/* ------------------------------------------------------------------ *
 * STUFE2-E — mappings of the new tables
 * ------------------------------------------------------------------ */

const CRITICALITIES = new Set<GrcCriticality>([
  "very_high",
  "high",
  "medium",
  "low",
]);

const MATCH_KINDS = new Set<GrcActivityMatchKind>([
  "exact",
  "normalized",
  "fuzzy",
  "manual",
  "unmapped",
]);

/**
 * `sod_rule.severity` → `GrcFindingSeverity`.
 *
 * Migration 0446 deliberately keeps the column in the **contract form** and
 * not as `finding_severity` (the ISO 19011 enum with ten values), so that no
 * second lossy translation arises precisely here. The table's CHECK
 * constraint only allows the four values; the fallback to `high` is the
 * default of the same column and practically unreachable — it is here so
 * that a value imported from outside does not silently drop the rule to the
 * most harmless level.
 */
function sodSeverity(value: string | null): GrcFindingSeverity {
  const normalized = nonEmpty(value);
  return normalized && SEVERITIES.has(normalized as GrcFindingSeverity)
    ? (normalized as GrcFindingSeverity)
    : "high";
}

/**
 * `dpia_status` (migration 0060ff.) → the four levels of `GrcRopa.dpiaStatus`.
 *
 * The mapping is deliberately coarse and cautious in one direction:
 * `rejected` does **not** become `done`. A rejected impact assessment means
 * the processing must not run that way — showing it as "completed" would
 * invert the statement. `pending_dpo_review` is ongoing, not finished.
 */
function dpiaStatusFor(value: string | null): GrcRopa["dpiaStatus"] {
  switch (nonEmpty(value)) {
    case "completed":
    case "approved":
      return "done";
    case "in_progress":
    case "pending_dpo_review":
    case "draft":
      return "in_progress";
    case "rejected":
      return "required";
    default:
      return undefined;
  }
}

/**
 * A ratio only if it is a statement.
 *
 * `0/0` is not a zero-percent ratio but no ratio. And without a single
 * mandatory training in the tenant, "0 % trained" would be the statement
 * "nobody is trained", although in truth nobody has anything to complete —
 * exactly the kind of finding an audit tool must not invent.
 */
function ratio(
  count: number,
  total: number,
  applicable: boolean,
): number | undefined {
  if (!applicable || total <= 0) return undefined;
  return count / total;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Builds the payload of the overlay endpoint from the query results.
 *
 * Pure and deterministic: same rows → same response, same order. That is not
 * cosmetic — the GRC layer resolves slot conflicts, among other things, via
 * the order of equally ranked signals, and an endpoint that sorts the same
 * thing differently twice would produce a flickering picture.
 */
export function buildDiagramOverlay(
  rows: OverlayQueryResult,
  options: BuildOverlayOptions,
): GrcOverlayData {
  const elements = new Map<string, Mutable<GrcElementData>>();
  const stepToElement = new Map<string, string>();

  for (const step of rows.steps) {
    const elementId = nonEmpty(step.bpmnElementId);
    if (!elementId) continue;
    stepToElement.set(step.id, elementId);
  }

  const at = (stepId: string): Mutable<GrcElementData> | undefined => {
    const elementId = stepToElement.get(stepId);
    if (elementId === undefined) return undefined;
    let entry = elements.get(elementId);
    if (!entry) {
      entry = {};
      elements.set(elementId, entry);
    }
    return entry;
  };

  // --- Risk ↔ control: the link first, it is needed below ------------------
  const controlsOfRisk = new Map<string, Set<string>>();
  for (const link of rows.riskControls) {
    let set = controlsOfRisk.get(link.riskId);
    if (!set) {
      set = new Set<string>();
      controlsOfRisk.set(link.riskId, set);
    }
    set.add(link.controlId);
  }

  /** Which controls are attached to which step — for the intersection with the above. */
  const controlsOfStep = new Map<string, Set<string>>();
  for (const control of rows.controls) {
    let set = controlsOfStep.get(control.processStepId);
    if (!set) {
      set = new Set<string>();
      controlsOfStep.set(control.processStepId, set);
    }
    set.add(control.controlId);
  }

  // --- Roles (first: controls and RACI look them up) ---------------------
  const roleById = new Map<string, GrcRoleRef>();
  for (const row of rows.roles) {
    const name = nonEmpty(row.name);
    if (!name) continue;
    const ref: Mutable<GrcRoleRef> = { id: row.id, name };
    const short = shortFor(name);
    if (short) ref.short = short;
    roleById.set(row.id, ref);
  }

  // --- Controls -----------------------------------------------------------
  const controlsByStep = new Map<string, GrcControl[]>();
  for (const row of rows.controls) {
    const list = controlsByStep.get(row.processStepId) ?? [];
    const lastTestResult = testResultFor(row.lastTestResult);
    const control: Mutable<GrcControl> = {
      id: row.controlId,
      title: nonEmpty(row.title) ?? "",
      effectiveness: effectivenessFor(row),
    };
    const testedAt = nonEmpty(row.lastTestedAt);
    if (testedAt) control.lastTestedAt = testedAt;
    if (lastTestResult) control.lastTestResult = lastTestResult;
    const evidenceAt = nonEmpty(row.lastEvidenceAt);
    if (evidenceAt) control.lastEvidenceAt = evidenceAt;
    // STUFE2-E (0453). `isKey` is only set when the column actually delivers
    // a boolean — `undefined` means "not queried", and turning it into
    // `false` would be the statement "not a key control".
    if (typeof row.isKey === "boolean") control.isKey = row.isKey;
    const ownerRoleId = nonEmpty(row.ownerRoleId);
    if (ownerRoleId) {
      const ownerRole = roleById.get(ownerRoleId);
      if (ownerRole) control.ownerRole = ownerRole;
    }
    const evidenceDueAt = nonEmpty(row.evidenceDueAt);
    if (evidenceDueAt) control.evidenceDueAt = evidenceDueAt;
    list.push(control);
    controlsByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of controlsByStep) {
    const entry = at(stepId);
    if (entry) entry.controls = list;
  }

  // --- Risks --------------------------------------------------------------
  const risksByStep = new Map<string, GrcRisk[]>();
  for (const row of rows.risks) {
    const list = risksByStep.get(row.processStepId) ?? [];
    const risk: Mutable<GrcRisk> = {
      id: row.riskId,
      title: nonEmpty(row.title) ?? row.riskId,
      residualScore: numberOr(row.residualScore, 0),
    };
    if (typeof row.inherentScore === "number") {
      risk.inherentScore = row.inherentScore;
    }
    const owner = nonEmpty(row.ownerName);
    if (owner) risk.owner = owner;
    const treatment = nonEmpty(row.treatmentStrategy);
    if (treatment) risk.treatment = treatment;

    // The join from plan §3.3.6: only the controls that treat the risk
    // **and** are attached to this step. A control that treats the risk
    // elsewhere does not cover this step.
    const atStep = controlsOfStep.get(row.processStepId);
    const ofRisk = controlsOfRisk.get(row.riskId);
    if (atStep && ofRisk) {
      const shared = [...ofRisk].filter((id) => atStep.has(id)).sort();
      if (shared.length > 0) risk.controlIds = shared;
    }
    list.push(risk);
    risksByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of risksByStep) {
    const entry = at(stepId);
    if (entry) entry.risks = list;
  }

  // --- Findings -----------------------------------------------------------
  const findingsByStep = new Map<string, GrcFinding[]>();
  for (const row of rows.findings) {
    const list = findingsByStep.get(row.processStepId) ?? [];
    const finding: Mutable<GrcFinding> = {
      id: row.id,
      title: nonEmpty(row.title) ?? row.id,
      severity: toSeverity(row.severity),
      status: toFindingStatus(row.status),
    };
    const dueAt = nonEmpty(row.dueAt);
    if (dueAt) finding.dueAt = dueAt;
    list.push(finding);
    findingsByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of findingsByStep) {
    const entry = at(stepId);
    if (entry) entry.findings = list;
  }

  // --- Assets -------------------------------------------------------------
  const assetsByStep = new Map<string, GrcAsset[]>();
  for (const row of rows.assets) {
    const criticality = criticalityFor(row.protectionGoalClass);
    if (criticality === undefined) continue;
    const list = assetsByStep.get(row.processStepId) ?? [];
    const assetEntry: Mutable<GrcAsset> = {
      id: row.assetId,
      title: nonEmpty(row.name) ?? row.assetId,
      criticality,
    };
    const cia = ciaFor(row);
    if (cia) assetEntry.cia = cia;
    const owner = nonEmpty(row.ownerName);
    if (owner) assetEntry.owner = owner;
    list.push(assetEntry);
    assetsByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of assetsByStep) {
    const entry = at(stepId);
    if (entry) entry.assets = list;
  }

  // --- RACI from `process_step_raci` (0447) -------------------------------
  //
  // Precedence rule, fixed once and tested: a row of this table wins over the
  // denormalised column on `process_step`. It is the more specific and the
  // maintainable value; the columns remain the legacy path for R and A. C and
  // I exist exclusively here.
  const raciRowsByStep = new Map<
    string,
    { R?: GrcRoleRef; A?: GrcRoleRef; C: GrcRoleRef[]; I: GrcRoleRef[] }
  >();
  for (const row of rows.raci ?? []) {
    const role = roleById.get(row.roleId);
    if (!role) continue;
    let slot = raciRowsByStep.get(row.processStepId);
    if (!slot) {
      slot = { C: [], I: [] };
      raciRowsByStep.set(row.processStepId, slot);
    }
    switch (row.raciRole) {
      case "R":
        slot.R = role;
        break;
      case "A":
        slot.A = role;
        break;
      case "C":
        slot.C.push(role);
        break;
      case "I":
        slot.I.push(role);
        break;
      default:
        // The table's CHECK constraint only allows RACI; everything else is
        // discarded instead of being guessed into one of the four buckets.
        break;
    }
  }
  // Stable order — the diagram layer also resolves slot conflicts via the
  // order of equally ranked signals.
  const byName = (a: GrcRoleRef, b: GrcRoleRef): number =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1;

  const rollupByProcess = new Map<string, CalledProcessRow>();
  for (const row of rows.calledProcesses) {
    rollupByProcess.set(row.processId, row);
  }

  for (const step of rows.steps) {
    const elementId = stepToElement.get(step.id);
    if (elementId === undefined) continue;

    const lod = nonEmpty(step.lineOfDefense);
    if (lod && LOD_VALUES.has(lod as GrcLineOfDefense)) {
      const entry = at(step.id);
      if (entry) entry.lineOfDefense = lod as GrcLineOfDefense;
    }

    const stepKey = nonEmpty(step.stepKey);
    if (stepKey) {
      const entry = at(step.id);
      if (entry) entry.stepKey = stepKey;
    }

    const explicit = raciRowsByStep.get(step.id);
    const responsible =
      explicit?.R ??
      (step.raciResponsibleRoleId
        ? roleById.get(step.raciResponsibleRoleId)
        : undefined);
    const accountable =
      explicit?.A ??
      (step.raciAccountableRoleId
        ? roleById.get(step.raciAccountableRoleId)
        : undefined);
    const consulted = [...(explicit?.C ?? [])].sort(byName);
    const informed = [...(explicit?.I ?? [])].sort(byName);
    if (
      responsible ||
      accountable ||
      consulted.length > 0 ||
      informed.length > 0
    ) {
      const raci: Mutable<GrcRaci> = {};
      if (responsible) raci.responsible = responsible;
      if (accountable) raci.accountable = accountable;
      if (consulted.length > 0) raci.consulted = consulted;
      if (informed.length > 0) raci.informed = informed;
      const entry = at(step.id);
      if (entry) entry.raci = raci;
    }

    const calledId = nonEmpty(step.calledProcessId);
    if (calledId) {
      const row = rollupByProcess.get(calledId);
      const called: Mutable<GrcElementData["calledProcess"] & object> = {
        processId: calledId,
        name: nonEmpty(row?.name) ?? calledId,
      };
      if (row) {
        const rollup: Mutable<
          NonNullable<NonNullable<GrcElementData["calledProcess"]>["rollup"]>
        > = {
          riskCount: row.riskCount,
          maxResidualScore: row.maxResidualScore,
          residualScoreSum: row.residualScoreSum,
        };
        // A ratio only if there is any assessed residual risk at all —
        // 0/0 is not full coverage but no statement.
        if (row.residualScoreSum > 0) {
          rollup.coverageRatio = row.coveredScoreSum / row.residualScoreSum;
        }
        rollup.openFindings = row.openFindings;
        called.rollup = rollup;
      }
      const entry = at(step.id);
      if (entry) entry.calledProcess = called;
    }
  }

  // --- Framework mappings (F8) ---------------------------------------------
  const frameworksByStep = new Map<string, GrcFrameworkMapping[]>();
  for (const row of rows.frameworks) {
    const requirementRef = nonEmpty(row.entryCode);
    const frameworkId = nonEmpty(row.frameworkCode);
    // Without a framework and a requirement identifier there is nothing to
    // show: the chip carries exactly these two values.
    if (!requirementRef || !frameworkId) continue;
    const list = frameworksByStep.get(row.processStepId) ?? [];
    const mapping: Mutable<GrcFrameworkMapping> = {
      id: row.id,
      frameworkId,
      // [ARCTOS-FULL-2026-08-31 · OP-015] The display name from
      // `catalog.name` as soon as `process_framework_mapping.catalog_id` is
      // set; otherwise still the code. The code IS a true value — that is why
      // it is the fallback and not `undefined`: `frameworkName` is a
      // mandatory field of the contract, and an empty chip would be worse
      // than an abbreviation. Reverse-engineering a name from the code
      // (`iso-27001` → "ISO 27001") would, on the other hand, be a guess and
      // is not done: the string is a free field, not a key into a namespace.
      frameworkName: nonEmpty(row.frameworkName ?? null) ?? frameworkId,
      requirementRef,
      coverage: toCoverage(row.mappingStrength),
    };
    const title = nonEmpty(row.entryTitle);
    if (title) mapping.requirementTitle = title;
    list.push(mapping);
    frameworksByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of frameworksByStep) {
    const entry = at(stepId);
    if (entry) entry.frameworks = list;
  }

  // --- Risk indicators at the step (F15) -----------------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-008] The two places where this mapping
  // differs from the database — and both are the reason the layer is of any
  // use at all:
  //
  // 1. **`alert` only with complete thresholds.** `current_alert_status`
  //    has `green` as its default and stays green as soon as one of the three
  //    thresholds is missing (`computeAlertStatus` in the measurement route).
  //    So in the column, green also means "nothing configured". In the
  //    diagram that would be an all-clear derived from missing data.
  // 2. **`direction` is mandatory.** Without a direction the value is a
  //    number without meaning ("18 % — good or bad?"). The column is NOT
  //    NULL; if something unknown arrives anyway, the indicator is dropped
  //    instead of assuming a direction.
  const krisByStep = new Map<string, GrcKri[]>();
  for (const row of rows.kris ?? []) {
    const title = nonEmpty(row.name);
    const direction = nonEmpty(row.direction);
    if (!title || (direction !== "asc" && direction !== "desc")) continue;
    const kri: Mutable<GrcKri> = { id: row.id, title, direction };
    if (row.hasThresholds) {
      const alert = nonEmpty(row.alertStatus);
      if (alert === "green" || alert === "yellow" || alert === "red") {
        kri.alert = alert;
      }
    }
    const trend = nonEmpty(row.trend);
    if (trend === "improving" || trend === "stable" || trend === "worsening") {
      kri.trend = trend;
    }
    if (typeof row.value === "number" && Number.isFinite(row.value)) {
      kri.value = row.value;
    }
    const unit = nonEmpty(row.unit);
    if (unit) kri.unit = unit;
    const measuredAt = nonEmpty(row.measuredAt);
    if (measuredAt) kri.measuredAt = measuredAt;
    const frequency = nonEmpty(row.frequency);
    if (
      frequency === "daily" ||
      frequency === "weekly" ||
      frequency === "monthly" ||
      frequency === "quarterly"
    ) {
      kri.frequency = frequency;
    }
    const riskId = nonEmpty(row.riskId);
    if (riskId) kri.riskId = riskId;
    const list = krisByStep.get(row.processStepId) ?? [];
    list.push(kri);
    krisByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of krisByStep) {
    const entry = at(stepId);
    if (entry) entry.kris = list;
  }

  // --- Incidents at the step (F14, 0454) -----------------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-004] An incident without a title is dropped
  // — a bare UUID in the badge is not an incident, the same rule as for
  // documents (§3.6). The severity follows the enum `incident_severity`,
  // which, unlike `finding_severity` (ten values, see SEVERITY_MAP), has
  // exactly the four levels of the contract — hence a check here and not a
  // mapping.
  const incidentsByStep = new Map<string, GrcIncident[]>();
  for (const row of rows.incidents ?? []) {
    const title = nonEmpty(row.title);
    if (!title) continue;
    const severity = nonEmpty(row.severity);
    const incident: Mutable<GrcIncident> = {
      id: row.id,
      title,
      // An unknown severity does NOT become `low`. It becomes `medium` —
      // the level that is neither an all-clear nor a panic. Outputting a
      // missing value as "low" would be a statement the data does not
      // support, and it would drop through to the bottom of the traffic
      // light.
      severity:
        severity === "low" ||
        severity === "medium" ||
        severity === "high" ||
        severity === "critical"
          ? severity
          : "medium",
      isOpen: row.isOpen,
    };
    const status = nonEmpty(row.status);
    if (status) incident.status = status;
    const detectedAt = nonEmpty(row.detectedAt);
    if (detectedAt) incident.detectedAt = detectedAt;
    // `false` is a statement here ("checked, not a data breach") and is
    // therefore output; `null` means "not queried" and is omitted.
    if (typeof row.isDataBreach === "boolean") {
      incident.isDataBreach = row.isDataBreach;
    }
    const list = incidentsByStep.get(row.processStepId) ?? [];
    list.push(incident);
    incidentsByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of incidentsByStep) {
    const entry = at(stepId);
    if (entry) entry.incidents = list;
  }

  // --- Open actions at the step (F16, 0454) --------------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-005] As above: no name, no action. `dueAt`
  // is omitted when no deadline is set — `computeWorkItems` explicitly counts
  // this case as "without deadline" and does not hide it.
  const workItemsByStep = new Map<string, GrcWorkItem[]>();
  for (const row of rows.workItems ?? []) {
    const title = nonEmpty(row.name);
    if (!title) continue;
    const item: Mutable<GrcWorkItem> = { id: row.id, title };
    const dueAt = nonEmpty(row.dueAt);
    if (dueAt) item.dueAt = dueAt;
    const status = nonEmpty(row.status);
    if (status) item.status = status;
    const typeKey = nonEmpty(row.typeKey);
    if (typeKey) item.typeKey = typeKey;
    const responsible = nonEmpty(row.responsibleName);
    if (responsible) item.responsible = responsible;
    const list = workItemsByStep.get(row.processStepId) ?? [];
    list.push(item);
    workItemsByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of workItemsByStep) {
    const entry = at(stepId);
    if (entry) entry.workItems = list;
  }

  // --- Comments -----------------------------------------------------------
  for (const row of rows.comments) {
    if (row.totalThreads <= 0) continue;
    const comments: Mutable<GrcComments> = {
      openThreads: row.openThreads,
      totalThreads: row.totalThreads,
    };
    const lastAuthor = nonEmpty(row.lastAuthor);
    if (lastAuthor) comments.lastAuthor = lastAuthor;
    const lastAt = nonEmpty(row.lastAt);
    if (lastAt) comments.lastAt = lastAt;
    const entry = at(row.processStepId);
    if (entry) entry.comments = comments;
  }

  // --- DMN ----------------------------------------------------------------
  for (const row of rows.dmn) {
    const ref: GrcObjectRef = {
      id: row.id,
      title: nonEmpty(row.name) ?? row.id,
    };
    const entry = at(row.processStepId);
    if (entry) entry.dmnDecision = ref;
  }

  // --- Simulation parameters ----------------------------------------------
  // `activity_id` is the BPMN element ID, not the `process_step.id` — the
  // only source in the data set that is attached directly to the element.
  for (const row of rows.simulation) {
    const elementId = nonEmpty(row.activityId);
    if (!elementId) continue;
    const simulation: Mutable<GrcSimulation> = {};
    if (typeof row.durationMostLikely === "number") {
      simulation.durationMinutes = row.durationMostLikely;
    }
    if (typeof row.costPerExecution === "number") {
      simulation.costPerExecution = row.costPerExecution;
    }
    if (typeof row.executions === "number") {
      simulation.executions = row.executions;
    }
    if (Object.keys(simulation).length === 0) continue;
    let entry = elements.get(elementId);
    if (!entry) {
      entry = {};
      elements.set(elementId, entry);
    }
    entry.simulation = simulation;
  }

  // --- Data protection: ROPA, categories, recipients (0448) ----------------
  //
  // Order matters: categories and recipients are bundled by step first, so
  // that `GrcRopa` is built in one piece. A step **without** a ROPA row gets
  // no `ropa` — not even if it carries categories. `personalDataStage` reads
  // `isProcessingActivity`, and a category without the explicit statement
  // "processing happens here" would be exactly the conclusion a human has to
  // draw.
  const categoriesByStep = new Map<string, GrcDataCategory[]>();
  for (const row of rows.dataCategories ?? []) {
    const title = nonEmpty(row.title);
    if (!title) continue;
    const list = categoriesByStep.get(row.processStepId) ?? [];
    const category: Mutable<GrcDataCategory> = { id: row.id, title };
    if (row.isSpecialCategory) category.isSpecialCategory = true;
    list.push(category);
    categoriesByStep.set(row.processStepId, list);
  }

  const recipientsByStep = new Map<string, GrcObjectRef[]>();
  for (const row of rows.recipients ?? []) {
    const title = nonEmpty(row.title);
    if (!title) continue;
    const list = recipientsByStep.get(row.processStepId) ?? [];
    list.push({ id: row.id, title });
    recipientsByStep.set(row.processStepId, list);
  }

  for (const row of rows.ropa ?? []) {
    const ropa: Mutable<GrcRopa> = {
      isProcessingActivity: row.isProcessingActivity === true,
    };
    const purpose = nonEmpty(row.purpose);
    if (purpose) ropa.purpose = purpose;
    const legalBasis = nonEmpty(row.legalBasis);
    if (legalBasis) ropa.legalBasis = legalBasis;
    if (typeof row.retentionMonths === "number") {
      ropa.retentionMonths = row.retentionMonths;
    }
    const retentionBasis = nonEmpty(row.retentionBasis);
    if (retentionBasis) ropa.retentionBasis = retentionBasis;
    if (row.requiresDpia === true) ropa.requiresDpia = true;
    const dpiaId = nonEmpty(row.dpiaId);
    if (dpiaId) {
      ropa.dpiaId = dpiaId;
      // Only from the linked record. Without a link the status is omitted —
      // the layer then says "required, but not linked", and that is the
      // finding, not a guessed state.
      const status = dpiaStatusFor(row.dpiaStatus);
      if (status) ropa.dpiaStatus = status;
    }
    if (row.transferThirdCountry === true) ropa.transferThirdCountry = true;
    const transferCountry = nonEmpty(row.transferCountry);
    if (transferCountry) ropa.transferCountry = transferCountry.toUpperCase();
    const transferSafeguard = nonEmpty(row.transferSafeguard);
    if (transferSafeguard) ropa.transferSafeguard = transferSafeguard;

    const categories = categoriesByStep.get(row.processStepId);
    if (categories && categories.length > 0) ropa.dataCategories = categories;
    const recipients = recipientsByStep.get(row.processStepId);
    if (recipients && recipients.length > 0) ropa.recipients = recipients;

    const entry = at(row.processStepId);
    if (entry) entry.ropa = ropa;
  }

  // --- Continuity (0449) ---------------------------------------------------
  //
  // `criticality` is a mandatory field of the contract. A row with a value
  // outside the four levels is discarded instead of being normalised to
  // "low": outputting an unreadable rating as the lowest would be an
  // all-clear.
  for (const row of rows.bia ?? []) {
    const criticality = nonEmpty(row.criticality);
    if (!criticality || !CRITICALITIES.has(criticality as GrcCriticality)) {
      continue;
    }
    const bia: Mutable<GrcBia> = {
      criticality: criticality as GrcCriticality,
    };
    if (typeof row.mtpdMinutes === "number") bia.mtpdMinutes = row.mtpdMinutes;
    if (typeof row.rtoMinutes === "number") bia.rtoMinutes = row.rtoMinutes;
    if (typeof row.rpoMinutes === "number") bia.rpoMinutes = row.rpoMinutes;
    const workaround = nonEmpty(row.workaround);
    if (workaround) bia.workaround = workaround;
    // The 0 is explicitly taken over — it means "does not hold" and is a
    // statement, not a missing value (STUFE2-A2-GRC.md §7.4).
    if (typeof row.workaroundMaxDurationMinutes === "number") {
      bia.workaroundMaxDurationMinutes = row.workaroundMaxDurationMinutes;
    }
    const entry = at(row.processStepId);
    if (entry) entry.bia = bia;
  }

  // --- Documents (0450) ----------------------------------------------------
  const documentsByStep = new Map<string, GrcObjectRef[]>();
  for (const row of rows.documents ?? []) {
    const title = nonEmpty(row.title);
    if (!title) continue;
    const list = documentsByStep.get(row.processStepId) ?? [];
    list.push({ id: row.id, title });
    documentsByStep.set(row.processStepId, list);
  }
  for (const [stepId, list] of documentsByStep) {
    const entry = at(stepId);
    if (entry) entry.documents = list;
  }

  // --- Conformance per element (0451) --------------------------------------
  for (const row of rows.conformanceElements ?? []) {
    const matchKind = nonEmpty(row.matchKind);
    if (!matchKind || !MATCH_KINDS.has(matchKind as GrcActivityMatchKind)) {
      continue;
    }
    const conformance: Mutable<GrcConformanceElement> = {
      matchKind: matchKind as GrcActivityMatchKind,
    };
    if (typeof row.observedCases === "number") {
      conformance.observedCases = row.observedCases;
    }
    if (typeof row.reworkLoops === "number") {
      conformance.reworkLoops = row.reworkLoops;
    }
    // `meanDurationMinutes` and `isBottleneck` stay omitted — see
    // MISSING_TODAY: `process_event` carries no lifecycle.
    const entry = at(row.processStepId);
    if (entry) entry.conformance = conformance;
  }

  // --- Lanes (0444) --------------------------------------------------------
  //
  // The key is the BPMN element ID of the lane or pool; the diagram layer
  // looks it up by shape ID.
  const ratioByRole = new Map<string, LaneRatioRow>();
  for (const row of rows.laneRatios ?? []) {
    ratioByRole.set(row.roleId, row);
  }
  // [OP-010] Roles per lane, from `process_step.lane_step_id` ⋈ RACI.
  const rolesByLane = new Map<string, string[]>();
  for (const row of rows.laneRoles ?? []) {
    const list = rolesByLane.get(row.bpmnElementId) ?? [];
    list.push(row.roleId);
    rolesByLane.set(row.bpmnElementId, list);
  }
  const lanes = new Map<string, GrcLaneData>();
  for (const row of rows.lanes ?? []) {
    const elementId = nonEmpty(row.bpmnElementId);
    if (!elementId) continue;
    const lane: Mutable<GrcLaneData> = {};
    const name = nonEmpty(row.name);
    if (name) lane.name = name;
    const kind = nonEmpty(row.kind);
    if (kind === "lane" || kind === "pool") lane.kind = kind;
    const roleId = nonEmpty(row.roleId);
    const role = roleId ? roleById.get(roleId) : undefined;
    if (role) lane.role = role;
    const orgUnitId = nonEmpty(row.orgUnitId);
    const orgUnitName = nonEmpty(row.orgUnitName);
    if (orgUnitId && orgUnitName) {
      lane.orgUnit = { id: orgUnitId, title: orgUnitName };
    }
    const vendorId = nonEmpty(row.vendorId);
    const vendorName = nonEmpty(row.vendorName);
    if (vendorId && vendorName) {
      const vendor: Mutable<NonNullable<GrcLaneData["vendor"]>> = {
        id: vendorId,
        name: vendorName,
      };
      const riskClass = nonEmpty(row.vendorRiskClass);
      if (riskClass) vendor.riskClass = riskClass;
      lane.vendor = vendor;
    }
    if (row.isExternal === true) lane.isExternal = true;
    const thirdCountry = nonEmpty(row.thirdCountry);
    if (thirdCountry) lane.thirdCountry = thirdCountry.toUpperCase();

    const counts = roleId ? ratioByRole.get(roleId) : undefined;
    if (counts) {
      const training = ratio(
        counts.trainedCount,
        counts.memberCount,
        counts.hasMandatoryTraining,
      );
      if (training !== undefined) lane.trainingRatio = training;
      const ack = ratio(
        counts.acknowledgedCount,
        counts.memberCount,
        counts.hasMandatoryPolicy,
      );
      if (ack !== undefined) lane.acknowledgmentRatio = ack;
    }

    // [ARCTOS-FULL-2026-08-31 · OP-010] The breakdown per role.
    //
    // The lane's owning role comes first, then the roles working in it (RACI
    // on the assigned steps) — sorted by name, so that the same rows yield
    // the same set. A role the data set does not know is discarded instead of
    // being named by its UUID; the same rule as for RACI and SoD.
    const laneRoleIds = new Set<string>();
    if (roleId) laneRoleIds.add(roleId);
    for (const entry of rolesByLane.get(elementId) ?? []) {
      laneRoleIds.add(entry);
    }
    const qualification: GrcLaneQualification[] = [];
    for (const id of laneRoleIds) {
      const role = roleById.get(id);
      const counts = ratioByRole.get(id);
      // Without a member count there is nothing to break down: `0 of 0` is
      // not a gap, but no role with members.
      if (!role || !counts || counts.memberCount <= 0) continue;
      const entry: Mutable<GrcLaneQualification> = {
        role,
        memberCount: counts.memberCount,
        isLaneRole: id === roleId,
      };
      // The two counts stay omitted when the obligation does not exist at
      // all. Otherwise "0 of 12 trained" would read as a finding where in
      // truth no mandatory training exists (STUFE2-E-SCHEMA.md §3.1).
      if (counts.hasMandatoryTraining) entry.trainedCount = counts.trainedCount;
      if (counts.hasMandatoryPolicy) {
        entry.acknowledgedCount = counts.acknowledgedCount;
      }
      qualification.push(entry);
    }
    if (qualification.length > 0) {
      qualification.sort(
        (a, b) =>
          Number(b.isLaneRole) - Number(a.isLaneRole) ||
          a.role.name.localeCompare(b.role.name),
      );
      lane.qualification = qualification;
    }

    if (Object.keys(lane).length === 0) continue;
    lanes.set(elementId, lane);
  }

  const diagram: Mutable<NonNullable<GrcOverlayData["diagram"]>> = {
    processId: options.processId,
    asOf: options.computedAt,
  };
  if (options.processName !== undefined)
    diagram.processName = options.processName;
  if (options.versionId !== undefined) diagram.versionId = options.versionId;

  // --- SoD rules (0446) ----------------------------------------------------
  //
  // A rule whose two roles the data set does not know is omitted:
  // `computeSod` would find nothing with it anyway, and counting a rule
  // without nameable roles in the header would be a number without content.
  const sodRules: GrcSodRule[] = [];
  for (const row of rows.sodRules ?? []) {
    if (!roleById.has(row.roleAId) || !roleById.has(row.roleBId)) continue;
    const rule: Mutable<GrcSodRule> = {
      id: row.id,
      roleAId: row.roleAId,
      roleBId: row.roleBId,
      severity: sodSeverity(row.severity),
    };
    const rationale = nonEmpty(row.rationale);
    if (rationale) rule.rationale = rationale;
    const frameworkRef = nonEmpty(row.frameworkRef);
    if (frameworkRef) rule.frameworkRef = frameworkRef;
    sodRules.push(rule);
  }
  if (sodRules.length > 0) diagram.sodRules = sodRules;

  // --- Outage scenario (F6) ------------------------------------------------
  //
  // Comes from the query parameters, not from the database. The asset's name
  // is resolved from the rows already loaded, instead of querying it again
  // or outputting the ID as the name.
  if (options.outage) {
    const scenario: Mutable<GrcOutageScenario> = {
      assetId: options.outage.assetId,
    };
    const known = rows.assets.find(
      (row) => row.assetId === options.outage?.assetId,
    );
    const assetName =
      nonEmpty(options.outage.assetName) ?? nonEmpty(known?.name);
    if (assetName) scenario.assetName = assetName;
    if (typeof options.outage.elapsedMinutes === "number") {
      scenario.elapsedMinutes = options.outage.elapsedMinutes;
    }
    diagram.outage = scenario;
  }

  // --- Framework selection (F8) --------------------------------------------
  //
  // [ARCTOS-FULL-2026-08-31 · OP-016] Like the outage scenario, a selection,
  // not a stored fact — and as there: **no** selection means no field. A
  // default of "the first framework the process lists" would be convenient
  // and wrong; it would turn the accident of the sort order into an audit
  // statement.
  //
  // A code without a display name gets no substitute name here:
  // `summarizeFramework` itself falls back to the code
  // (`frameworkName ?? frameworkId`), and a name invented here would be the
  // same kind of claim that OP-015 removed elsewhere.
  if (options.framework) {
    const selection: Mutable<GrcFrameworkSelection> = {
      frameworkId: options.framework.frameworkId,
    };
    const name = nonEmpty(options.framework.frameworkName ?? null);
    if (name) selection.frameworkName = name;
    const refs = options.framework.requirementRefs;
    if (refs && refs.length > 0) selection.requirementRefs = [...refs];
    diagram.framework = selection;
  }

  // --- Observed transitions (F7/B4, OP-012) --------------------------------
  //
  // Node pairs, not edge identifiers — the endpoint does not parse BPMN and
  // would not know the edge ID (reasoning at `GrcObservedTransition`). A
  // probability without a value is omitted instead of falling to 0: "0 %"
  // would mean "this path is never taken", and that is something other than
  // "not computed".
  const transitions: GrcObservedTransition[] = [];
  for (const row of rows.transitions ?? []) {
    const transition: Mutable<GrcObservedTransition> = {
      fromElementId: row.fromElementId,
      toElementId: row.toElementId,
      frequency: row.frequency,
    };
    if (
      typeof row.probability === "number" &&
      Number.isFinite(row.probability)
    ) {
      transition.probability = row.probability;
    }
    transition.isModelled = row.isModelled;
    transitions.push(transition);
  }
  if (transitions.length > 0) diagram.transitions = transitions;

  // --- Conformance summary (the gatekeeper of F7) --------------------------
  const summaryRow = rows.conformanceSummary;
  if (summaryRow) {
    const summary: Mutable<GrcConformanceSummary> = {};
    // `coverageRatio` is the only value without which `conformanceGate`
    // refuses the heatmap — it is therefore only set when events were
    // actually counted.
    if (typeof summaryRow.coverageRatio === "number") {
      summary.coverageRatio = summaryRow.coverageRatio;
    }
    const unmapped = (summaryRow.unmappedActivities ?? []).filter(
      (name): name is string => typeof name === "string" && name.trim() !== "",
    );
    if (unmapped.length > 0) summary.unmappedActivities = unmapped;
    if (typeof summaryRow.totalTraces === "number") {
      summary.totalTraces = summaryRow.totalTraces;
    }
    if (typeof summaryRow.conformantTraces === "number") {
      summary.conformantTraces = summaryRow.conformantTraces;
    }
    // [ARCTOS-FULL-2026-08-31 · OP-014] The deviations the contract requires
    // as an edge pair. Only rows with BOTH element identifiers get through:
    // an edge with an unknown end could not be drawn, and half an arrow
    // would be worse than none.
    const deviations = (rows.conformanceDeviations ?? [])
      .map((row) => {
        const from = nonEmpty(row.fromElementId);
        const to = nonEmpty(row.toElementId);
        if (!from || !to || typeof row.frequency !== "number") return undefined;
        const edge: Mutable<
          NonNullable<GrcConformanceSummary["deviations"]>[number]
        > = {
          fromElementId: from,
          toElementId: to,
          frequency: row.frequency,
        };
        if (typeof row.share === "number") edge.share = row.share;
        return edge;
      })
      .filter((e): e is NonNullable<typeof e> => e !== undefined)
      // Deterministic order — see the header comment of
      // buildDiagramOverlay: same rows, same response.
      .sort(
        (a, b) =>
          b.frequency - a.frequency ||
          (a.fromElementId < b.fromElementId ? -1 : 1),
      );
    if (deviations.length > 0) summary.deviations = deviations;
    if (Object.keys(summary).length > 0) diagram.conformance = summary;
  }

  const payload: Mutable<GrcOverlayData> = {
    computedAt: options.computedAt,
    elements: Object.fromEntries(
      [...elements].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ) as GrcOverlayData["elements"],
    diagram,
  };
  if (lanes.size > 0) {
    payload.lanes = Object.fromEntries(
      [...lanes].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ) as GrcOverlayData["lanes"];
  }
  if (options.ttlSeconds !== undefined) payload.ttlSeconds = options.ttlSeconds;
  return payload;
}

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

function nonEmpty(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function numberOr(value: number | null | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
