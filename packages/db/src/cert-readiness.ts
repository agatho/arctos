// [OP-366] The ten ISO 27001 certification readiness checks, in one place.
//
// GET /api/v1/isms/certification/readiness and the weekly
// cert-readiness-snapshot job each carried their own copy of these checks,
// and three of them were not checks at all:
//
//   findings_closed  always passed ("Default to true if no findings system
//                    data") although the finding table exists
//   risk_treatment   always passed ("Simplified")
//   awareness        always failed ("Simplified check")
//
// so the readiness score and every weekly snapshot reported three results
// nobody had measured. The two copies had also drifted apart on the evidence
// check. Both callers now evaluate the checks here, against the data:
//
//   findings_closed  no open finding rated major or significant
//                    nonconformity
//   risk_treatment   every assessed risk is treated or accepted: it has a
//                    treatment that is not cancelled, or status `accepted`
//   awareness        at least 80 % of the enrollments in mandatory security
//                    awareness courses (info_security, phishing, nis2) are
//                    completed within the last twelve months and unexpired;
//                    exempted enrollments do not count
//
// The other seven are unchanged in meaning.

import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { asset } from "./schema/asset";
import { soaEntry, managementReview, assetClassification } from "./schema/isms";
import { finding } from "./schema/control";
import { risk } from "./schema/risk";
import { academyCourse, academyEnrollment } from "./schema/academy";

type Queryable = Pick<PostgresJsDatabase, "select">;

interface Evaluation {
  passed: boolean;
  /** English sentence, kept for API consumers and stored snapshots. */
  details: string;
  /**
   * [OP-456] The same statement as a catalogue key plus its values, so the
   * interface can show it in the reader's language
   * (`certifications.readinessDetails.<key>`).
   */
  detailKey: string;
  detailParams: Record<string, string | number>;
}

// Aggregate queries always return exactly one row.
function one<T>(rows: T[]): T {
  const row = rows[0];
  if (!row) throw new Error("aggregate query returned no row");
  return row;
}

const AWARENESS_COURSE_TYPES = ["info_security", "phishing", "nis2"] as const;
const AWARENESS_MIN_SHARE = 0.8;

