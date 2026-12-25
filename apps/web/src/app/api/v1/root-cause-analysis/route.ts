import { db, rootCauseAnalysis, finding, securityIncident } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  createRootCauseAnalysisSchema,
  RCA_METHODOLOGIES,
  RCA_STATUSES,
} from "@grc/shared";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { parseQueryParams } from "@/lib/query-schema";
import { checkOrgRefs } from "@/lib/org-refs";
import {
  checkRcaPeople,
  selectRootCauseAnalyses,
  toRootCauseAnalysisDto,
} from "@/lib/root-cause-analyses";

// [OP-472] /api/v1/root-cause-analysis — root cause analyses of findings
// and security incidents (table `root_cause_analysis`).

const listQuerySchema = z.object({
  status: z.enum(RCA_STATUSES).optional(),
  methodology: z.enum(RCA_METHODOLOGIES).optional(),
  findingId: z.string().guid().optional(),
  incidentId: z.string().guid().optional(),
});

// GET /api/v1/root-cause-analysis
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

  const conditions: SQL[] = [eq(rootCauseAnalysis.orgId, ctx.orgId)];
  if (q.data.status)
    conditions.push(eq(rootCauseAnalysis.status, q.data.status));
  if (q.data.methodology) {
    conditions.push(eq(rootCauseAnalysis.methodology, q.data.methodology));
  }
  if (q.data.findingId) {
    conditions.push(eq(rootCauseAnalysis.findingId, q.data.findingId));
  }
  if (q.data.incidentId) {
    conditions.push(eq(rootCauseAnalysis.incidentId, q.data.incidentId));
  }
  const where = and(...conditions);

  const [rows, [totals]] = await Promise.all([
    selectRootCauseAnalyses(where)
      .orderBy(desc(rootCauseAnalysis.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(rootCauseAnalysis)
      .where(where),
  ]);

  const total = totals?.total ?? 0;
  return Response.json({
    data: rows.map(toRootCauseAnalysisDto),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/root-cause-analysis
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
    "quality_manager",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createRootCauseAnalysisSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "findingId", id: d.findingId, table: finding },
    { field: "incidentId", id: d.incidentId, table: securityIncident },
  ]);
  if (refError) return refError;
  const memberError = await checkRcaPeople(ctx.orgId, d);
  if (memberError) return memberError;

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(rootCauseAnalysis)
      .values({
        orgId: ctx.orgId,
        title: d.title,
        description: d.description ?? null,
        methodology: d.methodology,
        findingId: d.findingId ?? null,
        incidentId: d.incidentId ?? null,
        ownerId: d.ownerId ?? ctx.userId,
        dueDate: d.dueDate ?? null,
        rootCauses: d.rootCauses,
        contributingFactors: d.contributingFactors,
        correctiveActions: d.correctiveActions,
        preventiveActions: d.preventiveActions,
        status: "open",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
