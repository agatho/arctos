import { db, esefFiling, xbrlTaggingInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { validateEsefFiling } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { loadEsefFiling, presentEsefFiling } from "@/lib/esef-filing";
import { conflict, notFound } from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] POST /api/v1/financial-reporting/esef-filings/:id/validate
//
// Runs the structural ESEF checks (`validateEsefFiling` in @grc/shared) over
// the stored filing and the organisation's validated XBRL facts behind it,
// and records the result. Only a draft can be validated — a filing in
// review is frozen.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const filing = await loadEsefFiling(ctx.orgId, id);
  if (!filing) return notFound("ESEF filing");
  if (filing.status !== "draft") {
    return conflict("Only a draft ESEF filing can be validated");
  }

  const [{ facts }] = await db
    .select({ facts: sql<number>`count(*)::int` })
    .from(xbrlTaggingInstance)
    .where(
      and(
        eq(xbrlTaggingInstance.orgId, ctx.orgId),
        inArray(xbrlTaggingInstance.status, ["validated", "final"]),
        // Facts linked to this filing, plus unlinked facts of its year.
        or(
          eq(xbrlTaggingInstance.reportId, filing.id),
          and(
            isNull(xbrlTaggingInstance.reportId),
            like(xbrlTaggingInstance.contextPeriod, `%${filing.fiscalYear}%`),
          ),
        ),
      ),
    );

  const result = validateEsefFiling({
    leiCode: filing.leiCode,
    taxonomyVersion: filing.taxonomyVersion,
    xhtmlContent: filing.xhtmlContent,
    validatedFactCount: facts,
  });

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(esefFiling)
      .set({
        validationStatus: result.status,
        validationErrors: result.issues,
      })
      .where(and(eq(esefFiling.id, id), eq(esefFiling.orgId, ctx.orgId)))
      .returning();
    return row;
  });

  const { xhtmlContent: _omit, ...rest } = updated;
  return Response.json({
    data: { ...presentEsefFiling(rest), issues: result.issues },
  });
});
