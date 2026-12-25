import { db, auditSample, control, audit, controlTestCampaign } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  AUDIT_SAMPLE_METHODS,
  AUDIT_SAMPLE_STATUSES,
  createAuditSampleSchema,
} from "@grc/shared";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { parseQueryParams } from "@/lib/query-schema";
import { checkOrgRefs } from "@/lib/org-refs";
import {
  planSampleSize,
  selectAuditSamples,
  toAuditSampleDto,
  type AuditSampleResults,
} from "@/lib/audit-samples";

// [OP-472] /api/v1/audit/samples — statistical audit samples (table
// `audit_sample`). POST plans a sample and computes its size; the draw,
// the test results and the conclusion follow under /:id/draw and
// /:id/results.

const listQuerySchema = z.object({
  status: z.enum(AUDIT_SAMPLE_STATUSES).optional(),
  sampleMethod: z.enum(AUDIT_SAMPLE_METHODS).optional(),
  controlId: z.string().guid().optional(),
  auditId: z.string().guid().optional(),
});

// GET /api/v1/audit/samples
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listQuerySchema, searchParams);
  if (!q.ok) {
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );
  }

  const conditions: SQL[] = [eq(auditSample.orgId, ctx.orgId)];
  if (q.data.status) conditions.push(eq(auditSample.status, q.data.status));
  if (q.data.sampleMethod) {
    conditions.push(eq(auditSample.sampleMethod, q.data.sampleMethod));
  }
  if (q.data.controlId) {
    conditions.push(eq(auditSample.controlId, q.data.controlId));
  }
  if (q.data.auditId) conditions.push(eq(auditSample.auditId, q.data.auditId));
  const where = and(...conditions);

  const [rows, [totals]] = await Promise.all([
    selectAuditSamples(where)
      .orderBy(desc(auditSample.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(auditSample)
      .where(where),
  ]);

  const total = totals?.total ?? 0;
  return Response.json({
    data: rows.map((r) => toAuditSampleDto(r, { withItems: false })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/audit/samples — plan a sample
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "compliance_officer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createAuditSampleSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "controlId", id: d.controlId, table: control },
    { field: "auditId", id: d.auditId, table: audit },
    { field: "campaignId", id: d.campaignId, table: controlTestCampaign },
  ]);
  if (refError) return refError;

  const plan = planSampleSize(d);
  if (!plan.ok) {
    return Response.json({ error: plan.error }, { status: 422 });
  }

  const results: AuditSampleResults = {
    expectedDeviationRate: d.expectedDeviationRate,
    calculation: plan.calculation,
  };

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(auditSample)
      .values({
        orgId: ctx.orgId,
        controlId: d.controlId ?? null,
        auditId: d.auditId ?? null,
        campaignId: d.campaignId ?? null,
        sampleMethod: d.sampleMethod,
        populationSize: d.populationSize,
        sampleSize: plan.sampleSize,
        confidenceLevel: String(d.confidenceLevel),
        tolerableError: String(d.tolerableDeviationRate),
        sampleItems: [],
        results,
        exceptionsFound: 0,
        status: "planned",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
