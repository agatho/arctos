/**
 * F6 — Outage and dependency simulation (Plan §3.10).
 *
 * The function that a generic BPMN editor cannot build because it lacks the
 * asset and continuity data:
 *
 * > "Application SAP FI fails" → all steps with `process_step_asset` on this
 * > asset are **affected**; all downstream steps are **blocked** unless they
 * > have a documented workaround; at the top is the aggregated impact
 * > including the MTPD breaking point.
 *
 * The traversal runs on the scene — no backend needed.
 */

import type { BpmnShape } from "../draw/types";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import type { GrcBia, GrcOverlayData } from "./contract";
import { type GrcGraph } from "./graph";

export type OutageState = "affected" | "blocked" | "workaround" | "unaffected";

export interface OutageStep {
  readonly elementId: string;
  readonly elementName: string;
  readonly state: OutageState;
  readonly bia: GrcBia | undefined;
  /** For `workaround`: how long it holds. */
  readonly workaroundMinutes: number | undefined;
  readonly describe: string;
}

export interface OutageResult {
  readonly assetId: string;
  readonly assetName: string;
  readonly steps: ReadonlyMap<string, OutageStep>;
  readonly affectedCount: number;
  readonly blockedCount: number;
  readonly workaroundCount: number;
  readonly totalSteps: number;
  /**
   * Shortest MTPD among the failed steps — the breaking point of the
   * process. According to §3.10 the MTPD of the process is the minimum over
   * its critical steps; here it is computed instead of estimated.
   */
  readonly mtpdMinutes: number | undefined;
  readonly mtpdElementId: string | undefined;
  /** Outage time already elapsed, from the scenario. */
  readonly elapsedMinutes: number | undefined;
  /** Minutes until the breaking point; negative = already exceeded. */
  readonly minutesToBreach: number | undefined;
  /** The sentence for the header above the diagram. */
  readonly summary: string;
}

/**
 * Whether a step has a reliable workaround.
 *
 * "Documented" means: there is a text. A duration of 0 minutes explicitly
 * does not count — a fallback procedure that bridges no time is not one.
 */
function hasWorkaround(bia: GrcBia | undefined): boolean {
  if (!bia?.workaround) {
    return false;
  }
  return (
    bia.workaroundMaxDurationMinutes === undefined ||
    bia.workaroundMaxDurationMinutes > 0
  );
}

