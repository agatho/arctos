// Cron Job: Process Mining Conformance
//
// For every process_event_log row that has status='imported' (i.e. ingested
// but not yet analyzed), compute a conformance score: percentage of unique
// case traces (case_id-ordered activity sequences) whose every activity
// matches at least one BPMN process_step name in the linked process.
//
// Also identifies:
//   - fitness gaps: activities in the log that have no matching process_step
//   - deviation edges: observed transitions the model does not connect
//   - bottlenecks: activities with the highest median wait time before them
//   - rework loops: activities that appear ≥2× in a single case trace
//
// Writes the result into process_conformance_result and marks the event log
// as 'analyzed'. Idempotent — re-runs replace prior result for the same log.
//
// [ARCTOS-FULL-2026-08-31 · OP-014] The notion of conformance has become
// narrower in the process, and that is intentional: until now "conformant"
// meant that every activity hits ONE modelled step — the ORDER was not
// checked. A trace that skips step 2 (1 → 3) therefore counted as fully
// conformant. As soon as the job reports deviations as edge pairs, that
// would be a contradiction in the same display: "100 % conformant" above a
// list of deviations. Measured against the test fixture (3 traces: 1→3,
// 1→2→3, 1→X→3), the rate drops from 66.67 % to 33.33 % — the second figure
// is the one an auditor means.

