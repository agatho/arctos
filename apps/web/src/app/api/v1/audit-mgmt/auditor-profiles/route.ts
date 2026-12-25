import { db, auditorProfile } from "@grc/db";
import { createAuditorProfileSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, desc, count } from "drizzle-orm";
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

// GET /api/v1/audit-mgmt/auditor-profiles
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(new URL(req.url).searchParams);

  const rows = await db
    .select()
    .from(auditorProfile)
    .where(eq(auditorProfile.orgId, ctx.orgId))
    .orderBy(desc(auditorProfile.createdAt))
    .limit(limit)
    .offset(offset);

  // Strip hourlyRate for non-CAE/admin users
  const userRoles = ctx.roles ?? [];
  const isCAEorAdmin = userRoles.includes("admin") || userRoles.includes("cae");
  const sanitized = rows.map((r) => {
    if (!isCAEorAdmin) {
      const { hourlyRate: _, ...rest } = r;
      return rest;
    }
    return r;
  });

  // [OP-369] The total was the length of this page.
  const [{ total }] = await db
    .select({ total: count() })
    .from(auditorProfile)
    .where(eq(auditorProfile.orgId, ctx.orgId));
  return paginatedResponse(sanitized, total, page, limit);
});
// POST /api/v1/audit-mgmt/auditor-profiles
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createAuditorProfileSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(auditorProfile)
      .values({
        orgId: ctx.orgId,
        userId: body.data.userId,
        seniority: body.data.seniority,
        certifications: body.data.certifications ?? [],
        skills: body.data.skills ?? [],
        availableHoursYear: body.data.availableHoursYear,
        hourlyRate: body.data.hourlyRate?.toString(),
        team: body.data.team,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
