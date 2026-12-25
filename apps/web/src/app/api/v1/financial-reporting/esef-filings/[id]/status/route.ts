import { esefFiling } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import {
  ESEF_FILING_TRANSITIONS,
  esefFilingStatusSchema,
  isAllowedTransition,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { loadEsefFiling, presentEsefFiling } from "@/lib/esef-filing";
import {
  conflict,
  invalidTransition,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] POST /api/v1/financial-reporting/esef-filings/:id/status
//
// draft -> in_review (needs a passed validation) -> filed | rejected | draft,
// rejected -> draft. Filing records the time and the officially appointed
// mechanism it went to.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = esefFilingStatusSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);
  const to = body.data.status;

  const filing = await loadEsefFiling(ctx.orgId, id);
  if (!filing) return notFound("ESEF filing");
  if (!isAllowedTransition(ESEF_FILING_TRANSITIONS, filing.status, to)) {
    return invalidTransition(filing.status, to);
  }
  if (
    to === "in_review" &&
    filing.validationStatus !== "validated" &&
    filing.validationStatus !== "warnings"
  ) {
    return conflict("The filing must pass validation before review");
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(esefFiling)
      .set({
        status: to,
        ...(to === "filed"
          ? { filedAt: new Date(), filedTo: body.data.filedTo }
          : {}),
      })
      .where(and(eq(esefFiling.id, id), eq(esefFiling.orgId, ctx.orgId)))
      .returning();
    return row;
  });

  const { xhtmlContent: _omit, ...rest } = updated;
  return Response.json({ data: presentEsefFiling(rest) });
});
