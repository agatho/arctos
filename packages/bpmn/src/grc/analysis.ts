/**
 * The computational cores of the GRC functions — no DOM, no database, no time
 * zone.
 *
 * Deliberately separated from the drawing layer: the domain-sensitive points
 * (what "covered" means, when evidence is "overdue", what a call activity
 * inherits) should be testable on their own. Every function here is pure and
 * takes the reference point in time as an argument — a test that depends on
 * `Date.now()` is not a test.
 */

import type { BpmnShape } from "../draw/types";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import type {
  GrcControl,
  GrcElementData,
  GrcFinding,
  GrcFrameworkMapping,
  GrcFrameworkSelection,
  GrcIncident,
  GrcKri,
  GrcObservedTransition,
  GrcOverlayData,
  GrcRisk,
  GrcRopa,
  GrcWorkItem,
} from "./contract";
import { descendants, type GrcGraph } from "./graph";
import { formatPercent } from "./text";

/** From this residual score on, a risk counts as high (current traffic-light threshold). */
export const HIGH_RISK_SCORE = 15;
/** From this residual score on, a risk counts as medium. */
export const MEDIUM_RISK_SCORE = 9;

/* ------------------------------------------------------------------ *
 * F1 — Control coverage
 * ------------------------------------------------------------------ */

export type CoverageStage = "none" | "full" | "partial" | "uncovered";

export interface CoverageResult {
  readonly stage: CoverageStage;
  /** Covered share of the residual risk, 0…1; `undefined` without risks. */
  readonly ratio: number | undefined;
  readonly totalScore: number;
  readonly coveredScore: number;
  readonly riskCount: number;
  readonly controlCount: number;
  readonly effectiveControlCount: number;
  readonly keyControlCount: number;
  /** Risks without an *effective* control — the actual finding. */
  readonly uncoveredRisks: readonly GrcRisk[];
}

/**
 * Control coverage per step (plan §3.4/A2, F1).
 *
 * ```
 * coverage = Σ residualScore of the risks with ≥1 effective control
 *            ───────────────────────────────────────────────────────
 *            Σ residualScore of all risks at the step
 * ```
 *
 * Two decisions that the plan leaves open and that are deliberately made
 * here:
 *
 * - A risk *without* `controlIds` counts as uncontrolled. Anything else would
 *   read missing data as an all-clear.
 * - An uncontrolled risk with residual score ≥ {@link HIGH_RISK_SCORE} sets
 *   the stage to `uncovered`, even if the ratio looks good arithmetically.
 *   Otherwise exactly the finding for which one opens the diagram disappears
 *   behind the average of many small covered risks.
 */
export function computeCoverage(
  element: GrcElementData | undefined,
): CoverageResult {
  const risks = element?.risks ?? [];
  const controls = element?.controls ?? [];
  const effective = new Set(
    controls
      .filter((control) => control.effectiveness === "effective")
      .map((control) => control.id),
  );

  let totalScore = 0;
  let coveredScore = 0;
  const uncovered: GrcRisk[] = [];

  for (const risk of risks) {
    const score = Math.max(0, risk.residualScore);
    totalScore += score;
    const covered = (risk.controlIds ?? []).some((id) => effective.has(id));
    if (covered) {
      coveredScore += score;
    } else {
      uncovered.push(risk);
    }
  }

  const ratio = totalScore > 0 ? coveredScore / totalScore : undefined;
  const severeUncovered = uncovered.some(
    (risk) => risk.residualScore >= HIGH_RISK_SCORE,
  );

  let stage: CoverageStage;
  if (risks.length === 0) {
    stage = "none";
  } else if (severeUncovered) {
    stage = "uncovered";
  } else if (ratio === undefined) {
    // Risks without an assessment: the ratio cannot be computed, but the
    // statement "risk present, effectiveness unknown" still holds.
    stage = uncovered.length > 0 ? "partial" : "full";
  } else if (ratio >= 1) {
    stage = "full";
  } else if (ratio <= 0) {
    stage = "uncovered";
  } else {
    stage = "partial";
  }

  return {
    stage,
    ratio,
    totalScore,
    coveredScore,
    riskCount: risks.length,
    controlCount: controls.length,
    effectiveControlCount: effective.size,
    keyControlCount: controls.filter((control) => control.isKey === true)
      .length,
    uncoveredRisks: uncovered,
  };
}

