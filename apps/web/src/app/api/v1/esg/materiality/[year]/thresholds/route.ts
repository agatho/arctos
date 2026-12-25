import { db, materialityAssessment, materialityIro } from "@grc/db";
import { requireModule } from "@grc/auth";
import { updateMaterialityThresholdsSchema } from "@grc/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  ensureIroContainer,
  loadMaterialityYear,
  lockedResponse,
  parseReportingYear,
  readScoreThreshold,
} from "@/lib/esg-materiality-iro";

// /api/v1/esg/materiality/[year]/thresholds — [OP-356] the financial and
// impact score thresholds of a year's IROs. They live on the IRO container
// (materiality_assessment), and compute_materiality_score() sets
// materiality_iro.is_material from them. Since OP-536 the container is
// created on demand with 50/50 and no route could change it, so every
// organisation assessed against the same fixed bar.
//
// Only admin, risk_manager and esg_manager set the bar (like /finalize);
// contributors record IROs against it. A completed assessment is locked.

const SET_ROLES = ["admin", "risk_manager", "esg_manager"] as const;

/** GET — the thresholds in force (50/50 while the year has no container). */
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

  const [container] = await db
    .select({
      financialThreshold: materialityAssessment.financialThreshold,
      impactThreshold: materialityAssessment.impactThreshold,
    })
    .from(materialityAssessment)
    .where(
      and(
        eq(materialityAssessment.orgId, ctx.orgId),
        eq(materialityAssessment.reportingPeriodYear, reportingYear),
      ),
    )
    .orderBy(
      asc(materialityAssessment.createdAt),
      asc(materialityAssessment.id),
    )
    .limit(1);

  return Response.json({
    data: {
      financialThreshold: readScoreThreshold(container?.financialThreshold),
      impactThreshold: readScoreThreshold(container?.impactThreshold),
    },
  });
});

/**
 * PUT — set both thresholds. Every container of the year gets them, and the
 * year's IROs are re-evaluated in the same transaction (the trigger runs on
 * update), so `isMaterial` matches the new bar immediately.
 */
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const ctx = await withAuth(...SET_ROLES);
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const reportingYear = parseReportingYear((await params).year);
  if (reportingYear === null) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }

  const body = updateMaterialityThresholdsSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const { financialThreshold, impactThreshold } = body.data;

  const year = await loadMaterialityYear(ctx.orgId, reportingYear);
  if (!year) {
    return Response.json({ error: "Assessment not found" }, { status: 404 });
  }
  if (year.status === "completed") return lockedResponse();

  const result = await withAuditContext(ctx, async (tx) => {
    await ensureIroContainer(tx, ctx.orgId, ctx.userId, reportingYear);
    const containers = await tx
      .update(materialityAssessment)
      .set({
        financialThreshold: { scoreThreshold: financialThreshold },
        impactThreshold: { scoreThreshold: impactThreshold },
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(materialityAssessment.orgId, ctx.orgId),
          eq(materialityAssessment.reportingPeriodYear, reportingYear),
        ),
      )
      .returning({ id: materialityAssessment.id });

    const iros = await tx
      .update(materialityIro)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(materialityIro.orgId, ctx.orgId),
          inArray(
            materialityIro.assessmentId,
            containers.map((c) => c.id),
          ),
        ),
      )
      .returning({ isMaterial: materialityIro.isMaterial });

    return {
      financialThreshold,
      impactThreshold,
      iroCount: iros.length,
      materialCount: iros.filter((i) => i.isMaterial).length,
    };
  });

  return Response.json({ data: result });
});
