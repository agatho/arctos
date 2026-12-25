import {
  db,
  materialityAssessment,
  materialityStakeholderEngagement,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { createStakeholderEngagementSchema } from "@grc/shared";
import { and, asc, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  IRO_WRITE_ROLES,
  engagementColumns,
  ensureIroContainer,
  iroIdsOfYear,
  loadMaterialityYear,
  lockedResponse,
  parseReportingYear,
} from "@/lib/esg-materiality-iro";

/**
 * GET /api/v1/esg/materiality/[year]/engagements — [OP-536] the stakeholder
 * engagements of the year (all IRO containers of the organisation and year).
 */
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const reportingYear = parseReportingYear((await params).year);
  if (reportingYear === null) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  const rows = await db
    .select(engagementColumns)
    .from(materialityStakeholderEngagement)
    .innerJoin(
      materialityAssessment,
      eq(
        materialityAssessment.id,
        materialityStakeholderEngagement.assessmentId,
      ),
    )
    .where(
      and(
        eq(materialityStakeholderEngagement.orgId, ctx.orgId),
        eq(materialityAssessment.orgId, ctx.orgId),
        eq(materialityAssessment.reportingPeriodYear, reportingYear),
      ),
    )
    .orderBy(
      asc(materialityStakeholderEngagement.engagementDate),
      asc(materialityStakeholderEngagement.createdAt),
    );

  return Response.json({ data: rows });
});

/**
 * POST /api/v1/esg/materiality/[year]/engagements — [OP-536] record a
 * stakeholder engagement. Linked IROs must be IROs of the same year.
 */
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth(...IRO_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const reportingYear = parseReportingYear((await params).year);
  if (reportingYear === null) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  const body = createStakeholderEngagementSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const year = await loadMaterialityYear(ctx.orgId, reportingYear);
  if (!year) {
    return Response.json({ error: "Assessment not found" }, { status: 404 });
  }
  if (year.status === "completed") return lockedResponse();

  const linked = [...new Set(body.data.linkedIroIds ?? [])];
  const known = await iroIdsOfYear(ctx.orgId, reportingYear, linked);
  const unknown = linked.filter((i) => !known.has(i));
  if (unknown.length > 0) {
    return Response.json(
      {
        error: "Linked IROs not found in this assessment",
        details: { linkedIroIds: unknown },
      },
      { status: 422 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const containerId = await ensureIroContainer(
      tx,
      ctx.orgId,
      ctx.userId,
      reportingYear,
    );
    const [row] = await tx
      .insert(materialityStakeholderEngagement)
      .values({
        ...body.data,
        linkedIroIds: linked,
        assessmentId: containerId,
        orgId: ctx.orgId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