/* ------------------------------------------------------------------ *
 * F2 — Risk profile and roll-up
 * ------------------------------------------------------------------ */

export interface RiskProfile {
  readonly count: number;
  readonly maxResidual: number;
  readonly sumResidual: number;
  /** `own` = on the element itself, `rolled-up` = inherited from children/target process. */
  readonly origin: "own" | "rolled-up" | "mixed";
  /** Where the inherited shares come from (for the description). */
  readonly inheritedFrom: readonly string[];
}

export function riskProfileOf(
  element: GrcElementData | undefined,
): RiskProfile {
  const risks = element?.risks ?? [];
  return {
    count: risks.length,
    maxResidual: risks.reduce(
      (max, risk) => Math.max(max, risk.residualScore),
      0,
    ),
    sumResidual: risks.reduce((sum, risk) => sum + risk.residualScore, 0),
    origin: "own",
    inheritedFrom: [],
  };
}

/**
 * Risk roll-up across SubProcess, Lane and CallActivity (F2, §3.4/A5).
 *
 * This is the statement a generic editor cannot make: a process that calls an
 * uncontrolled sub-process is itself not controlled. For containers the
 * aggregation runs over the geometrically contained elements, for call
 * activities over the server-supplied aggregate of the target process.
 */
export function rollupRisk(
  graph: GrcGraph,
  data: GrcOverlayData,
  shape: BpmnShape,
): RiskProfile {
  const own = riskProfileOf(data.elements[shape.id]);
  let count = own.count;
  let max = own.maxResidual;
  let sum = own.sumResidual;
  const inherited: string[] = [];

  for (const child of descendants(graph, shape.id)) {
    const profile = riskProfileOf(data.elements[child.id]);
    if (profile.count === 0) {
      continue;
    }
    count += profile.count;
    max = Math.max(max, profile.maxResidual);
    sum += profile.sumResidual;
    inherited.push(labelOf(child));
  }

  const called = data.elements[shape.id]?.calledProcess;
  if (called?.rollup) {
    count += called.rollup.riskCount;
    max = Math.max(max, called.rollup.maxResidualScore);
    sum += called.rollup.residualScoreSum;
    inherited.push(called.name);
  }

  const origin: RiskProfile["origin"] =
    inherited.length === 0 ? "own" : own.count === 0 ? "rolled-up" : "mixed";

  return {
    count,
    maxResidual: max,
    sumResidual: sum,
    origin,
    inheritedFrom: inherited,
  };
}

/** Traffic-light level of a residual score — the same thresholds as in the existing code. */
export function riskLevel(score: number): "low" | "medium" | "high" {
  if (score >= HIGH_RISK_SCORE) {
    return "high";
  }
  return score >= MEDIUM_RISK_SCORE ? "medium" : "low";
}

/* ------------------------------------------------------------------ *
 * F4 — Evidence due dates
 * ------------------------------------------------------------------ */

export type EvidenceStage = "fresh" | "due" | "overdue" | "never";

export interface EvidenceResult {
  readonly stage: EvidenceStage;
  /** Days until due; negative = overdue. */
  readonly daysUntilDue: number | undefined;
  /** Age of the most recent evidence in days. */
  readonly ageDays: number | undefined;
  readonly controlCount: number;
  /** Controls without any evidence. */
  readonly withoutEvidence: readonly GrcControl[];
  readonly worstControl: GrcControl | undefined;
}

/** Period from which evidence counts as "due soon" (§3.12/F4: 30 days). */
export const EVIDENCE_DUE_SOON_DAYS = 30;

/**
 * Evidence due status across all controls of a step (F4).
 *
 * The step is as fresh as its *oldest* evidence — the worst control
 * determines the stage. A control without any evidence beats any deadline
 * consideration: "never" is a stage of its own and not merely "very overdue".
 */