export function simulateOutage(
  graph: GrcGraph,
  data: GrcOverlayData,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): OutageResult | undefined {
  const scenario = data.diagram?.outage;
  if (!scenario) {
    return undefined;
  }

  const shapes = [...graph.shapes.values()].filter(
    (shape) => shape.type !== "bpmn:Lane" && shape.type !== "bpmn:Participant",
  );

  const affected = new Set<string>();
  for (const shape of shapes) {
    const assets = data.elements[shape.id]?.assets ?? [];
    if (assets.some((asset) => asset.id === scenario.assetId)) {
      affected.add(shape.id);
    }
  }

  // Propagation: from every affected step along the flows. A step with a
  // documented workaround does not count as blocked and stops the
  // propagation — it can continue the flow. That is the decisive model
  // assumption of this simulation and is therefore named explicitly here.
  const blocked = new Set<string>();
  const workaround = new Set<string>();
  const queue = [...affected];
  const seen = new Set<string>(affected);

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      continue;
    }
    for (const connection of graph.outgoing.get(current) ?? []) {
      const target = connection.target;
      if (!target || seen.has(target.id) || affected.has(target.id)) {
        continue;
      }
      seen.add(target.id);
      const bia = data.elements[target.id]?.bia;
      if (hasWorkaround(bia)) {
        workaround.add(target.id);
        continue;
      }
      blocked.add(target.id);
      queue.push(target.id);
    }
  }

  const steps = new Map<string, OutageStep>();
  let mtpd: number | undefined;
  let mtpdElementId: string | undefined;

  for (const shape of shapes) {
    const bia = data.elements[shape.id]?.bia;
    const state: OutageState = affected.has(shape.id)
      ? "affected"
      : blocked.has(shape.id)
        ? "blocked"
        : workaround.has(shape.id)
          ? "workaround"
          : "unaffected";

    if (
      (state === "affected" || state === "blocked") &&
      bia?.mtpdMinutes !== undefined &&
      (mtpd === undefined || bia.mtpdMinutes < mtpd)
    ) {
      mtpd = bia.mtpdMinutes;
      mtpdElementId = shape.id;
    }

    if (state !== "unaffected") {
      steps.set(shape.id, {
        elementId: shape.id,
        elementName: nameOf(shape),
        state,
        bia,
        workaroundMinutes: bia?.workaroundMaxDurationMinutes,
        describe: describeStep(
          nameOf(shape),
          state,
          bia,
          scenario.assetName,
          text,
        ),
      });
    }
  }

  const elapsed = scenario.elapsedMinutes;
  const minutesToBreach =
    mtpd === undefined || elapsed === undefined ? undefined : mtpd - elapsed;

  const assetName = scenario.assetName ?? scenario.assetId;
  const affectedTotal = affected.size + blocked.size;

  const summaryParts = [
    text.t("grc.outage.summary.head", {
      asset: assetName,
      affected: affectedTotal,
      total: shapes.length,
      direct: affected.size,
      blocked: blocked.size,
    }),
  ];
  if (workaround.size > 0) {
    summaryParts.push(
      text.t("grc.outage.summary.workaround", { n: workaround.size }),
    );
  }
  if (mtpd !== undefined) {
    const formatted = formatMinutes(mtpd, text);
    summaryParts.push(
      minutesToBreach === undefined
        ? text.t("grc.outage.summary.shortestMtpd", { mtpd: formatted })
        : minutesToBreach >= 0
          ? text.t("grc.outage.summary.breachIn", {
              mtpd: formatted,
              remaining: formatMinutes(minutesToBreach, text),
            })
          : text.t("grc.outage.summary.breached", {
              mtpd: formatted,
              overdue: formatMinutes(-minutesToBreach, text),
            }),
    );
  } else {
    summaryParts.push(text.t("grc.outage.summary.noMtpd"));
  }

  return {
    assetId: scenario.assetId,
    assetName,
    steps,
    affectedCount: affected.size,
    blockedCount: blocked.size,
    workaroundCount: workaround.size,
    totalSteps: shapes.length,
    mtpdMinutes: mtpd,
    mtpdElementId,
    elapsedMinutes: elapsed,
    minutesToBreach,
    summary: `${summaryParts.join(", ")}.`,
  };
}

/**
 * Minutes into a readable duration.
 *
 * [OP-546] The structure ("2 h 15 min", at most two units, no fractions) is
 * the same in every language; only the unit symbols come from the catalogue
 * (`grc.duration.unit.*`: `min`, `h`, and `d` in English / `T` in German).
 */
export function formatMinutes(
  minutes: number,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const min = text.t("grc.duration.unit.minutes");
  const h = text.t("grc.duration.unit.hours");
  const d = text.t("grc.duration.unit.days");
  const total = Math.round(minutes);
  if (total < 60) {
    return `${String(total)} ${min}`;
  }
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours < 24) {
    return rest === 0
      ? `${String(hours)} ${h}`
      : `${String(hours)} ${h} ${String(rest)} ${min}`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0
    ? `${String(days)} ${d}`
    : `${String(days)} ${d} ${String(restHours)} ${h}`;
}

function describeStep(
  name: string,
  state: OutageState,
  bia: GrcBia | undefined,
  assetName: string | undefined,
  text: BpmnText,
): string {
  switch (state) {
    case "affected":
      return `${text.t("grc.outage.step.affected")}${
        assetName ? ` (${assetName})` : ""
      }${bia?.mtpdMinutes !== undefined ? `, MTPD ${formatMinutes(bia.mtpdMinutes, text)}` : ""}.`;
    case "blocked":
      return text.t("grc.outage.step.blocked", { name });
    case "workaround":
      return `${text.t("grc.outage.step.workaround")}${
        bia?.workaroundMaxDurationMinutes !== undefined
          ? `, ${text.t("grc.outage.step.workaroundLasts", {
              duration: formatMinutes(bia.workaroundMaxDurationMinutes, text),
            })}`
          : ""
      }: ${bia?.workaround ?? ""}`.trim();
    default:
      return text.t("grc.outage.step.unaffected");
  }
}

function nameOf(shape: BpmnShape): string {
  const name = shape.businessObject.name;
  return typeof name === "string" && name !== "" ? name : shape.id;
}
