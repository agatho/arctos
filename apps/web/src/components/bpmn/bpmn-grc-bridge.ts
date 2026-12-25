/**
 * The bridge between today's API routes and the contract of the GRC diagram
 * layer (`packages/bpmn/src/grc/contract.ts`, described in
 * `/work/bpmn-plan/STUFE2-A2-GRC.md` §4.1).
 *
 * **Why this file exists at all.** The GRC layer deliberately has no database
 * access and knows neither Drizzle nor `fetch`; it expects a fully computed
 * data set `GrcOverlayData` — the payload of the endpoint planned in the plan
 * (§3.3.6), `GET /api/v1/processes/:id/diagram-overlay`. **This endpoint does
 * not exist today**, and creating it would mean changing an API route — which
 * is explicitly forbidden here. So this file assembles the same data set from
 * what the existing routes already deliver today:
 *
 * | Field in the contract | today's source | State |
 * |---|---|---|
 * | `elements[].risks` | `GET /processes/:id/risks` (via `useProcessStepRisks`) | complete, except `controlIds` |
 * | `elements[].controls` | `GET /processes/:id/control-coverage` | **counts only** — see below |
 * | `elements[].findings` | `GET /processes/:id/findings` | severity and status yes, `dueAt` no |
 * | `elements[].lineOfDefense` | `process.steps[].lineOfDefense` | complete |
 * | `elements[].calledProcess` | `GET /processes/:id/call-links` | without `rollup` |
 * | all other fields | — | empty, with a note of the need in `BRIDGE_LIMITS` |
 *
 * **The one honest limitation that must not be overlooked.**
 * `control-coverage` returns per activity only `controlCount` and
 * `effectiveCount`, not the controls themselves. `GrcControl`, however,
 * requires `id`, `title` and `effectiveness` per control. This bridge **does
 * not invent titles**: it creates placeholder controls with a stable ID that
 * is recognisable as such (`coverage:<elementId>:<n>`), an empty title and the
 * effectiveness that can be derived from the two counts. That way the coverage
 * traffic light (F1) computes correctly, and a panel that wants to list the
 * controls sees immediately that it has to load them separately. The clean
 * solution is the endpoint from §3.3.6 — noted here, not built.
 */

import type {
  GrcCalledProcess,
  GrcControl,
  GrcControlEffectiveness,
  GrcElementData,
  GrcFinding,
  GrcFindingSeverity,
  GrcLineOfDefense,
  GrcOverlayData,
  GrcRisk,
  // Subpath import via the exports entry `"./grc"`. It was missing
  // (STUFE2-A2-GRC.md §4.3, STUFE2-B2-EINBINDUNG.md §5.1) and forced this
  // file onto a relative path; both are done.
} from "@grc/bpmn/grc";

export type { GrcElementData, GrcOverlayData } from "@grc/bpmn/grc";

/* ------------------------------------------------------------------ *
 * Input shapes — exactly what today's routes deliver
 * ------------------------------------------------------------------ */

/** An entry from `useProcessStepRisks().stepRisks`. */
export interface StepRiskInput {
  readonly bpmnElementId?: string | null;
  readonly risks?: readonly {
    readonly riskId?: string | null;
    readonly riskTitle?: string | null;
    readonly riskScore?: number | null;
    readonly riskStatus?: string | null;
  }[];
}

/** An entry from `GET /processes/:id/control-coverage` → `data.activities`. */
export interface ControlCoverageInput {
  readonly bpmnElementId?: string | null;
  readonly controlCount?: number | null;
  readonly effectiveCount?: number | null;
}

/** A finding from `GET /processes/:id/findings`, plus its step reference. */
export interface FindingInput {
  readonly id?: string | null;
  readonly title?: string | null;
  readonly severity?: string | null;
  readonly status?: string | null;
  readonly process_step_id?: string | null;
  readonly processStepId?: string | null;
}

/** A step from `process.steps` — the bridge from `process_step_id` to the BPMN ID. */
export interface ProcessStepInput {
  readonly id?: string | null;
  readonly bpmnElementId?: string | null;
  readonly lineOfDefense?: string | null;
}

/** An entry from `GET /processes/:id/call-links`. */
export interface CallLinkInput {
  readonly bpmnElementId?: string | null;
  readonly calledProcessId?: string | null;
  readonly calledProcessName?: string | null;
}

export interface BuildOverlayDataInput {
  readonly stepRisks?: readonly StepRiskInput[];
  readonly controlCoverage?: readonly ControlCoverageInput[];
  readonly findings?: readonly FindingInput[];
  readonly steps?: readonly ProcessStepInput[];
  readonly callLinks?: readonly CallLinkInput[];
  /**
   * Reference time. Mandatory field in the contract: a display from cached
   * data must be able to state its as-of time. Passed as an argument, so
   * that no test depends on `Date.now()`.
   */
  readonly computedAt: string;
}

