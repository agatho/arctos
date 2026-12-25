import { requireModule } from "@grc/auth";
import { bulkGovernanceSchema } from "@grc/shared";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { applyGovernanceAction } from "@/lib/eam-governance";

// POST /api/v1/eam/governance/bulk — Bulk governance actions
//
// [OP-394] Set every listed element to the action's status without looking
// at its current one, and reported every element as a success. The same
// lifecycle as the single route applies now; each element reports its own
// outcome, and only the allowed ones change.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = bulkGovernanceSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });

  const { elementIds, action, justification } = parsed.data;
  const results = await applyGovernanceAction(
    ctx,
    [...new Set(elementIds)],
    action,
    justification,
  );

  return Response.json({
    data: {
      results,
      processedCount: results.filter((r) => r.success).length,
    },
  });
});
