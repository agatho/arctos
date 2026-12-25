import { db, wbCase, wbProtectionCase } from "@grc/db";
import { createProtectionCaseSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, desc, count, inArray } from "drizzle-orm";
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
  WB_HANDLER_ROLES,
  WB_READ_ROLES,
  assignedCases,
  caseInOrg,
  denyCaseAccess,
  handlesCases,
  redactFor,
} from "@/lib/whistleblowing-access";

// #WAVE13-RBAC-03: see /whistleblowing/investigations/route.ts — same HinSchG
// confidentiality rationale; risk_manager swapped for the officer set.
//
// [OP-381] The auditor reads only, and without the reporter's identity
// (reporter user id and reference) or the conclusion reason.

// GET /api/v1/whistleblowing/protection
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(...WB_READ_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(new URL(req.url).searchParams);
  // [OP-399] An ombudsperson sees the protection cases of assigned cases.
  const scope = await assignedCases(ctx);
  if (scope !== null && scope.size === 0) {
    return paginatedResponse([], 0, page, limit);
  }
  const where =
    scope === null
      ? eq(wbProtectionCase.orgId, ctx.orgId)
      : and(
          eq(wbProtectionCase.orgId, ctx.orgId),
          inArray(wbProtectionCase.caseId, [...scope.keys()]),
        );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ protection: wbProtectionCase, caseNumber: wbCase.caseNumber })
      .from(wbProtectionCase)
      .innerJoin(wbCase, eq(wbCase.id, wbProtectionCase.caseId))
      .where(where)
      .orderBy(desc(wbProtectionCase.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(wbProtectionCase).where(where),
  ]);

  const handler = handlesCases(ctx.roles);
  return paginatedResponse(
    rows.map((r) => ({
      ...redactFor(r.protection, handler, [
        "reporterUserId",
        "reporterReference",
        "conclusionReason",
      ]),
      caseNumber: r.caseNumber,
    })),
    total,
    page,
    limit,
  );
});

// POST /api/v1/whistleblowing/protection
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...WB_HANDLER_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const body = createProtectionCaseSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );

  if (!(await caseInOrg(ctx.orgId, body.data.caseId))) {
    return Response.json({ error: "Case not found" }, { status: 404 });
  }
  const denied = await denyCaseAccess(
    ctx,
    body.data.caseId,
    "handle",
    "open_protection",
  );
  if (denied) return denied;

  // [OP-381] next_review_date was never set, so no protection case ever
  // came up for its monitoring review: start date plus the frequency.
  const next = new Date(`${body.data.protectionStartDate}T00:00:00Z`);
  next.setUTCMonth(
    next.getUTCMonth() +
      (body.data.monitoringFrequency === "quarterly" ? 3 : 1),
  );

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(wbProtectionCase)
      .values({
        orgId: ctx.orgId,
        caseId: body.data.caseId,
        reporterReference: body.data.reporterReference,
        reporterUserId: body.data.reporterUserId,
        protectionStartDate: body.data.protectionStartDate,
        monitoringFrequency: body.data.monitoringFrequency,
        nextReviewDate: next.toISOString().slice(0, 10),
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