export function computeEvidence(
  element: GrcElementData | undefined,
  asOf: Date,
): EvidenceResult {
  const controls = element?.controls ?? [];
  if (controls.length === 0) {
    return {
      stage: "never",
      daysUntilDue: undefined,
      ageDays: undefined,
      controlCount: 0,
      withoutEvidence: [],
      worstControl: undefined,
    };
  }

  const withoutEvidence = controls.filter(
    (control) => !control.lastEvidenceAt && !control.lastTestedAt,
  );
  if (withoutEvidence.length > 0) {
    return {
      stage: "never",
      daysUntilDue: undefined,
      ageDays: undefined,
      controlCount: controls.length,
      withoutEvidence,
      worstControl: withoutEvidence[0],
    };
  }

  let worst: GrcControl | undefined;
  let worstDue: number | undefined;
  let oldestAge: number | undefined;

  for (const control of controls) {
    const evidenceAt = control.lastEvidenceAt ?? control.lastTestedAt;
    const age =
      evidenceAt === undefined ? undefined : daysBetween(evidenceAt, asOf);
    if (age !== undefined && (oldestAge === undefined || age > oldestAge)) {
      oldestAge = age;
    }
    const due =
      control.evidenceDueAt === undefined
        ? undefined
        : -daysBetween(control.evidenceDueAt, asOf);
    if (due !== undefined && (worstDue === undefined || due < worstDue)) {
      worstDue = due;
      worst = control;
    }
  }

  let stage: EvidenceStage;
  if (worstDue === undefined) {
    // Without a due date the age decides: older than one year counts as
    // overdue, which matches the usual annual control testing cycle.
    stage =
      oldestAge !== undefined && oldestAge > 365
        ? "overdue"
        : oldestAge !== undefined && oldestAge > 365 - EVIDENCE_DUE_SOON_DAYS
          ? "due"
          : "fresh";
  } else if (worstDue < 0) {
    stage = "overdue";
  } else if (worstDue <= EVIDENCE_DUE_SOON_DAYS) {
    stage = "due";
  } else {
    stage = "fresh";
  }

  return {
    stage,
    daysUntilDue: worstDue,
    ageDays: oldestAge,
    controlCount: controls.length,
    withoutEvidence: [],
    worstControl: worst ?? controls[0],
  };
}

/* ------------------------------------------------------------------ *
 * Findings (A3)
 * ------------------------------------------------------------------ */

export interface FindingResult {
  readonly open: number;
  readonly overdue: number;
  readonly dueSoon: number;
  readonly critical: number;
  readonly stage: "none" | "open" | "due" | "overdue";
  readonly items: readonly GrcFinding[];
}

/** Findings with due dates instead of a mere count (§3.4/A3). */
export const FINDING_DUE_SOON_DAYS = 14;

export function computeFindings(
  element: GrcElementData | undefined,
  asOf: Date,
): FindingResult {
  const items = (element?.findings ?? []).filter(
    (finding) => finding.status !== "closed",
  );
  let overdue = 0;
  let dueSoon = 0;
  for (const finding of items) {
    if (!finding.dueAt) {
      continue;
    }
    const days = -daysBetween(finding.dueAt, asOf);
    if (days < 0) {
      overdue += 1;
    } else if (days <= FINDING_DUE_SOON_DAYS) {
      dueSoon += 1;
    }
  }
  const critical = items.filter(
    (finding) => finding.severity === "critical",
  ).length;

  const stage: FindingResult["stage"] =
    items.length === 0
      ? "none"
      : overdue > 0
        ? "overdue"
        : dueSoon > 0
          ? "due"
          : "open";

  return { open: items.length, overdue, dueSoon, critical, stage, items };
}

/* ------------------------------------------------------------------ *
 * F7/B4 — Edge metrics from observed transitions (OP-012)
 * ------------------------------------------------------------------ */

/**
 * [ARCTOS-FULL-2026-08-31 · OP-012] Observed transitions, resolved onto the
 * connections of the scene.
 *
 * The endpoint supplies node pairs because it knows no edge identifiers
 * (reasoning at `GrcObservedTransition`). This function turns them into a
 * record keyed by **edge IDs** — the same shape that `GrcEdgeData` has, only
 * computed instead of supplied.
 *
 * **The case where a naive resolution would be wrong:** two connections
 * between the same two nodes (allowed in BPMN, e.g. a feedback loop over two
 * paths). Attributing the same frequency to both would double the number in
 * the picture; splitting it would be guesswork. Therefore: a pair that
 * matches **more than one** connection is not assigned at all. It stays in
 * `unresolved` and can be drawn as a ghost edge — visible, but not given a
 * wrong number.
 */
export interface TransitionResolution {
  /** Edge ID → observed transition. */
  readonly byEdge: ReadonlyMap<string, GrcObservedTransition>;
  /** Transitions without an unambiguous connection in the model. */
  readonly unresolved: readonly GrcObservedTransition[];
}

