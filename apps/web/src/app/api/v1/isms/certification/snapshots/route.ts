import {
  db,
  certificationReadinessSnapshot,
  soaEntry,
  evaluateCertReadinessChecks,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, sql, desc, or } from "drizzle-orm";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import {
  createCertSnapshotSchema,
  CERT_READINESS_CHECKS,
  computeCertReadinessScore,
  type CertReadinessCheckResult,
} from "@grc/shared";
import { parseQueryParams } from "@/lib/query-schema";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// #S04-09 (ARCTOS-FULL-2026-08-31): query parameters are now validated
// against a schema instead of being read as `string | null`.
const snapshotListQuerySchema = z.object({
  framework: z
    .string()
    .trim()
    .regex(/^[a-z0-9_.-]{1,64}$/i, "Invalid framework identifier")
    .optional(),
});

// GET /api/v1/isms/certification/snapshots — Trend data over time
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(snapshotListQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );
  const framework = q.data.framework ?? "iso27001";

  const snapshots = await db
    .select({
      id: certificationReadinessSnapshot.id,
      framework: certificationReadinessSnapshot.framework,
      score: certificationReadinessSnapshot.score,
      gapCount: certificationReadinessSnapshot.gapCount,
      passedCount: certificationReadinessSnapshot.passedCount,
      totalChecks: certificationReadinessSnapshot.totalChecks,
      checksJson: certificationReadinessSnapshot.checksJson,
      createdAt: certificationReadinessSnapshot.createdAt,
    })
    .from(certificationReadinessSnapshot)
    .where(
      and(
        eq(certificationReadinessSnapshot.orgId, ctx.orgId),
        eq(certificationReadinessSnapshot.framework, framework),
      ),
    )
    .orderBy(desc(certificationReadinessSnapshot.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(certificationReadinessSnapshot)
    .where(
      and(
        eq(certificationReadinessSnapshot.orgId, ctx.orgId),
        eq(certificationReadinessSnapshot.framework, framework),
      ),
    );

  return Response.json({
    data: snapshots,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});
// POST /api/v1/isms/certification/snapshots — Create readiness snapshot
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createCertSnapshotSchema.parse(await req.json());
  // [OP-366] Same evaluation as the readiness route and the weekly job;
  // three checks used to be hardcoded here (two always passed, one always
  // failed), so every snapshot taken by hand recorded them as measured.
  const evaluated = await evaluateCertReadinessChecks(db, ctx.orgId);
  const checks: CertReadinessCheckResult[] = CERT_READINESS_CHECKS.map(
    (checkDef) => ({
      id: checkDef.id,
      labelEN: checkDef.labelEN,
      category: checkDef.category,
      passed: evaluated[checkDef.id]?.passed ?? false,
      details: evaluated[checkDef.id]?.details,
    }),
  );

  const readiness = computeCertReadinessScore(checks);

  // Count gaps
  const [{ gapCount }] = await db
    .select({ gapCount: sql<number>`count(*)::int` })
    .from(soaEntry)
    .where(
      and(
        eq(soaEntry.orgId, ctx.orgId),
        or(
          eq(soaEntry.applicability, "applicable"),
          eq(soaEntry.applicability, "partially_applicable"),
        ),
        or(
          eq(soaEntry.implementation, "not_implemented"),
          eq(soaEntry.implementation, "planned"),
          eq(soaEntry.implementation, "partially_implemented"),
        ),
      ),
    );

  const result = await withAuditContext(ctx, async (tx) => {
    const [snapshot] = await tx
      .insert(certificationReadinessSnapshot)
      .values({
        orgId: ctx.orgId,
        framework: body.framework,
        score: readiness.score,
        checksJson: readiness.checks,
        gapCount,
        passedCount: readiness.passedCount,
        totalChecks: readiness.totalChecks,
        createdBy: ctx.userId,
      })
      .returning();

    return snapshot;
  });

  return Response.json({ data: { ...result, readiness } }, { status: 201 });
});