/* ------------------------------------------------------------------ *
 * What THIS route cannot do — and what only it cannot do
 * ------------------------------------------------------------------ */

/**
 * [ARCTOS-FULL-2026-08-31 · OP-160] **A second, outdated list stood here.**
 *
 * Up to this wave this file kept its own `MISSING_TODAY` with ten entries.
 * Eight of them were demonstrably wrong against the code — they claimed
 * missing tables and columns that have existed since migrations
 * `0444`–`0454`:
 *
 * | Claim of the old list | Reality |
 * |---|---|
 * | "There is no lane table (`process_lane`) and no SoD rule set (`sod_rule`)" | `0444_process_lane.sql`, `0446_sod_rule.sql` |
 * | "`process_step_raci` is missing" | `0447_process_step_raci.sql` |
 * | "`process_step.step_key` does not exist" | `0445_process_step_identity.sql`; `grc-overlay.ts` returns `stepKey` |
 * | "`finding.due_at` does not exist in the schema" | `grc-overlay.ts:856` returns `dueAt` |
 * | "`process_step_ropa`, `_bia`, `_document` are missing" | `0448`, `0449`, `0450` |
 * | "without `process_event_activity_map` no mapping rate" | `0451_process_event_activity_map.sql` |
 * | "Incidents and measures have no element reference" | `0454_element_level_links.sql` |
 * | "`/call-links` returns only name and ID" (no roll-up) | `grc-overlay.ts:988` computes the roll-up |
 *
 * The list was the state before stage E, and it had **no guard** — the
 * existing test only checked the list in `lib/grc-overlay.ts`. Two lists, one
 * of which ages unchecked, are worse than one incomplete list: whoever reads
 * the wrong one considers functions impossible that exist.
 *
 * **`lib/grc-overlay.ts` is authoritative.** It describes what the endpoint
 * `GET /api/v1/processes/:id/diagram-overlay` does not deliver — the statement
 * about the product. It is passed through here rather than rebuilt.
 */
export { MISSING_TODAY } from "@/lib/grc-overlay";

/**
 * What **this route** cannot do — and only this one.
 *
 * The difference from {@link MISSING_TODAY} is the reason for the limitation:
 * there it says what the *product* does not collect; here it says what the
 * four old routes do not deliver. Every row here disappears as soon as a call
 * site has been switched to the endpoint — none names a missing table,
 * because they all exist.
 *
 * Deliberately as evaluable data: `bpmn-engine-switch.test.ts` checks that no
 * row here claims a schema gap.
 */
export const BRIDGE_LIMITS: ReadonlyArray<{
  readonly field: string;
  readonly reason: string;
}> = [
  {
    field: "elements[].controls[].title",
    reason:
      "GET /control-coverage returns only controlCount and effectiveCount per activity, no control titles. The diagram-overlay endpoint returns them.",
  },
  {
    field: "elements[].risks[].controlIds",
    reason:
      "None of the four legacy routes returns the risk↔control link per step. The diagram-overlay endpoint computes it (grc-overlay.ts:836).",
  },
  {
    field: "elements[].findings[].dueAt",
    reason:
      "GET /findings returns severity and status, no due date. The diagram-overlay endpoint returns it (grc-overlay.ts:856).",
  },
  {
    field: "elements[].calledProcess.rollup",
    reason:
      "GET /call-links returns name and ID; the rollup of the called process is computed on the server and is only available from the diagram-overlay endpoint (grc-overlay.ts:988).",
  },
  {
    field:
      "lanes, edges, diagram.*, elements[].{raci,ropa,bia,documents,frameworks,conformance,stepKey,incidents,workItems}",
    reason:
      "None of the four legacy routes covers any of this — the data exists (migrations 0444–0454) and is returned by the diagram-overlay endpoint. This bridge therefore does not return these fields at all instead of claiming them empty.",
  },
];

/* ------------------------------------------------------------------ *
 * The mapping
 * ------------------------------------------------------------------ */

const OPEN_FINDING_STATUS = new Set(["open", "in_progress"]);
const CLOSED_FINDING_STATUS = new Set(["closed", "verified", "remediated"]);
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
 * Builds `GrcOverlayData` from today's response shapes.
 *
 * Pure: no network calls, no `Date.now()`, no random ordering. That makes the
 * mapping testable, and once the endpoint from §3.3.6 exists, this function
 * becomes its server-side implementation — it is deliberately not tied to
 * React.
 */