export function resolveTransitions(
  graph: GrcGraph,
  transitions: readonly GrcObservedTransition[],
): TransitionResolution {
  // Pair → all connections that connect it.
  const byPair = new Map<string, string[]>();
  for (const connection of graph.scene.connections) {
    const from = connection.source?.id;
    const to = connection.target?.id;
    if (from === undefined || to === undefined) continue;
    const key = `${from}\u0000${to}`;
    const list = byPair.get(key) ?? [];
    list.push(connection.id);
    byPair.set(key, list);
  }

  const byEdge = new Map<string, GrcObservedTransition>();
  const unresolved: GrcObservedTransition[] = [];
  for (const transition of transitions) {
    const candidates =
      byPair.get(
        `${transition.fromElementId}\u0000${transition.toElementId}`,
      ) ?? [];
    if (candidates.length === 1) {
      byEdge.set(candidates[0]!, transition);
    } else {
      unresolved.push(transition);
    }
  }
  return { byEdge, unresolved };
}

/* ------------------------------------------------------------------ *
 * F11 — Cost distribution per lane
 * ------------------------------------------------------------------ */

export interface LaneCostEntry {
  readonly laneId: string;
  /** Sum over the lane's activities, in the currency of the data set. */
  readonly cost: number;
  /** Share of the diagram's total cost, 0…1. */
  readonly share: number;
  /** Activities in this lane with a complete cost figure. */
  readonly activitiesWithCost: number;
  /** Activities in this lane in total. */
  readonly activities: number;
}

export interface LaneCostResult {
  readonly byLane: ReadonlyMap<string, LaneCostEntry>;
  readonly total: number;
  readonly currency: string | undefined;
  /** Activities in the whole diagram with a complete cost figure. */
  readonly withCost: number;
  /** Activities in the whole diagram that COULD carry a cost figure. */
  readonly activities: number;
  /** Share of activities with a cost figure, 0…1. */
  readonly coverage: number;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-006] Cost shares per lane (F11).
 *
 * **The source is `simulation_activity_param`, not `grc_cost_entry` — and
 * that is a measured decision.** `STUFE2-A2-GRC.md` §6 names
 * `grc_cost_entry`/`grc_time_entry` for the share bar. Both tables are
 * polymorphic (`entity_type`, `entity_id`) and are written by no path in the
 * whole product with `entity_type = 'process_step'`; the migrated and seeded
 * database holds zero rows. A layer over a table that nobody fills is a layer
 * that is always silent — the most expensive form of "built".
 * `simulation_activity_param`, by contrast, carries the figure, and the
 * gutter already shows it: so the bar cannot contradict the gutter below it.
 *
 * **Why both figures are needed.** An activity only counts if it carries
 * `costPerExecution` **and** `executions`. If the second is missing, the sum
 * would be a mixture of cost per run and total cost — two different
 * quantities under one name. Assuming `executions = 1` would be the same
 * invention, only less conspicuous.
 *
 * **`coverage` is mandatory, not an extra.** A share bar over activities half
 * of which carry no cost says "34 % of the known cost" and not "34 % of the
 * cost". Whoever does not say so produces exactly the number this audit
 * objects to elsewhere.
 */
export function computeLaneCosts(
  graph: GrcGraph,
  data: GrcOverlayData,
  laneOfShape: (id: string) => string | undefined,
): LaneCostResult {
  const byLane = new Map<
    string,
    { cost: number; withCost: number; activities: number }
  >();
  let total = 0;
  let withCost = 0;
  let activities = 0;
  let currency: string | undefined;

  for (const shape of graph.shapes.values()) {
    // Activities only: events and gateways carry no cost, and a frame would
    // be the sum of its children — counted twice.
    if (!isCostBearing(shape.type)) continue;
    const laneId = laneOfShape(shape.id);
    activities += 1;
    const bucket = byLane.get(laneId ?? "") ?? {
      cost: 0,
      withCost: 0,
      activities: 0,
    };
    bucket.activities += 1;

    const simulation = data.elements[shape.id]?.simulation;
    const perExecution = simulation?.costPerExecution;
    const executions = simulation?.executions;
    if (typeof perExecution === "number" && typeof executions === "number") {
      const cost = perExecution * executions;
      bucket.cost += cost;
      bucket.withCost += 1;
      total += cost;
      withCost += 1;
      currency ??= simulation?.currency;
    }
    if (laneId !== undefined) byLane.set(laneId, bucket);
  }

  const entries = new Map<string, LaneCostEntry>();
  for (const [laneId, bucket] of byLane) {
    entries.set(laneId, {
      laneId,
      cost: bucket.cost,
      // No total, no ratio. `0/0` is not a zero share.
      share: total > 0 ? bucket.cost / total : 0,
      activitiesWithCost: bucket.withCost,
      activities: bucket.activities,
    });
  }

  return {
    byLane: entries,
    total,
    currency,
    withCost,
    activities,
    coverage: activities === 0 ? 0 : withCost / activities,
  };
}