import {
  db,
  processEventLog,
  processConformanceResult,
  processEventTransitionMap,
  processStep,
} from "@grc/db";
import { eq, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

interface ConformanceResult {
  processed: number;
  analyzed: number;
  errors: number;
}

// ────────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 · OP-014] The evaluation, extracted.
//
// It stood as a loop in the middle of the database pass, which meant the
// statement this job makes — the conformance rate — could only be checked
// against a populated database. For a figure that appears in an audit
// report that is too little: it is pure calculation on two lists and as
// such belongs in a testable form. The database part now calls it; it
// still reads what it read before.
//
// The notion of conformance became NARROWER with OP-014. Previously
// "conformant" meant that every activity hits ONE modelled step — the
// order was not checked, so a trace 1 → 3 counted as fully conformant.
// As soon as the job reports deviations as edge pairs, that would be a
// contradiction in the same display: "100 % conformant" above a list of
// deviations.
// ────────────────────────────────────────────────────────────────────

/** A modelled step, as `process_step` records it. */
export interface ModelledStep {
  name: string | null;
  bpmnElementId: string | null;
  sequenceOrder: number | null;
}

/** An observed trace: activity names in chronological order. */
export interface ObservedTrace {
  case_id: string;
  activities: string[];
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-012] An observed transition as a node pair.
 *
 * `probability` is an OBSERVED rate: this transition divided by all
 * observed transitions out of the same node. It does NOT say with what
 * probability a gateway chooses a branch — a branch never observed does not
 * appear in this calculation at all. The difference is stated in the column
 * comment and here, because otherwise it gets lost by the second reader at
 * the latest.
 */
export interface ObservedTransition {
  fromElementId: string;
  toElementId: string;
  frequency: number;
  probability: number;
  /** Whether the model connects the two nodes directly. */
  isModelled: boolean;
}

export interface TraceAnalysis {
  totalTraces: number;
  conformantTraces: number;
  /** Conformant in percent, to two decimal places. */
  score: number;
  observedEvents: number;
  fitnessGaps: Array<{
    activity: string;
    type: "unexpected";
    frequency: number;
    percentage: number;
  }>;
  deviationEdges: Array<{
    fromElementId: string;
    toElementId: string;
    frequency: number;
    share: number;
  }>;
  reworkLoops: Array<{ activity: string; repeatOccurrences: number }>;
  /** [OP-012] All observed transitions, modelled and deviating. */
  transitions: ObservedTransition[];
}

export function analyseTraces(
  steps: ModelledStep[],
  traces: ObservedTrace[],
): TraceAnalysis {
  const stepNames = new Set(
    steps.map((s) => (s.name ?? "").toLowerCase()).filter(Boolean),
  );
  /** Activity name (lower case) → BPMN element ID, for edge pairs. */
  const elementOfActivity = new Map<string, string>();
  /** Activity name (lower case) → sequence_order. */
  const orderOfActivity = new Map<string, number>();
  for (const s of steps) {
    const key = (s.name ?? "").toLowerCase();
    if (!key) continue;
    if (s.bpmnElementId) elementOfActivity.set(key, s.bpmnElementId);
    if (typeof s.sequenceOrder === "number") {
      orderOfActivity.set(key, s.sequenceOrder);
    }
  }

  let conformantTraces = 0;
  let observedEvents = 0;
  const fitnessGapCount = new Map<string, number>();
  const reworkCount = new Map<string, number>();
  /** Observed transitions the model does not know: `from\tto`. */
  const deviationCount = new Map<string, number>();
  // [ARCTOS-FULL-2026-08-31 · OP-012] ALL observed transitions, including the
  // model-conformant ones. The deviation counter above only carries those the
  // model does not connect — the edge metric needs the others as well,
  // otherwise every edge that was adhered to would have a frequency of zero.
  const transitionCount = new Map<string, number>();
  const modelledTransition = new Set<string>();

  for (const trace of traces) {
    let conformant = true;
    const seenInTrace = new Set<string>();
    let vorher: string | null = null;
    for (const act of trace.activities) {
      const a = (act ?? "").toLowerCase();
      observedEvents += 1;
      if (!stepNames.has(a)) {
        conformant = false;
        fitnessGapCount.set(act, (fitnessGapCount.get(act) ?? 0) + 1);
      }
      if (seenInTrace.has(a)) {
        reworkCount.set(act, (reworkCount.get(act) ?? 0) + 1);
      }
      // Deviating transition: both ends are modelled steps with a
      // BPMN ID, but the model does not place them directly one after the
      // other. Only then is there an edge pair that can be drawn in the
      // diagram; if one end is not modelled at all, that is a fitness gap
      // and not an edge.
      if (vorher !== null && vorher !== a) {
        const von = elementOfActivity.get(vorher);
        const nach = elementOfActivity.get(a);
        const ovVon = orderOfActivity.get(vorher);
        const ovNach = orderOfActivity.get(a);
        if (von && nach && ovVon !== undefined && ovNach !== undefined) {
          const key = `${von}\t${nach}`;
          // [OP-012] Every transition between two modelled nodes counts —
          // the question "modelled or not" only decides how it is
          // drawn, not whether it was observed.
          transitionCount.set(key, (transitionCount.get(key) ?? 0) + 1);
          if (ovNach === ovVon + 1) {
            modelledTransition.add(key);
          } else {
            deviationCount.set(key, (deviationCount.get(key) ?? 0) + 1);
            conformant = false;
          }
        }
      }
      seenInTrace.add(a);
      vorher = a;
    }
    if (conformant) conformantTraces += 1;
  }

  const totalTraces = traces.length;
  const score =
    totalTraces === 0
      ? 0
      : Math.round((conformantTraces / totalTraces) * 10000) / 100;

  // [OP-014] Previously `{ activity, count }` — a shape that the canonical
  // type `FitnessGap` in `@grc/shared` (`{activity, type, frequency,
  // percentage}`) does not know. Because the column is `jsonb`, the compiler
  // noticed nothing; the mining page instead put its own, divergent
  // `FitnessGap` interface alongside in order to translate. Now the producer
  // writes the declared shape.
  const fitnessGaps = Array.from(fitnessGapCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([activity, frequency]) => ({
      activity,
      type: "unexpected" as const,
      frequency,
      percentage:
        observedEvents === 0
          ? 0
          : Math.round((frequency / observedEvents) * 10000) / 100,
    }));

  // [OP-014] The edge pairs on which `GrcConformanceSummary.deviations`
  // failed until now: `fitness_gaps` lists nodes, the contract requires
  // `fromElementId`/`toElementId`. Making a pair out of a node would have
  // been guesswork — which is why the pair is captured here, where the trace
  // is still available, instead of being reconstructed later.
  const beobachteteUebergaenge = Array.from(deviationCount.values()).reduce(
    (a, b) => a + b,
    0,
  );
  const deviationEdges = Array.from(deviationCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50)
    .map(([key, frequency]) => {
      const [fromElementId, toElementId] = key.split("\t");
      return {
        fromElementId: fromElementId!,
        toElementId: toElementId!,
        frequency,
        share:
          beobachteteUebergaenge === 0
            ? 0
            : Math.round((frequency / beobachteteUebergaenge) * 10000) / 10000,
      };
    });

  // [ARCTOS-FULL-2026-08-31 · OP-012] The branching rate per source node.
  //
  // The denominator is the sum of the observed transitions OUT OF THIS NODE,
  // not the number of traces and not the number of modelled branches. Either
  // would be a different quantity: computed over the traces, the sum over
  // all branches would not be 1 as soon as a case passes through the node
  // twice; computed over the modelled branches, a branch never observed
  // would be assigned a probability of 0, although nothing is known about
  // it. The rate says: of everything observed here, this much went
  // there.
  const abgang = new Map<string, number>();
  for (const [key, count] of transitionCount) {
    const von = key.split("\t")[0] ?? "";
    abgang.set(von, (abgang.get(von) ?? 0) + count);
  }
  const transitions: ObservedTransition[] = Array.from(
    transitionCount.entries(),
  )
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, frequency]) => {
      const [fromElementId, toElementId] = key.split("\t");
      const gesamt = abgang.get(fromElementId ?? "") ?? 0;
      return {
        fromElementId: fromElementId!,
        toElementId: toElementId!,
        frequency,
        probability:
          gesamt === 0 ? 0 : Math.round((frequency / gesamt) * 100000) / 100000,
        isModelled: modelledTransition.has(key),
      };
    });

  const reworkLoops = Array.from(reworkCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([activity, count]) => ({ activity, repeatOccurrences: count }));

  return {
    totalTraces,
    conformantTraces,
    score,
    observedEvents,
    fitnessGaps,
    deviationEdges,
    reworkLoops,
    transitions,
  };
}

