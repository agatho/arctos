import { db, dmnDecision, processStep } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNotNull, isNull, inArray } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/processes/:id/dmn-links — DMN decisions linked to process steps
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner", "viewer");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id: processId } = await params;

  // Find DMN decisions linked to steps of this process
  //
  // [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-077] `processId` was extracted
  // and NEVER used in the query: the route under
  // `/processes/:id/dmn-links` returned every DMN decision of the
  // organisation that was bound to any process step — i.e. also the
  // decisions of OTHER processes. No tenant leak (`org_id` was set), but
  // the response answered a different question from the one the URL asks.
  // It became visible as a dead binding.
  const steps = await db
    .select({ id: processStep.id })
    .from(processStep)
    .where(
      and(
        eq(processStep.orgId, ctx.orgId),
        eq(processStep.processId, processId),
      ),
    );
  const stepIds = steps.map((s) => s.id);

  const decisions = stepIds.length
    ? await db
        .select()
        .from(dmnDecision)
        .where(
          and(
            eq(dmnDecision.orgId, ctx.orgId),
            isNull(dmnDecision.deletedAt),
            isNotNull(dmnDecision.linkedProcessStepId),
            inArray(dmnDecision.linkedProcessStepId, stepIds),
          ),
        )
    : [];

  return Response.json({ data: decisions });
});