const COST_BEARING = new Set([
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
]);

function isCostBearing(type: string): boolean {
  return COST_BEARING.has(type);
}

/* ------------------------------------------------------------------ *
 * F14 — Incidents at the step
 * ------------------------------------------------------------------ */

export interface IncidentResult {
  /** Ongoing incidents. */
  readonly open: number;
  /** Incidents in total, including the closed ones. */
  readonly total: number;
  /** Most severe ongoing incident; without ongoing ones, the most severe of all. */
  readonly worst: GrcIncident | undefined;
  readonly dataBreaches: number;
  readonly stage: "none" | "closed" | "open" | "critical";
  readonly items: readonly GrcIncident[];
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-004] Incidents at a step (F14).
 *
 * **The one decision this function makes: a closed incident does not
 * disappear.** It changes stage (`closed`) and stays visible. An auditor who
 * wants to know where in this process something happened in recent months
 * would otherwise see nothing at exactly the steps where things were cleaned
 * up — and the cleaned-up step would look like one that was never affected.
 * The stage distinguishes the two, and so does the colour.
 *
 * The second decision is the ranking: a single **ongoing** critical incident
 * beats five closed ones. `worst` therefore reads among the ongoing ones
 * first.
 */
export function computeIncidents(
  element: GrcElementData | undefined,
): IncidentResult {
  const items = element?.incidents ?? [];
  if (items.length === 0) {
    return {
      open: 0,
      total: 0,
      worst: undefined,
      dataBreaches: 0,
      stage: "none",
      items: [],
    };
  }
  const open = items.filter((incident) => incident.isOpen);
  const rank = (incident: GrcIncident): number =>
    SEVERITY_RANK[incident.severity];
  const worstOf = (list: readonly GrcIncident[]): GrcIncident | undefined =>
    list.length === 0
      ? undefined
      : [...list].sort(
          (a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id),
        )[0];
  const worst = worstOf(open) ?? worstOf(items);
  const dataBreaches = items.filter(
    (incident) => incident.isDataBreach === true,
  ).length;

  const stage: IncidentResult["stage"] =
    open.length === 0
      ? "closed"
      : worst !== undefined && rank(worst) >= SEVERITY_RANK.high
        ? "critical"
        : "open";

  return {
    open: open.length,
    total: items.length,
    worst,
    dataBreaches,
    stage,
    items,
  };
}

const SEVERITY_RANK: Readonly<Record<GrcFinding["severity"], number>> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

/* ------------------------------------------------------------------ *
 * F15 — KRI threshold traffic light
 * ------------------------------------------------------------------ */

/**
 * Expected interval per measurement frequency, in days.
 *
 * `quarterly` = 91 instead of 90: a quarter is 91.3 days on average, and an
 * expectation set too tightly reports every punctual measurement as late.
 */
const KRI_INTERVAL_DAYS: Readonly<
  Record<NonNullable<GrcKri["frequency"]>, number>
> = {
  daily: 1,
  weekly: 7,
  monthly: 30,
  quarterly: 91,
};

/**
 * The multiple of the measurement interval from which a measurement counts
 * as stale.
 *
 * **Two, not one — and that is a decision, not caution.** One missed
 * interval is operational noise: the measurement date falls on a public
 * holiday, the import runs a day later. Two missed intervals are a gap, and
 * from then on the traffic light claims something about a period it has not
 * seen. The factor is stated here once and is reported (`describe`), so that
 * an auditor can recompute the rule instead of guessing it.
 */
export const KRI_STALE_FACTOR = 2;