export function buildGrcOverlayData(
  input: BuildOverlayDataInput,
): GrcOverlayData {
  const elements = new Map<string, Mutable<GrcElementData>>();
  const at = (id: string): Mutable<GrcElementData> => {
    let entry = elements.get(id);
    if (!entry) {
      entry = {};
      elements.set(id, entry);
    }
    return entry;
  };

  // --- Risks --------------------------------------------------------------
  for (const step of input.stepRisks ?? []) {
    const id = nonEmpty(step.bpmnElementId);
    if (!id) continue;
    const risks: GrcRisk[] = [];
    for (const risk of step.risks ?? []) {
      const riskId = nonEmpty(risk.riskId);
      if (!riskId) continue;
      risks.push({
        id: riskId,
        title: nonEmpty(risk.riskTitle) ?? riskId,
        // The route's `riskScore` is the net score; the gross score is not
        // delivered and is therefore left out rather than equated with it.
        residualScore: numberOr(risk.riskScore, 0),
      });
    }
    if (risks.length > 0) at(id).risks = risks;
  }

  // --- Control coverage ---------------------------------------------------
  for (const coverage of input.controlCoverage ?? []) {
    const id = nonEmpty(coverage.bpmnElementId);
    if (!id) continue;
    const total = Math.max(0, numberOr(coverage.controlCount, 0));
    if (total === 0) continue;
    const effective = clamp(numberOr(coverage.effectiveCount, 0), 0, total);
    at(id).controls = placeholderControls(id, total, effective);
  }

  // --- Findings -----------------------------------------------------------
  const stepToElement = new Map<string, string>();
  for (const step of input.steps ?? []) {
    const stepId = nonEmpty(step.id);
    const elementId = nonEmpty(step.bpmnElementId);
    if (stepId && elementId) stepToElement.set(stepId, elementId);
  }
  const findingsByElement = new Map<string, GrcFinding[]>();
  for (const finding of input.findings ?? []) {
    const stepId =
      nonEmpty(finding.process_step_id) ?? nonEmpty(finding.processStepId);
    if (!stepId) continue;
    const elementId = stepToElement.get(stepId);
    if (!elementId) continue;
    const id = nonEmpty(finding.id);
    if (!id) continue;
    const list = findingsByElement.get(elementId) ?? [];
    list.push({
      id,
      title: nonEmpty(finding.title) ?? id,
      severity: toSeverity(finding.severity),
      status: toFindingStatus(finding.status),
    });
    findingsByElement.set(elementId, list);
  }
  for (const [elementId, list] of findingsByElement) {
    at(elementId).findings = list;
  }

  // --- Line of Defense ----------------------------------------------------
  for (const step of input.steps ?? []) {
    const id = nonEmpty(step.bpmnElementId);
    const lod = nonEmpty(step.lineOfDefense);
    if (!id || !lod) continue;
    if (LOD_VALUES.has(lod as GrcLineOfDefense)) {
      at(id).lineOfDefense = lod as GrcLineOfDefense;
    }
  }

  // --- Call Activity ------------------------------------------------------
  for (const link of input.callLinks ?? []) {
    const id = nonEmpty(link.bpmnElementId);
    const processId = nonEmpty(link.calledProcessId);
    if (!id || !processId) continue;
    const called: GrcCalledProcess = {
      processId,
      name: nonEmpty(link.calledProcessName) ?? processId,
    };
    at(id).calledProcess = called;
  }

  return {
    computedAt: input.computedAt,
    elements: Object.fromEntries(elements) as GrcOverlayData["elements"],
  };
}

/**
 * Placeholder controls from bare counts.
 *
 * `effectiveness` is the only attribute that really follows from
 * `controlCount`/`effectiveCount`. The title stays empty — an invented title
 * ("Control 1") would be worse in an audit tool than a visible gap. The ID
 * carries the prefix `coverage:`, so that every place that passes it on can
 * tell from it that it is not a `control.id`.
 */
function placeholderControls(
  elementId: string,
  total: number,
  effective: number,
): GrcControl[] {
  const out: GrcControl[] = [];
  for (let index = 0; index < total; index += 1) {
    const effectiveness: GrcControlEffectiveness =
      index < effective ? "effective" : "untested";
    out.push({
      id: `coverage:${elementId}:${String(index)}`,
      title: "",
      effectiveness,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function nonEmpty(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function numberOr(value: number | null | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toSeverity(value: string | null | undefined): GrcFindingSeverity {
  const normalized = nonEmpty(value)?.toLowerCase();
  return normalized && SEVERITIES.has(normalized as GrcFindingSeverity)
    ? (normalized as GrcFindingSeverity)
    : "medium";
}

/**
 * The contract knows three states, the route more (`verified`, `remediated`).
 * Everything the page today counts as "not open" becomes `closed`; anything
 * unknown stays `open`, because an overlooked finding is costlier than one
 * shown too many.
 */
function toFindingStatus(
  value: string | null | undefined,
): GrcFinding["status"] {
  const normalized = nonEmpty(value)?.toLowerCase();
  if (!normalized) return "open";
  if (CLOSED_FINDING_STATUS.has(normalized)) return "closed";
  if (OPEN_FINDING_STATUS.has(normalized)) {
    return normalized as GrcFinding["status"];
  }
  return "open";
}
