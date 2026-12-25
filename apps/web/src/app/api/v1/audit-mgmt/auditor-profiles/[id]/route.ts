import { db, auditorProfile, user } from "@grc/db";
import { updateAuditorProfileSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

/** Same rule as the list route: the hourly rate is for admin and CAE only. */
function mayReadRate(roles: readonly string[] | undefined): boolean {
  return (roles ?? []).some((r) => r === "admin" || r === "cae");
}

// GET /api/v1/audit-mgmt/auditor-profiles/:id
//
// [OP-354] One auditor profile with the person's name, for the edit form of
// the resource planning page. Same roles as the list.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [row] = await db
    .select({ profile: auditorProfile, name: user.name, email: user.email })
    .from(auditorProfile)
    .innerJoin(user, eq(user.id, auditorProfile.userId))
    .where(and(eq(auditorProfile.id, id), eq(auditorProfile.orgId, ctx.orgId)));
  if (!row) {
    return Response.json(
      { error: "Auditor profile not found" },
      { status: 404 },
    );
  }

  const { hourlyRate, ...rest } = row.profile;
  return Response.json({
    data: {
      ...rest,
      ...(mayReadRate(ctx.roles) ? { hourlyRate } : {}),
      name: row.name ?? row.email,
    },
  });
});

// PATCH /api/v1/audit-mgmt/auditor-profiles/:id
//
// [OP-354] Changes an auditor profile. There was no route:
// `updateAuditorProfileSchema` lay unused, and seniority, capacity, skills,
// certifications and notes stayed as they were created. Admin only, like
// creating a profile. Only the fields in the body change; the person of a
// profile cannot be swapped (unknown keys, `userId` included, are 422).
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = updateAuditorProfileSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const { hourlyRate, ...fields } = body.data;
  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(auditorProfile)
      .set({
        ...fields,
        ...(hourlyRate !== undefined
          ? { hourlyRate: hourlyRate === null ? null : hourlyRate.toString() }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(eq(auditorProfile.id, id), eq(auditorProfile.orgId, ctx.orgId)),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json(
      { error: "Auditor profile not found" },
      { status: 404 },
    );
  }
  return Response.json({ data: updated });
});