export interface KriResult {
  readonly stage: "none" | "ok" | "unset" | "stale" | "warn" | "critical";
  /** The indicator that determines the stage. */
  readonly worst: GrcKri | undefined;
  readonly red: number;
  readonly yellow: number;
  /** Indicators without complete thresholds — traffic light without meaning. */
  readonly withoutThresholds: number;
  /** Indicators whose last measurement is too old. */
  readonly stale: number;
  /** Indicators without any measurement at all. */
  readonly neverMeasured: number;
  readonly items: readonly GrcKri[];
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-008] The threshold traffic light of a step
 * (F15).
 *
 * **The ranking is the domain statement of this function**, and it is not
 * the obvious one. Red beats everything — but a **stale** or threshold-less
 * indicator beats yellow and green. The reason: "yellow" is information, "I
 * have not known for eight months" is a finding about the control system
 * itself, and that weighs more than an indicator within the tolerance band.
 * A green dot on a step whose indicator nobody has measured for a year is the
 * most dangerous display in this whole layer.
 *
 * An indicator without a traffic light does **not** become green: `alert` is
 * missing exactly when the thresholds are incomplete (reasoning at the type).
 */
export function computeKri(
  element: GrcElementData | undefined,
  asOf: Date,
): KriResult {
  const items = element?.kris ?? [];
  if (items.length === 0) {
    return {
      stage: "none",
      worst: undefined,
      red: 0,
      yellow: 0,
      withoutThresholds: 0,
      stale: 0,
      neverMeasured: 0,
      items: [],
    };
  }

  let red = 0;
  let yellow = 0;
  let withoutThresholds = 0;
  let stale = 0;
  let neverMeasured = 0;
  let worstRed: GrcKri | undefined;
  let worstStale: GrcKri | undefined;
  let worstYellow: GrcKri | undefined;

  for (const kri of items) {
    if (kri.measuredAt === undefined) {
      neverMeasured += 1;
      worstStale ??= kri;
    } else if (isKriStale(kri, asOf)) {
      stale += 1;
      worstStale ??= kri;
    }
    if (kri.alert === undefined) {
      withoutThresholds += 1;
      worstStale ??= kri;
      continue;
    }
    if (kri.alert === "red") {
      red += 1;
      worstRed ??= kri;
    } else if (kri.alert === "yellow") {
      yellow += 1;
      worstYellow ??= kri;
    }
  }

  const unklar = withoutThresholds + stale + neverMeasured;
  const stage: KriResult["stage"] =
    red > 0
      ? "critical"
      : unklar > 0
        ? withoutThresholds > 0 && stale + neverMeasured === 0
          ? "unset"
          : "stale"
        : yellow > 0
          ? "warn"
          : "ok";

  return {
    stage,
    worst: worstRed ?? worstStale ?? worstYellow ?? items[0],
    red,
    yellow,
    withoutThresholds,
    stale,
    neverMeasured,
    items,
  };
}

/** Is the last measurement older than {@link KRI_STALE_FACTOR} measurement intervals? */
export function isKriStale(kri: GrcKri, asOf: Date): boolean {
  if (kri.measuredAt === undefined) return true;
  // Without a known measurement interval "too old" cannot be stated.
  // Choosing a default would mean inventing an expectation nobody agreed on.
  if (kri.frequency === undefined) return false;
  // `daysBetween` counts from the point in time to `asOf`, so it is positive
  // for a past measurement — that is exactly the age.
  const age = daysBetween(kri.measuredAt, asOf);
  // An unreadable date is not a state. Treating it as fresh would be the
  // all-clear this function must not give.
  if (!Number.isFinite(age)) return true;
  return age > KRI_INTERVAL_DAYS[kri.frequency] * KRI_STALE_FACTOR;
}

/* ------------------------------------------------------------------ *
 * F16 — Open measures with due dates
 * ------------------------------------------------------------------ */

export interface WorkItemResult {
  readonly open: number;
  readonly overdue: number;
  readonly dueSoon: number;
  /** Open measures without any deadline. */
  readonly withoutDueDate: number;
  /** Days until the next deadline; negative = overdue. */
  readonly daysUntilDue: number | undefined;
  readonly stage: "none" | "open" | "due" | "overdue";
  readonly items: readonly GrcWorkItem[];
}

/** The same advance warning as for findings — a deadline is a deadline. */
export const WORK_ITEM_DUE_SOON_DAYS = FINDING_DUE_SOON_DAYS;

/**
 * [ARCTOS-FULL-2026-08-31 · OP-005] Open measures at a step (F16).
 *
 * **`withoutDueDate` is the actual reason for this function.** An open
 * measure without a deadline is not a neutral case in an audit tool: it
 * appears in no due list, is hit by no reminder and looks green in every
 * traffic light. Leaving it out of the calculation would therefore be
 * convenient and wrong; counting it as "due" would be an invented deadline.
 * It is counted and named.
 *
 * Which states count as open is decided by the endpoint: only the open ones
 * arrive here. The drawing layer checks no status strings.
 */
