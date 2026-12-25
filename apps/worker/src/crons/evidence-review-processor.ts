// Sprint 68: Evidence Review Processor Worker
// Runs every 5 minutes — processes pending evidence review jobs
//
// [OP-416] The review is rule-based (packages/shared/src/evidence-review-
// rules.ts): every evidence item of the controls in scope is graded for
// completeness, freshness against its control's period and quality, and
// controls in scope without evidence, or with only outdated evidence,
// become gaps. Until now every job failed with "not implemented".

import {
  db,
  evidenceReviewGap,
  evidenceReviewJob,
  evidenceReviewResult,
} from "@grc/db";
import {
  EVIDENCE_REVIEW_MODEL,
  reviewEvidence,
  reviewPeriodDays,
} from "@grc/shared";
import { eq, sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";
import {
  claimRow,
  createRunReport,
  reclaimStaleRows,
} from "../lib/job-runtime";

/** A job still `running` after this long belongs to a dead worker. */
const LEASE_MINUTES = Number(process.env.EVIDENCE_REVIEW_LEASE_MINUTES ?? 30);

interface ScopeFilter {
  controlIds?: string[];
  frameworkIds?: string[];
  evidenceIds?: string[];
}

const uuidArray = (ids: string[]) =>
  sql`ARRAY[${sql.join(
    ids.map((i) => sql`${i}::uuid`),
    sql`, `,
  )}]::uuid[]`;

async function runReview(jobId: string): Promise<void> {
  const started = Date.now();
  const [job] = await db
    .select()
    .from(evidenceReviewJob)
    .where(eq(evidenceReviewJob.id, jobId));
  if (!job) throw new Error(`review job ${jobId} disappeared`);
  const filter = (job.scopeFilter ?? {}) as ScopeFilter;
  const orgId = job.orgId;

  const controlFilter =
    (job.scope === "control" || job.scope === "custom") &&
    filter.controlIds?.length
      ? sql`AND c.id = ANY(${uuidArray(filter.controlIds)})`
      : job.scope === "framework" && filter.frameworkIds?.length
        ? sql`AND c.catalog_entry_id IN (
                SELECT id FROM control_catalog_entry
                 WHERE catalog_id = ANY(${uuidArray(filter.frameworkIds)}))`
        : sql``;
  const controls = (await db.execute(sql`
    SELECT c.id, c.title, c.frequency::text AS frequency
      FROM control c
     WHERE c.org_id = ${orgId} AND c.deleted_at IS NULL
       AND c.status <> 'retired' ${controlFilter}`)) as unknown as Array<{
    id: string;
    title: string;
    frequency: string;
  }>;
  const controlById = new Map(controls.map((c) => [c.id, c]));

  const evidenceFilter = filter.evidenceIds?.length
    ? sql`AND e.id = ANY(${uuidArray(filter.evidenceIds)})`
    : controls.length > 0
      ? sql`AND e.entity_type = 'control'
            AND e.entity_id = ANY(${uuidArray(controls.map((c) => c.id))})`
      : sql`AND false`;
  const evidence = (await db.execute(sql`
    SELECT e.id, e.entity_type AS "entityType", e.entity_id AS "entityId",
           e.file_name AS "fileName", e.file_size::float8 AS "fileSize",
           e.mime_type AS "mimeType", e.description,
           e.category::text AS category, e.created_at AS "createdAt"
      FROM evidence e
     WHERE e.org_id = ${orgId} AND e.deleted_at IS NULL ${evidenceFilter}`)) as unknown as Array<{
    id: string;
    entityType: string;
    entityId: string;
    fileName: string | null;
    fileSize: number | null;
    mimeType: string | null;
    description: string | null;
    category: string | null;
    createdAt: Date | string;
  }>;

  const now = new Date();
  const results = evidence.map((e) => {
    const control =
      e.entityType === "control" ? (controlById.get(e.entityId) ?? null) : null;
    const r = reviewEvidence(
      { ...e, createdAt: new Date(e.createdAt) },
      control,
      now,
    );
    return { e, control, r };
  });

  // Controls in scope without evidence, or whose evidence is all outdated.
  const gaps: Array<typeof evidenceReviewGap.$inferInsert> = [];
  if (!filter.evidenceIds?.length) {
    for (const c of controls) {
      const own = results.filter((x) => x.control?.id === c.id);
      if (own.length === 0) {
        gaps.push({
          jobId,
          orgId,
          controlId: c.id,
          gapType: "missing_evidence",
          severity: "high",
          title: `No evidence for "${c.title}"`,
          description: `The control has no evidence attached; its review period is ${reviewPeriodDays(c.frequency)} days.`,
          suggestedRemediation:
            "Attach evidence of the latest execution of the control.",
        });
      } else if (own.every((x) => x.r.freshness === 0)) {
        gaps.push({
          jobId,
          orgId,
          controlId: c.id,
          gapType: "outdated",
          severity: "medium",
          title: `Outdated evidence for "${c.title}"`,
          description: `All ${own.length} evidence item(s) are older than twice the review period (${own[0]!.r.periodDays} days).`,
          suggestedRemediation:
            "Collect evidence of a current execution of the control.",
        });
      }
    }
  }

  const compliant = results.filter(
    (x) => x.r.classification === "compliant",
  ).length;
  const nonCompliant = results.filter(
    (x) => x.r.classification === "non_compliant",
  ).length;

  await db.transaction(async (tx) => {
    for (const { e, control, r } of results) {
      await tx.insert(evidenceReviewResult).values({
        jobId,
        orgId,
        evidenceId: e.id,
        controlId: control?.id ?? null,
        artifactName: e.fileName ?? e.description?.slice(0, 200) ?? e.id,
        classification: r.classification,
        // Deterministic rules: the result is certain about what it checked.
        confidenceScore: "100.00",
        reasoning: r.reasoning,
        requirements: r.requirements,
        completenessScore: r.completeness.toFixed(2),
        freshnessScore: r.freshness.toFixed(2),
        qualityScore: r.quality.toFixed(2),
        suggestedImprovements: r.suggestedImprovements,
        aiDecisionLog: {
          method: EVIDENCE_REVIEW_MODEL,
          ageDays: r.ageDays,
          periodDays: r.periodDays,
        },
      });
    }
    if (gaps.length > 0) await tx.insert(evidenceReviewGap).values(gaps);
    await tx
      .update(evidenceReviewJob)
      .set({
        totalArtifacts: results.length,
        reviewedArtifacts: results.length,
        status: "completed",
        compliantArtifacts: compliant,
        nonCompliantArtifacts: nonCompliant,
        gapsIdentified: gaps.length,
        overallConfidence: "100.00",
        model: EVIDENCE_REVIEW_MODEL,
        totalTokensUsed: 0,
        durationMs: Date.now() - started,
        errorMessage: null,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(evidenceReviewJob.id, jobId));
  });
}

export const processEvidenceReviewJobs = withCronInstrumentation(
  "evidence-review-processor",
  async (): Promise<{
    processed: number;
    completed: number;
    failed: number;
    reclaimed: number;
    ok: boolean;
    errors: string[];
  }> => {
    // [WP9 · S10-09 scenario C] Lease expiry: a worker killed after the
    // claim used to pin its row to `running` forever, with no way for the
    // user to restart the review.
    const reclaimed = await reclaimStaleRows({
      table: "evidence_review_job",
      runningStatus: "running",
      resetStatus: "pending",
      staleAfterMinutes: LEASE_MINUTES,
    });

    const pendingJobs = await db
      .select({ id: evidenceReviewJob.id })
      .from(evidenceReviewJob)
      .where(eq(evidenceReviewJob.status, "pending"))
      .limit(5);

    const report = createRunReport("evidence-review-processor");
    let completed = 0;
    let failed = 0;

    for (const job of pendingJobs) {
      try {
        // [WP9 · S10-09] Guarded claim instead of the unconditional
        // pending → running UPDATE.
        const claimed = await claimRow({
          table: "evidence_review_job",
          id: job.id,
          expectedStatus: "pending",
          nextStatus: "running",
          touchColumns: ["started_at", "updated_at"],
        });
        if (!claimed) continue;
        await runReview(job.id);
        completed++;
      } catch (err) {
        report.fail(`review job ${job.id}`, err);
        await db
          .update(evidenceReviewJob)
          .set({
            status: "failed",
            errorMessage: err instanceof Error ? err.message : "Unknown error",
            updatedAt: new Date(),
          })
          .where(eq(evidenceReviewJob.id, job.id));
        failed++;
      }
    }

    return report.toResult({
      processed: pendingJobs.length,
      completed,
      failed,
      reclaimed,
    });
  },
);