export async function evaluateCertReadinessChecks(
  database: Queryable,
  orgId: string,
  now: Date = new Date(),
): Promise<Record<string, Evaluation>> {
  const twelveMonthsAgo = new Date(now);
  twelveMonthsAgo.setFullYear(twelveMonthsAgo.getFullYear() - 1);
  const out: Record<string, Evaluation> = {};

  const soa = one(
    await database
      .select({
        total: sql<number>`count(*)::int`,
        applicable: sql<number>`count(*) filter (where ${soaEntry.applicability} = 'applicable')::int`,
        implemented: sql<number>`count(*) filter (where ${soaEntry.implementation} in ('implemented', 'partially_implemented'))::int`,
        withEvidence: sql<number>`count(*) filter (where ${soaEntry.applicability} = 'applicable' and ${soaEntry.controlId} is not null and ${soaEntry.implementation} = 'implemented')::int`,
      })
      .from(soaEntry)
      .where(eq(soaEntry.orgId, orgId)),
  );

  // [OP-459] Passed as soon as one applicable entry existed, so the page
  // showed "27/91 applicable controls addressed" next to "passed". Complete
  // means every applicable control has an implementation decision.
  out.soa_complete = {
    passed: soa.applicable > 0 && soa.implemented >= soa.applicable,
    details: `${soa.implemented}/${soa.applicable} applicable controls addressed`,
    detailKey: "soaAddressed",
    detailParams: { done: soa.implemented, total: soa.applicable },
  };
  out.scope_defined = {
    passed: soa.total > 0,
    details:
      soa.total > 0
        ? "ISMS scope defined via SoA"
        : "No SoA entries found - scope not defined",
    detailKey: soa.total > 0 ? "scopeDefined" : "scopeMissing",
    detailParams: {},
  };
  out.evidence = {
    passed: soa.applicable > 0 && soa.withEvidence >= soa.applicable * 0.8,
    details: `${soa.withEvidence}/${soa.applicable} controls with evidence`,
    detailKey: "evidence",
    detailParams: { done: soa.withEvidence, total: soa.applicable },
  };

  const [review] = await database
    .select({
      reviewDate: managementReview.reviewDate,
      auditResults: managementReview.auditResults,
    })
    .from(managementReview)
    .where(
      and(
        eq(managementReview.orgId, orgId),
        eq(managementReview.status, "completed"),
      ),
    )
    .orderBy(desc(managementReview.reviewDate))
    .limit(1);
  const reviewCurrent =
    !!review && new Date(review.reviewDate) >= twelveMonthsAgo;
  out.mgmt_review = {
    passed: reviewCurrent,
    details: review
      ? `Last review: ${review.reviewDate}`
      : "No completed management review found",
    detailKey: review ? "reviewLast" : "reviewNone",
    detailParams: review ? { date: String(review.reviewDate) } : {},
  };
  out.internal_audit = {
    passed: !!review?.auditResults,
    details: review?.auditResults
      ? "Audit results documented"
      : "No audit results found",
    detailKey: review?.auditResults ? "auditDocumented" : "auditNone",
    detailParams: {},
  };
  out.policy_current = {
    passed: reviewCurrent,
    details: review
      ? `Last policy review: ${review.reviewDate}`
      : "No policy review found",
    detailKey: review ? "policyLast" : "policyNone",
    detailParams: review ? { date: String(review.reviewDate) } : {},
  };

  const open = one(
    await database
      .select({
        significant: sql<number>`count(*) filter (where ${finding.severity} in ('major_nonconformity', 'significant_nonconformity'))::int`,
        other: sql<number>`count(*) filter (where ${finding.severity} not in ('major_nonconformity', 'significant_nonconformity'))::int`,
      })
      .from(finding)
      .where(
        and(
          eq(finding.orgId, orgId),
          isNull(finding.deletedAt),
          notInArray(finding.status, [
            "remediated",
            "verified",
            "accepted",
            "closed",
          ]),
        ),
      ),
  );
  out.findings_closed = {
    passed: open.significant === 0,
    details:
      open.significant === 0
        ? `No open major or significant nonconformity (${open.other} other open findings)`
        : `${open.significant} open major or significant nonconformities`,
    detailKey:
      open.significant === 0
        ? "findingsNoneSignificant"
        : "findingsSignificant",
    detailParams:
      open.significant === 0
        ? { other: open.other }
        : { count: open.significant },
  };

  const assets = one(
    await database
      .select({ total: sql<number>`count(*)::int` })
      .from(asset)
      .where(and(eq(asset.orgId, orgId), isNull(asset.deletedAt))),
  );
  const classified = one(
    await database
      .select({ classified: sql<number>`count(*)::int` })
      .from(assetClassification)
      .where(eq(assetClassification.orgId, orgId)),
  );
  out.prq_complete = {
    passed: assets.total > 0 && classified.classified >= assets.total,
    details: `${classified.classified}/${assets.total} assets classified`,
    detailKey: "assetsClassified",
    detailParams: { done: classified.classified, total: assets.total },
  };

  const risks = one(
    await database
      .select({
        assessed: sql<number>`count(*)::int`,
        // Qualified by hand: drizzle leaves columns of a single-table select
        // unqualified, and inside the subquery "id" would be the treatment's.
        untreated: sql<number>`count(*) filter (where ${risk.status} <> 'accepted' and not exists (
        select 1 from risk_treatment rt
         where rt.risk_id = "risk"."id"
           and rt.deleted_at is null
           and rt.status <> 'cancelled'))::int`,
      })
      .from(risk)
      .where(
        and(
          eq(risk.orgId, orgId),
          isNull(risk.deletedAt),
          inArray(risk.status, ["assessed", "treated", "accepted", "reopened"]),
        ),
      ),
  );
  out.risk_treatment = {
    passed: risks.assessed > 0 && risks.untreated === 0,
    details:
      risks.assessed === 0
        ? "No assessed risks"
        : `${risks.assessed - risks.untreated}/${risks.assessed} assessed risks treated or accepted`,
    detailKey: risks.assessed === 0 ? "risksNone" : "risksTreated",
    detailParams:
      risks.assessed === 0
        ? {}
        : { done: risks.assessed - risks.untreated, total: risks.assessed },
  };

  const training = one(
    await database
      .select({
        enrolled: sql<number>`count(*)::int`,
        current: sql<number>`count(*) filter (where ${academyEnrollment.status} = 'completed'
        and ${academyEnrollment.completedAt} >= ${twelveMonthsAgo.toISOString()}::timestamptz
        and (${academyEnrollment.expiresAt} is null or ${academyEnrollment.expiresAt} > ${now.toISOString()}::timestamptz))::int`,
      })
      .from(academyEnrollment)
      .innerJoin(
        academyCourse,
        eq(academyCourse.id, academyEnrollment.courseId),
      )
      .where(
        and(
          eq(academyEnrollment.orgId, orgId),
          eq(academyCourse.isMandatory, true),
          eq(academyCourse.isActive, true),
          inArray(academyCourse.courseType, [...AWARENESS_COURSE_TYPES]),
          sql`${academyEnrollment.status} <> 'exempted'`,
        ),
      ),
  );
  out.awareness = {
    passed:
      training.enrolled > 0 &&
      training.current >= training.enrolled * AWARENESS_MIN_SHARE,
    details:
      training.enrolled === 0
        ? "No enrollments in mandatory awareness courses"
        : `${training.current}/${training.enrolled} mandatory awareness enrollments completed in the last 12 months`,
    detailKey: training.enrolled === 0 ? "awarenessNone" : "awarenessCompleted",
    detailParams:
      training.enrolled === 0
        ? {}
        : { done: training.current, total: training.enrolled },
  };

  return out;
}