export function computeWorkItems(
  element: GrcElementData | undefined,
  asOf: Date,
): WorkItemResult {
  const items = element?.workItems ?? [];
  if (items.length === 0) {
    return {
      open: 0,
      overdue: 0,
      dueSoon: 0,
      withoutDueDate: 0,
      daysUntilDue: undefined,
      stage: "none",
      items: [],
    };
  }
  let overdue = 0;
  let dueSoon = 0;
  let withoutDueDate = 0;
  let soonest: number | undefined;
  for (const item of items) {
    if (!item.dueAt) {
      withoutDueDate += 1;
      continue;
    }
    const days = -daysBetween(item.dueAt, asOf);
    if (!Number.isFinite(days)) {
      // An unreadable date is not a deadline. Treating it as "due today"
      // would be an invented number — it counts like a missing deadline.
      withoutDueDate += 1;
      continue;
    }
    if (soonest === undefined || days < soonest) soonest = days;
    if (days < 0) {
      overdue += 1;
    } else if (days <= WORK_ITEM_DUE_SOON_DAYS) {
      dueSoon += 1;
    }
  }

  const stage: WorkItemResult["stage"] =
    overdue > 0 ? "overdue" : dueSoon > 0 ? "due" : "open";

  return {
    open: items.length,
    overdue,
    dueSoon,
    withoutDueDate,
    daysUntilDue: soonest,
    stage,
    items,
  };
}

/* ------------------------------------------------------------------ *
 * F10 — Retention and deletion
 * ------------------------------------------------------------------ */

export type RetentionStage = "none" | "short" | "standard" | "long";

export interface RetentionResult {
  readonly stage: RetentionStage;
  readonly months: number | undefined;
  readonly basis: string | undefined;
  readonly specialCategory: boolean;
  readonly categories: readonly string[];
}

/** Threshold of the filter "deletion period < 12 months" from §3.12/F10. */
export const SHORT_RETENTION_MONTHS = 12;

export function computeRetention(ropa: GrcRopa | undefined): RetentionResult {
  const categories = (ropa?.dataCategories ?? []).map(
    (category) => category.title,
  );
  const specialCategory = (ropa?.dataCategories ?? []).some(
    (category) => category.isSpecialCategory === true,
  );
  const months = ropa?.retentionMonths;

  let stage: RetentionStage = "none";
  if (months !== undefined) {
    stage =
      months < SHORT_RETENTION_MONTHS
        ? "short"
        : months <= 120
          ? "standard"
          : "long";
  }

  return {
    stage,
    months,
    basis: ropa?.retentionBasis,
    specialCategory,
    categories,
  };
}

/** Personal-data level for the shape encoding of the "Data protection" view. */
export type PersonalDataStage = "none" | "personal" | "special";

export function personalDataStage(
  ropa: GrcRopa | undefined,
): PersonalDataStage {
  if (!ropa?.isProcessingActivity) {
    return "none";
  }
  return (ropa.dataCategories ?? []).some(
    (category) => category.isSpecialCategory === true,
  )
    ? "special"
    : "personal";
}

/* ------------------------------------------------------------------ *
 * F7 — Conformance
 * ------------------------------------------------------------------ */

export interface ConformanceGate {
  /** May the heatmap be drawn? */
  readonly available: boolean;
  readonly coverageRatio: number | undefined;
  readonly unmappedCount: number;
  /** The sentence that is *always* shown along with an active heatmap. */
  readonly note: string;
}

/**
 * Gatekeeper for the conformance heatmap (§3.8).
 *
 * Without a stated coverage ratio the feature is **not** delivered.
 * `process_event.activity` is a name, not a BPMN ID; without the mapping from
 * `process_event_activity_map` the heatmap would be silently wrong — and that
 * is worse than no heatmap.
 */
export function conformanceGate(
  data: GrcOverlayData,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): ConformanceGate {
  const summary = data.diagram?.conformance;
  const ratio = summary?.coverageRatio;
  const unmapped = summary?.unmappedActivities ?? [];

  if (ratio === undefined) {
    return {
      available: false,
      coverageRatio: undefined,
      unmappedCount: unmapped.length,
      note: text.t("grc.conformance.gate.unavailable"),
    };
  }

  const unmappedNote =
    unmapped.length > 0
      ? ` ${text.count("grc.conformance.gate.unmapped", unmapped.length, {
          list: unmapped.join(", "),
        })}`
      : "";
  return {
    available: true,
    coverageRatio: ratio,
    unmappedCount: unmapped.length,
    note: `${text.t("grc.conformance.gate.basis", {
      percent: formatPercent(ratio, text),
    })}${unmappedNote}`,
  };
}

