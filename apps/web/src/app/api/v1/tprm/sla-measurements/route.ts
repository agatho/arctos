import { db, vendorSlaMeasurement, vendorSlaDefinition } from "@grc/db";
import {
  createSlaMeasurementSchema,
  computeSlaMet,
  computeBreachSeverity,
} from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, desc, count } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { TPRM_WRITE_ROLES } from "@/lib/tprm-vendor";

// GET /api/v1/tprm/sla-measurements?slaDefinitionId=...
export const GET = withErrorHandler(async function GET(req: Request) {
  // [OP-377] vendor_manager owns TPRM (role matrix) and was refused.
  const ctx = await withAuth(
    ...TPRM_WRITE_ROLES,
    "process_owner",
    "contract_manager",
    "ciso",
    "auditor",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const slaId = url.searchParams.get("slaDefinitionId");
  const { page, limit, offset } = paginate(url.searchParams);

  const conditions = [eq(vendorSlaMeasurement.orgId, ctx.orgId)];
  if (slaId) conditions.push(eq(vendorSlaMeasurement.slaDefinitionId, slaId));

  // [OP-377] The total was the page length.
  const where = and(...conditions);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(vendorSlaMeasurement)
      .where(where)
      .orderBy(desc(vendorSlaMeasurement.measuredAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(vendorSlaMeasurement).where(where),
  ]);

  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/tprm/sla-measurements
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...TPRM_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createSlaMeasurementSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  if (body.data.periodEnd < body.data.periodStart) {
    return Response.json(
      { error: "periodEnd must not be before periodStart" },
      { status: 422 },
    );
  }

  // Lookup SLA definition to get metric type and target. [OP-377] Scoped to
  // the organisation explicitly, as every other lookup of a write route.
  const [slaDef] = await db
    .select()
    .from(vendorSlaDefinition)
    .where(
      and(
        eq(vendorSlaDefinition.id, body.data.slaDefinitionId),
        eq(vendorSlaDefinition.orgId, ctx.orgId),
      ),
    );

  if (!slaDef)
    return Response.json(
      { error: "SLA definition not found" },
      { status: 404 },
    );

  const targetValue = Number(slaDef.targetValue);
  const isMet = computeSlaMet(
    slaDef.metricType,
    body.data.actualValue,
    targetValue,
  );
  const breachSeverity = computeBreachSeverity(
    body.data.actualValue,
    targetValue,
    isMet,
  );

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(vendorSlaMeasurement)
      .values({
        slaDefinitionId: body.data.slaDefinitionId,
        orgId: ctx.orgId,
        periodStart: body.data.periodStart,
        periodEnd: body.data.periodEnd,
        actualValue: body.data.actualValue.toString(),
        targetValue: targetValue.toString(),
        isMet,
        breachSeverity,
        evidence: body.data.evidence,
        notes: body.data.notes,
        measuredBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
