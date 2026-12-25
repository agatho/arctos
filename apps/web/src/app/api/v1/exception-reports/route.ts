import {
  db,
  exceptionReport,
  control,
  finding,
  risk,
  kri,
  audit,
  securityIncident,
  auditSample,
  lookupWorkflowEntityLabels,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  createExceptionReportSchema,
  EXCEPTION_ENTITY_TYPES,
  EXCEPTION_SEVERITIES,
  EXCEPTION_TYPES,
  type ExceptionEntityType,
} from "@grc/shared";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { parseQueryParams, booleanQueryParam } from "@/lib/query-schema";
import { checkOrgRefs } from "@/lib/org-refs";
import { toExceptionReportDto } from "@/lib/exception-reports";

// [OP-472] /api/v1/exception-reports — deviations from an expected value on
// a GRC object (table `exception_report`). The object is referenced by
// type + id; only the types in EXCEPTION_ENTITY_TYPES are accepted and the
// referenced row must belong to the organisation.

const ENTITY_TABLES = {
  control,
  finding,
  risk,
  kri,
  audit,
  security_incident: securityIncident,
  audit_sample: auditSample,
} satisfies Record<ExceptionEntityType, unknown>;

const listQuerySchema = z.object({
  isResolved: booleanQueryParam,
  severity: z.enum(EXCEPTION_SEVERITIES).optional(),
  exceptionType: z.enum(EXCEPTION_TYPES).optional(),
  entityType: z.enum(EXCEPTION_ENTITY_TYPES).optional(),
  entityId: z.string().guid().optional(),
});

// GET /api/v1/exception-reports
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

  const conditions: SQL[] = [eq(exceptionReport.orgId, ctx.orgId)];
  if (q.data.isResolved !== undefined) {
    conditions.push(eq(exceptionReport.isResolved, q.data.isResolved));
  }
  if (q.data.severity) {
    conditions.push(eq(exceptionReport.severity, q.data.severity));
  }
  if (q.data.exceptionType) {
    conditions.push(eq(exceptionReport.exceptionType, q.data.exceptionType));
  }
  if (q.data.entityType) {
    conditions.push(eq(exceptionReport.entityType, q.data.entityType));
  }
  if (q.data.entityId) {
    conditions.push(eq(exceptionReport.entityId, q.data.entityId));
  }
  const where = and(...conditions);

  const [rows, [totals]] = await Promise.all([
    db
      .select()
      .from(exceptionReport)
      .where(where)
      .orderBy(desc(exceptionReport.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(exceptionReport)
      .where(where),
  ]);

  const total = totals?.total ?? 0;
  // [OP-480] The list named the object only by its type ("control").
  const names = await lookupWorkflowEntityLabels(db, ctx.orgId, rows);
  return Response.json({
    data: rows.map((r) => ({
      ...toExceptionReportDto(r),
      entityName: names.get(`${r.entityType}:${r.entityId}`) ?? null,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/exception-reports
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "auditor",
    "risk_manager",
    "control_owner",
    "compliance_officer",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createExceptionReportSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const d = body.data;

  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "entityId", id: d.entityId, table: ENTITY_TABLES[d.entityType] },
  ]);
  if (refError) return refError;

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(exceptionReport)
      .values({
        orgId: ctx.orgId,
        entityType: d.entityType,
        entityId: d.entityId,
        exceptionType: d.exceptionType,
        severity: d.severity,
        title: d.title,
        description: d.description ?? null,
        detectedMethod: d.detectedMethod,
        expectedValue: d.expectedValue ?? null,
        actualValue: d.actualValue ?? null,
        deviation: d.deviation === undefined ? null : String(d.deviation),
        isResolved: false,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json(
    { data: toExceptionReportDto(created) },
    { status: 201 },
  );
});
