import { db, vendor, vendorSlaDefinition } from "@grc/db";
import { createSlaDefinitionSchema } from "@grc/shared";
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
import {
  TPRM_WRITE_ROLES,
  contractOfVendor,
  vendorInOrg,
  vendorNotFound,
} from "@/lib/tprm-vendor";

// GET /api/v1/tprm/sla-definitions?vendorId=...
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
  const vendorId = url.searchParams.get("vendorId");
  const { page, limit, offset } = paginate(url.searchParams);

  const conditions = [eq(vendorSlaDefinition.orgId, ctx.orgId)];
  if (vendorId) conditions.push(eq(vendorSlaDefinition.vendorId, vendorId));

  // [OP-377] With the vendor's name, so an overview across vendors can be
  // shown; the total was the page length.
  const where = and(...conditions);
  const [found, [{ total }]] = await Promise.all([
    db
      .select({ definition: vendorSlaDefinition, vendorName: vendor.name })
      .from(vendorSlaDefinition)
      .innerJoin(vendor, eq(vendor.id, vendorSlaDefinition.vendorId))
      .where(where)
      .orderBy(desc(vendorSlaDefinition.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(vendorSlaDefinition).where(where),
  ]);
  const rows = found.map((r) => ({
    ...r.definition,
    vendorName: r.vendorName,
  }));

  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/tprm/sla-definitions
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...TPRM_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createSlaDefinitionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  if (!(await vendorInOrg(ctx.orgId, body.data.vendorId))) {
    return vendorNotFound();
  }
  if (
    body.data.contractId &&
    !(await contractOfVendor(
      ctx.orgId,
      body.data.vendorId,
      body.data.contractId,
    ))
  ) {
    return Response.json(
      { error: "Contract not found for this vendor" },
      { status: 422 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(vendorSlaDefinition)
      .values({
        orgId: ctx.orgId,
        vendorId: body.data.vendorId,
        contractId: body.data.contractId,
        metricName: body.data.metricName,
        metricType: body.data.metricType,
        targetValue: body.data.targetValue.toString(),
        unit: body.data.unit,
        measurementPeriod: body.data.measurementPeriod,
        penaltyClause: body.data.penaltyClause,
        evidenceSource: body.data.evidenceSource,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
