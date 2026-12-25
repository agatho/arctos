// [OP-472] Read model and stored-results shape of `audit_sample`, shared by
// the routes under /api/v1/audit/samples.
//
// The table has no columns for the expected deviation rate, the seed or the
// per-item test results; they live in the `results` jsonb column in the
// shape `AuditSampleResults` below, so the draw can be reproduced and the
// conclusion re-derived from what is stored.

import { db, auditSample, control } from "@grc/db";
import {
  calculateAttributeSampleSize,
  SampleSizeError,
  type AttributeSampleSizeResult,
  type SampleEvaluation,
} from "@grc/shared";
import { eq, type SQL } from "drizzle-orm";

export interface AuditSampleResults {
  expectedDeviationRate?: number;
  /** The statistical calculation behind `sample_size` (null: judgmental). */
  calculation?: AttributeSampleSizeResult | null;
  selection?: {
    seed: string | null;
    algorithm: string;
    method: string;
    drawnAt: string;
  };
  /** Test result per drawn item, keyed by its population position. */
  testResults?: Record<
    string,
    {
      exception: boolean;
      note?: string;
      recordedBy: string;
      recordedAt: string;
    }
  >;
  evaluation?: SampleEvaluation & { statistical: boolean };
}

export function readSampleResults(raw: unknown): AuditSampleResults {
  return raw && typeof raw === "object" ? (raw as AuditSampleResults) : {};
}

export function selectAuditSamples(where: SQL | undefined) {
  return db
    .select({
      id: auditSample.id,
      controlId: auditSample.controlId,
      controlTitle: control.title,
      auditId: auditSample.auditId,
      campaignId: auditSample.campaignId,
      sampleMethod: auditSample.sampleMethod,
      populationSize: auditSample.populationSize,
      sampleSize: auditSample.sampleSize,
      confidenceLevel: auditSample.confidenceLevel,
      tolerableError: auditSample.tolerableError,
      sampleItems: auditSample.sampleItems,
      results: auditSample.results,
      exceptionsFound: auditSample.exceptionsFound,
      status: auditSample.status,
      sampledAt: auditSample.sampledAt,
      sampledBy: auditSample.sampledBy,
      reviewedAt: auditSample.reviewedAt,
      reviewedBy: auditSample.reviewedBy,
      createdAt: auditSample.createdAt,
      createdBy: auditSample.createdBy,
    })
    .from(auditSample)
    .leftJoin(control, eq(control.id, auditSample.controlId))
    .where(where);
}

type AuditSampleRow = Awaited<ReturnType<typeof selectAuditSamples>>[number];

export function toAuditSampleDto(
  row: AuditSampleRow,
  opts: { withItems: boolean },
) {
  const results = readSampleResults(row.results);
  const items = Array.isArray(row.sampleItems) ? row.sampleItems : [];
  return {
    id: row.id,
    controlId: row.controlId,
    controlTitle: row.controlTitle,
    auditId: row.auditId,
    campaignId: row.campaignId,
    sampleMethod: row.sampleMethod,
    populationSize: row.populationSize,
    sampleSize: row.sampleSize,
    confidenceLevel: Number(row.confidenceLevel ?? 95),
    tolerableDeviationRate: Number(row.tolerableError ?? 5),
    expectedDeviationRate: results.expectedDeviationRate ?? 0,
    exceptionsFound: row.exceptionsFound ?? 0,
    status: row.status,
    sampledAt: row.sampledAt,
    sampledBy: row.sampledBy,
    reviewedAt: row.reviewedAt,
    reviewedBy: row.reviewedBy,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    seed: results.selection?.seed ?? null,
    itemsDrawn: items.length,
    itemsTested: Object.keys(results.testResults ?? {}).length,
    calculation: results.calculation ?? null,
    evaluation: results.evaluation ?? null,
    ...(opts.withItems
      ? { sampleItems: items, testResults: results.testResults ?? {} }
      : {}),
  };
}

/**
 * The sample size a sample is planned with. Statistical methods get the
 * calculated size; an explicit size may raise it but never undercut it,
 * because a smaller sample would no longer carry the stated confidence.
 * Judgmental samples have no statistical size.
 */
export function planSampleSize(p: {
  sampleMethod: string;
  populationSize: number;
  confidenceLevel: number;
  tolerableDeviationRate: number;
  expectedDeviationRate: number;
  sampleSize?: number | null;
}):
  | {
      ok: true;
      sampleSize: number;
      calculation: AttributeSampleSizeResult | null;
    }
  | { ok: false; error: string } {
  if (p.sampleSize != null && p.sampleSize > p.populationSize) {
    return { ok: false, error: "sampleSize cannot exceed populationSize" };
  }
  if (p.sampleMethod === "judgmental") {
    return p.sampleSize != null
      ? { ok: true, sampleSize: p.sampleSize, calculation: null }
      : {
          ok: false,
          error: "judgmental sampling needs an explicit sampleSize",
        };
  }
  let calculation: AttributeSampleSizeResult;
  try {
    calculation = calculateAttributeSampleSize(p);
  } catch (err) {
    if (err instanceof SampleSizeError)
      return { ok: false, error: err.message };
    throw err;
  }
  if (p.sampleSize != null && p.sampleSize < calculation.sampleSize) {
    return {
      ok: false,
      error: `sampleSize ${p.sampleSize} is below the ${calculation.sampleSize} items the stated confidence requires`,
    };
  }
  return {
    ok: true,
    sampleSize: p.sampleSize ?? calculation.sampleSize,
    calculation,
  };
}
