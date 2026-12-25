import { db, esgMaterialityAssessment } from "@grc/db";
import { createMaterialityAssessmentSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, desc, count } from "drizzle-orm";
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

// [OP-536] The list and the create flow work on esg_materiality_assessment,
// the table the detail page, the topics, the votes, the matrix, finalize,
// the ESG dashboard, the report export and the completeness check read.
// Until now they used materiality_assessment, so a year created here showed
// in the list and answered 404 on its own detail page. Migration 0537 carries
// the years that exist only in materiality_assessment over; that table stays
// the container of the IRO rows read by /esg/materiality/[year]/iro.

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "esg_manager",
    "esg_contributor",
    "process_owner",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const url = new URL(req.url);
  const { page, limit, offset } = paginate(url.searchParams);
  const rows = await db
    .select()
    .from(esgMaterialityAssessment)
    .where(eq(esgMaterialityAssessment.orgId, ctx.orgId))
    .orderBy(desc(esgMaterialityAssessment.reportingYear))
    .limit(limit)
    .offset(offset);
  // [OP-369] The total was the length of this page.
  const [{ total }] = await db
    .select({ total: count() })
    .from(esgMaterialityAssessment)
    .where(eq(esgMaterialityAssessment.orgId, ctx.orgId));
  return paginatedResponse(rows, total, page, limit);
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "esg_manager",
    "esg_contributor",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const body = createMaterialityAssessmentSchema.safeParse(await req.json());
  if (!body.success)
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );

  // One assessment per organisation and reporting year (ema_org_year_idx).
  const [existing] = await db
    .select({ id: esgMaterialityAssessment.id })
    .from(esgMaterialityAssessment)
    .where(
      and(
        eq(esgMaterialityAssessment.orgId, ctx.orgId),
        eq(esgMaterialityAssessment.reportingYear, body.data.reportingYear),
      ),
    );
  if (existing) {
    return Response.json(
      {
        error: `An assessment for ${body.data.reportingYear} already exists`,
        code: "materiality_year_exists",
      },
      { status: 409 },
    );
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(esgMaterialityAssessment)
      .values({
        orgId: ctx.orgId,
        reportingYear: body.data.reportingYear,
        status: "draft",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  return Response.json({ data: created }, { status: 201 });
});