/* ------------------------------------------------------------------ *
 * F8 — Framework coverage
 * ------------------------------------------------------------------ */

export interface FrameworkElementResult {
  readonly relevant: readonly GrcFrameworkMapping[];
  readonly covered: number;
  readonly partial: number;
  readonly gaps: number;
  readonly stage: "none" | "covered" | "partial" | "gap";
}

export function computeFrameworkElement(
  element: GrcElementData | undefined,
  selection: GrcFrameworkSelection | undefined,
): FrameworkElementResult {
  const all = element?.frameworks ?? [];
  const relevant = selection
    ? all.filter(
        (mapping) =>
          mapping.frameworkId === selection.frameworkId &&
          (selection.requirementRefs === undefined ||
            selection.requirementRefs.length === 0 ||
            selection.requirementRefs.some((ref) =>
              mapping.requirementRef.startsWith(ref),
            )),
      )
    : all;

  const covered = relevant.filter((m) => m.coverage === "covered").length;
  const partial = relevant.filter((m) => m.coverage === "partial").length;
  const gaps = relevant.filter((m) => m.coverage === "gap").length;

  const stage: FrameworkElementResult["stage"] =
    relevant.length === 0
      ? "none"
      : gaps > 0
        ? "gap"
        : partial > 0
          ? "partial"
          : "covered";

  return { relevant, covered, partial, gaps, stage };
}

export interface FrameworkSummary {
  readonly frameworkName: string;
  readonly requirements: number;
  readonly covered: number;
  readonly partial: number;
  readonly gaps: number;
  /** Share of fully covered requirements, 0…1. */
  readonly coverageRatio: number;
  readonly gapRequirements: readonly string[];
}

/**
 * Degree of coverage of the selected framework across the whole diagram (F8).
 *
 * Counting is per **requirement**, not per link: a requirement attached to
 * five steps is one requirement. It counts as covered if at least one link
 * reports `covered` and none reports `gap` — otherwise a gap would be
 * covered up by four fulfilled neighbours.
 */
export function summarizeFramework(
  data: GrcOverlayData,
  selection: GrcFrameworkSelection | undefined,
): FrameworkSummary | undefined {
  if (!selection) {
    return undefined;
  }
  const byRequirement = new Map<string, Set<GrcFrameworkMapping["coverage"]>>();
  for (const element of Object.values(data.elements)) {
    const result = computeFrameworkElement(element, selection);
    for (const mapping of result.relevant) {
      const set = byRequirement.get(mapping.requirementRef) ?? new Set();
      set.add(mapping.coverage);
      byRequirement.set(mapping.requirementRef, set);
    }
  }

  let covered = 0;
  let partial = 0;
  let gaps = 0;
  const gapRequirements: string[] = [];
  for (const [ref, states] of [...byRequirement.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (states.has("gap")) {
      gaps += 1;
      gapRequirements.push(ref);
    } else if (states.has("partial")) {
      partial += 1;
    } else {
      covered += 1;
    }
  }

  const requirements = byRequirement.size;
  return {
    frameworkName: selection.frameworkName ?? selection.frameworkId,
    requirements,
    covered,
    partial,
    gaps,
    coverageRatio: requirements === 0 ? 0 : covered / requirements,
    gapRequirements,
  };
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** Whole days between an ISO point in time and the reference point in time. */
export function daysBetween(iso: string, asOf: Date): number {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) {
    return Number.NaN;
  }
  return Math.floor((asOf.getTime() - then) / 86_400_000);
}

/** Reference point in time for all deadlines: `diagram.asOf`, otherwise `computedAt`. */
export function asOfDate(data: GrcOverlayData): Date {
  const raw = data.diagram?.asOf ?? data.computedAt;
  const parsed = Date.parse(raw);
  return new Date(Number.isFinite(parsed) ? parsed : 0);
}

function labelOf(shape: BpmnShape): string {
  const name = shape.businessObject.name;
  return typeof name === "string" && name !== "" ? name : shape.id;
}
