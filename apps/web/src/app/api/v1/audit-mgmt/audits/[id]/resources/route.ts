// GET  /api/v1/audit-mgmt/audits/[id]/resources — auditors allocated to an audit
// POST /api/v1/audit-mgmt/audits/[id]/resources — allocate an auditor
//
// [OP-354] audit_resource_allocation had no writer, although the QA review
// reads it for its independence check: a reviewer who worked on the audit
// must not review it, and without allocations that part of the check could
// never apply. This route allocates an auditor profile to an audit, on the
// schema that existed unused.
import { db, audit, auditorProfile, auditResourceAllocation } from "@grc/db";
import { createResourceAllocationSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id: auditId } = await params;

  const rows = await db
    .select({
      id: auditResourceAllocation.id,
      auditorId: auditResourceAllocation.auditorId,
      userId: auditorProfile.userId,
      seniority: auditorProfile.seniority,
      role: auditResourceAllocation.role,
      plannedHours: auditResourceAllocation.plannedHours,
      actualHours: auditResourceAllocation.actualHours,
      startDate: auditResourceAllocation.startDate,
      endDate: auditResourceAllocation.endDate,
    })
    .from(auditResourceAllocation)
    .innerJoin(
      auditorProfile,
      eq(auditorProfile.id, auditResourceAllocation.auditorId),
    )
    .where(
      and(
        eq(auditResourceAllocation.orgId, ctx.orgId),
        eq(auditResourceAllocation.auditId, auditId),
      ),
    );
  return Response.json({ data: rows });
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id: auditId } = await params;

  const body = createResourceAllocationSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const v = body.data;
  if (v.startDate && v.endDate && v.endDate < v.startDate) {
    return Response.json(
      { error: "endDate must not be before startDate" },
      { status: 422 },
    );
  }

  const [a] = await db
    .select({ id: audit.id })
    .from(audit)
    .where(
      and(
        eq(audit.id, auditId),
        eq(audit.orgId, ctx.orgId),
        isNull(audit.deletedAt),
      ),
    );
  if (!a) return Response.json({ error: "Audit not found" }, { status: 404 });

  const [profile] = await db
    .select({ id: auditorProfile.id })
    .from(auditorProfile)
    .where(
      and(
        eq(auditorProfile.id, v.auditorId),
        eq(auditorProfile.orgId, ctx.orgId),
      ),
    );
  if (!profile) {
    return Response.json(
      { error: "Auditor profile not found" },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select({ id: auditResourceAllocation.id })
    .from(auditResourceAllocation)
    .where(
      and(
        eq(auditResourceAllocation.auditId, auditId),
        eq(auditResourceAllocation.auditorId, v.auditorId),
      ),
    );
  if (existing) {
    return Response.json(
      {
        error: "This auditor is already allocated to the audit",
        detailCode: "already_linked",
      },
      { status: 409 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(auditResourceAllocation)
      .values({
        orgId: ctx.orgId,
        auditId,
        auditorId: v.auditorId,
        role: v.role,
        plannedHours: v.plannedHours.toString(),
        startDate: v.startDate ?? null,
        endDate: v.endDate ?? null,
      })
      .returning();
    return row;
  });
  return Response.json({ data: created }, { status: 201 });
});