export const processMiningConformance = withCronInstrumentation(
  "process-mining-conformance",
  async (): Promise<ConformanceResult> => {
    const logs = await db
      .select({
        id: processEventLog.id,
        orgId: processEventLog.orgId,
        processId: processEventLog.processId,
      })
      .from(processEventLog)
      .where(eq(processEventLog.status, "imported"));

    let analyzed = 0;
    let errors = 0;

    for (const log of logs) {
      try {
        if (!log.processId) {
          await db
            .update(processEventLog)
            .set({ status: "skipped_no_process" })
            .where(eq(processEventLog.id, log.id));
          continue;
        }

        // [ARCTOS-FULL-2026-08-31 · OP-014] In addition to the set of names,
        // the modelled ORDER is now read. `process_step` is the only process
        // flow description this job has: a chain per process ordered by
        // `sequence_order`. Two steps count as connected in the model when
        // their `sequence_order` values are directly consecutive. This is no
        // BPMN evaluation — gateways appear in this table as ordinary
        // steps — and the comment stands here so that nobody reads more
        // into it than is there.
        const steps = await db
          .select({
            name: processStep.name,
            bpmnElementId: processStep.bpmnElementId,
            sequenceOrder: processStep.sequenceOrder,
          })
          .from(processStep)
          .where(eq(processStep.processId, log.processId));

        // Traces by `case_id`, activities in chronological order.
        const traceRows = (await db.execute(sql`
        SELECT case_id, array_agg(activity ORDER BY "timestamp") AS activities
        FROM process_event
        WHERE event_log_id = ${log.id}
        GROUP BY case_id
      `)) as unknown as ObservedTrace[];

        const analyse = analyseTraces(steps, traceRows);
        const {
          totalTraces: total,
          conformantTraces,
          score,
          fitnessGaps,
          deviationEdges,
          reworkLoops,
          transitions,
        } = analyse;

        const bottlenecks = (await db.execute(sql`
        WITH ordered AS (
          SELECT case_id, activity, "timestamp",
                 LAG("timestamp") OVER (PARTITION BY case_id ORDER BY "timestamp") AS prev_ts
          FROM process_event
          WHERE event_log_id = ${log.id}
        )
        SELECT activity,
               COUNT(*)::int AS occurrences,
               EXTRACT(EPOCH FROM percentile_cont(0.5)
                 WITHIN GROUP (ORDER BY ("timestamp" - prev_ts)))::int AS median_wait_seconds
        FROM ordered
        WHERE prev_ts IS NOT NULL
        GROUP BY activity
        ORDER BY median_wait_seconds DESC NULLS LAST
        LIMIT 10
      `)) as Array<{
          activity: string;
          occurrences: number;
          median_wait_seconds: number;
        }>;

        // Upsert the conformance result
        await db.transaction(async (tx) => {
          await tx
            .delete(processConformanceResult)
            .where(eq(processConformanceResult.eventLogId, log.id));
          await tx.insert(processConformanceResult).values({
            eventLogId: log.id,
            orgId: log.orgId,
            processId: log.processId,
            conformanceScore: String(score),
            totalTraces: total,
            conformantTraces,
            fitnessGaps,
            deviationEdges,
            precisionIssues: [],
            reworkLoops,
            bottlenecks: bottlenecks as any,
          });
          // [ARCTOS-FULL-2026-08-31 · OP-012] The transition mapping. It
          // is in the same transaction as the analysis result: both
          // describe the same run, and an edge frequency without the
          // conformance figure next to it (or vice versa) would be a state
          // that nobody produced.
          //
          // Delete first, then write — as with the result. The unique
          // index `petm_log_pair_uniq` additionally ensures that a pair
          // occurs exactly once per log; without it a second run would
          // double every frequency, should the deletion ever fail.
          await tx
            .delete(processEventTransitionMap)
            .where(eq(processEventTransitionMap.eventLogId, log.id));
          if (transitions.length > 0) {
            await tx.insert(processEventTransitionMap).values(
              transitions.map((transition) => ({
                orgId: log.orgId,
                eventLogId: log.id,
                processId: log.processId,
                fromElementId: transition.fromElementId,
                toElementId: transition.toElementId,
                frequency: transition.frequency,
                probability: transition.probability.toFixed(5),
                isModelled: transition.isModelled,
              })),
            );
          }
          await tx
            .update(processEventLog)
            .set({ status: "analyzed" })
            .where(eq(processEventLog.id, log.id));
        });

        analyzed += 1;
      } catch (err) {
        errors += 1;
        const message = err instanceof Error ? err.message : String(err);
        await db
          .update(processEventLog)
          .set({ status: "error", errorMessage: message.slice(0, 1000) })
          .where(eq(processEventLog.id, log.id))
          .catch(() => {});
      }
    }

    return { processed: logs.length, analyzed, errors };
  },
);
