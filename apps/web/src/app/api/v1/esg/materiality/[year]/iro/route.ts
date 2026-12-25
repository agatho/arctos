import { db, materialityAssessment, materialityIro } from "@grc/db";
import { requireModule } from "@grc/auth";
import { createIroSchema } from "@grc/shared";
import { and, asc, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  IRO_WRITE_ROLES,
  ensureIroContainer,
  iroColumns,
  loadMaterialityYear,
  lockedResponse,
  parseReportingYear,
} from "@/lib/esg-materiality-iro";

/**
 * GET /api/v1/esg/materiality/[year]/iro
 * The IROs of the year (all containers of the organisation and year), with
 * their ERM sync status.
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
    .select(iroColumns)
    .from(materialityIro)
    .innerJoin(
      materialityAssessment,
      eq(materialityAssessment.id, materialityIro.assessmentId),
    )
    .where(
      and(
        eq(materialityIro.orgId, ctx.orgId),
        eq(materialityAssessment.orgId, ctx.orgId),
        eq(materialityAssessment.reportingPeriodYear, reportingYear),
      ),
    )
    .orderBy(
      asc(materialityIro.esrsTopic),
      asc(materialityIro.iroType),
      asc(materialityIro.createdAt),
    );

  return Response.json({ data: rows });
});

/**
 * POST /api/v1/esg/materiality/[year]/iro — [OP-536] record an IRO.
 * The year's assessment must exist and not be completed; the IRO container
 * (materiality_assessment) is created on demand. is_material is set by the
 * compute_materiality_score() trigger from the container's thresholds.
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

  const body = createIroSchema.safeParse(await req.json());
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

  const created = await withAuditContext(ctx, async (tx) => {
    const containerId = await ensureIroContainer(
      tx,
      ctx.orgId,
      ctx.userId,
      reportingYear,
    );
    const [row] = await tx
      .insert(materialityIro)
      .values({
        ...body.data,
        assessmentId: containerId,
        orgId: ctx.orgId,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
