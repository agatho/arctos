// GET /api/v1/erm/maturity
//
// #WAVE22-MAR-P2-04: org-wide CMMI maturity rollup. Aggregates per-
// source signals (controls effectiveness, securityIncident closure rate,
// audit-finding closure, training completion, ESG measurement
// coverage), filters via the two-stage rule (module enabled + min
// samples), re-normalises weights, and returns the CMMI level.
//
// Hardcoded weights live in packages/shared/src/maturity/cmmi.ts;
// per-org overrides aren't surfaced here yet — that's a Wave 23
// enhancement once we know whether org-side custom weighting is
// actually demanded.

import {
  db,
  control,
  controlTest,
  finding,
  securityIncident,
  audit,
  moduleConfig,
  esrsMetric,
  esgMeasurement,
  academyCourse,
  academyEnrollment,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { calculateMaturity, type SourceInput } from "@grc/shared";

// Cutoff for "recent enough" data points where we apply a 12-month
// window (securityIncidents, audits). Keeps the score from being dragged
// around by ancient items the org has long since fixed.
const TWELVE_MONTHS_MS = 365 * 24 * 60 * 60 * 1000;

async function loadMaturityInputs(orgId: string): Promise<SourceInput[]> {
  // Module-config snapshot — which modules is the org actually using?
  const cfgRows = await db
    .select({
      moduleKey: moduleConfig.moduleKey,
      isDataActive: moduleConfig.isDataActive,
    })
    .from(moduleConfig)
    .where(eq(moduleConfig.orgId, orgId));
  const enabled = (key: string) =>
    cfgRows.find((r) => r.moduleKey === key)?.isDataActive ?? false;

  const cutoffDate = new Date(Date.now() - TWELVE_MONTHS_MS);
  // [OP-379] A Date in a raw sql`` template reaches postgres as its
  // toString() ("Wed Oct 22 2025 11:24:50 GMT+0200 (...)"), which the server
  // cannot parse: every request to this route failed with 500. Pass ISO.
  const cutoffIso = cutoffDate.toISOString();

  // ── controls source ──────────────────────────────────────────────
  // Score = effectiveness percentage from /controls/effectiveness's
  // formula, weighting partial-effective at 0.5.
  const [controlStats] = await db
    .select({
      tests: sql<number>`count(*)::int`,
      eff: sql<number>`count(*) filter (where ${controlTest.toeResult} = 'effective')::int`,
      partial: sql<number>`count(*) filter (where ${controlTest.toeResult} = 'partially_effective')::int`,
      ineff: sql<number>`count(*) filter (where ${controlTest.toeResult} = 'ineffective')::int`,
    })
    .from(controlTest)
    .innerJoin(control, eq(controlTest.controlId, control.id))
    .where(
      and(
        eq(control.orgId, orgId),
        isNull(control.deletedAt),
        isNull(controlTest.deletedAt),
      ),
    );
  const controlsTested =
    (controlStats?.eff ?? 0) +
    (controlStats?.partial ?? 0) +
    (controlStats?.ineff ?? 0);
  const controlsScore =
    controlsTested > 0
      ? Math.round(
          (((controlStats?.eff ?? 0) + (controlStats?.partial ?? 0) * 0.5) /
            controlsTested) *
            100,
        )
      : 0;

  // ── securityIncidents source ────────────────────────────────────────────
  // Score = % of securityIncidents in the last 12 months that reached 'closed'.
  // High closure rate = mature securityIncident-management process.
  const [securityIncidentStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      closed: sql<number>`count(*) filter (where ${securityIncident.status} = 'closed')::int`,
    })
    .from(securityIncident)
    .where(
      and(
        eq(securityIncident.orgId, orgId),
        sql`${securityIncident.detectedAt} >= ${cutoffIso}::timestamptz`,
      ),
    );
  const securityIncidentsScore =
    (securityIncidentStats?.total ?? 0) > 0
      ? Math.round(
          ((securityIncidentStats?.closed ?? 0) /
            securityIncidentStats!.total) *
            100,
        )
      : 0;

  // ── audits source ────────────────────────────────────────────────
  // Score = % of audit findings in the last 12 months in 'remediated',
  // 'verified', or 'closed' (the "we fixed it" terminal states).
  const [auditFindingStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      resolved: sql<number>`count(*) filter (where ${finding.status} in ('remediated','verified','closed'))::int`,
    })
    .from(finding)
    .innerJoin(audit, eq(finding.auditId, audit.id))
    .where(
      and(
        eq(finding.orgId, orgId),
        isNull(finding.deletedAt),
        sql`${finding.createdAt} >= ${cutoffIso}::timestamptz`,
      ),
    );
  const auditsScore =
    (auditFindingStats?.total ?? 0) > 0
      ? Math.round(
          ((auditFindingStats?.resolved ?? 0) / auditFindingStats!.total) * 100,
        )
      : 0;

  // ── training source ─────────────────────────────────────────────
  // [OP-379] Was a placeholder: dataCount was the number of rows in "user"
  // (every user of every organisation, not this one) and the score a
  // constant 0. With the academy module on, that passed the five-sample
  // threshold and pulled the maturity level down with a value nobody had
  // measured. Now: the share of this organisation's enrollments in
  // mandatory, active courses that are completed and not expired, over the
  // users holding such enrollments (the threshold counts users, as
  // MIN_SAMPLES_PER_SOURCE says). Exempted enrollments do not count.
  const [trainingStats] = await db
    .select({
      users: sql<number>`count(distinct ${academyEnrollment.userId})::int`,
      enrolled: sql<number>`count(*)::int`,
      completed: sql<number>`count(*) filter (where ${academyEnrollment.status} = 'completed'
        and (${academyEnrollment.expiresAt} is null or ${academyEnrollment.expiresAt} > now()))::int`,
    })
    .from(academyEnrollment)
    .innerJoin(academyCourse, eq(academyCourse.id, academyEnrollment.courseId))
    .where(
      and(
        eq(academyEnrollment.orgId, orgId),
        eq(academyCourse.isMandatory, true),
        eq(academyCourse.isActive, true),
        sql`${academyEnrollment.status} <> 'exempted'`,
      ),
    );
  const trainingScore =
    (trainingStats?.enrolled ?? 0) > 0
      ? Math.round(
          ((trainingStats?.completed ?? 0) / trainingStats!.enrolled) * 100,
        )
      : 0;

  // ── esg source ──────────────────────────────────────────────────
  // Score = % of org's defined ESG metrics that have at least one
  // measurement in the last 12 months. Tracks "are we actually
  // collecting the data we said we would?"
  const [esrsMetricCount] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(esrsMetric)
    .where(eq(esrsMetric.orgId, orgId));
  const [esgWithMeasurement] = await db
    .select({
      value: sql<number>`count(distinct ${esgMeasurement.metricId})::int`,
    })
    .from(esgMeasurement)
    .where(
      and(
        eq(esgMeasurement.orgId, orgId),
        sql`${esgMeasurement.recordedAt} >= ${cutoffIso}::timestamptz`,
      ),
    );
  const esgScore =
    (esrsMetricCount?.value ?? 0) > 0
      ? Math.round(
          ((esgWithMeasurement?.value ?? 0) / esrsMetricCount!.value) * 100,
        )
      : 0;

  return [
    {
      source: "controls",
      moduleEnabled: enabled("ics") || enabled("isms"),
      dataCount: controlsTested,
      score: controlsScore,
    },
    {
      // Source key is the canonical "incidents" enum literal from
      // MaturitySource — even though the table is securityIncident.
      source: "incidents",
      moduleEnabled: enabled("isms"),
      dataCount: securityIncidentStats?.total ?? 0,
      score: securityIncidentsScore,
    },
    {
      source: "audits",
      moduleEnabled: enabled("audit"),
      dataCount: auditFindingStats?.total ?? 0,
      score: auditsScore,
    },
    {
      source: "training",
      moduleEnabled: enabled("academy"),
      dataCount: trainingStats?.users ?? 0,
      score: trainingScore,
    },
    {
      source: "esg",
      moduleEnabled: enabled("esg"),
      dataCount: esgWithMeasurement?.value ?? 0,
      score: esgScore,
    },
  ];
}

export const GET = withErrorHandler(async function GET(_req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  // No requireModule — maturity is a cross-cutting executive metric.
  // Every authenticated org member can read.
  void requireModule;

  const inputs = await loadMaturityInputs(ctx.orgId);
  const result = calculateMaturity(inputs);

  return Response.json({
    data: {
      asOf: new Date().toISOString(),
      scope: "org_wide",
      ...result,
    },
  });
});
