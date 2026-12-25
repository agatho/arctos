import {
  db,
  auditorProfile,
  auditResourceAllocation,
  auditTimeEntry,
} from "@grc/db";
import { createAuditTimeEntrySchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, desc, eq, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

async function ownProfile(orgId: string, userId: string) {
  const [profile] = await db
    .select({ id: auditorProfile.id })
    .from(auditorProfile)
    .where(
      and(eq(auditorProfile.orgId, orgId), eq(auditorProfile.userId, userId)),
    );
  return profile;
}

// GET /api/v1/audit-mgmt/time-entries — the caller's own time entries,
// newest first, with the audit title.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const profile = await ownProfile(ctx.orgId, ctx.userId);
  if (!profile) return Response.json({ data: [] });

  const rows = await db
    .select({
      id: auditTimeEntry.id,
      auditId: auditTimeEntry.auditId,
      // Qualified by hand: drizzle leaves the columns of a single-table select
      // unqualified, and inside this subquery that would be ambiguous.
      auditTitle: sql<string>`(SELECT a.title FROM audit a WHERE a.id = "audit_time_entry"."audit_id")`,
      workDate: auditTimeEntry.workDate,
      hours: auditTimeEntry.hours,
      description: auditTimeEntry.description,
    })
    .from(auditTimeEntry)
    .where(
      and(
        eq(auditTimeEntry.orgId, ctx.orgId),
        eq(auditTimeEntry.auditorId, profile.id),
      ),
    )
    .orderBy(desc(auditTimeEntry.workDate))
    .limit(100);
  return Response.json({ data: rows });
});

// POST /api/v1/audit-mgmt/time-entries
//
// [OP-375] An auditor logs hours worked on an audit. There was no route:
// audit_time_entry and createAuditTimeEntrySchema existed unused, and the
// actual hours of an allocation were never anything but 0. Hours are logged
// for the caller's own auditor profile and only on an audit the profile is
// allocated to; the allocation's actual hours are recomputed from all its
// time entries in the same transaction, so they cannot drift from them.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createAuditTimeEntrySchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  if (body.data.workDate > new Date().toISOString().slice(0, 10)) {
    return Response.json(
      { error: "workDate must not be in the future" },
      { status: 422 },
    );
  }

  const profile = await ownProfile(ctx.orgId, ctx.userId);
  if (!profile) {
    return Response.json(
      {
        error: "You have no auditor profile in this organization",
        detailCode: "auditor_profile_missing",
      },
      { status: 403 },
    );
  }

  const [allocation] = await db
    .select({ id: auditResourceAllocation.id })
    .from(auditResourceAllocation)
    .where(
      and(
        eq(auditResourceAllocation.orgId, ctx.orgId),
        eq(auditResourceAllocation.auditId, body.data.auditId),
        eq(auditResourceAllocation.auditorId, profile.id),
      ),
    );
  if (!allocation) {
    return Response.json(
      {
        error: "You are not allocated to this audit",
        detailCode: "not_allocated_to_audit",
      },
      { status: 422 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(auditTimeEntry)
      .values({
        orgId: ctx.orgId,
        auditorId: profile.id,
        auditId: body.data.auditId,
        workDate: body.data.workDate,
        hours: body.data.hours.toString(),
        description: body.data.description,
        createdBy: ctx.userId,
      })
      .returning();
    await tx
      .update(auditResourceAllocation)
      .set({
        actualHours: sql`(SELECT COALESCE(sum(te.hours), 0) FROM audit_time_entry te
                           WHERE te.auditor_id = ${profile.id}
                             AND te.audit_id = ${body.data.auditId})`,
      })
      .where(eq(auditResourceAllocation.id, allocation.id));
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
