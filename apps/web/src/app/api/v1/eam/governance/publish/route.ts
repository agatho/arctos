import { requireModule } from "@grc/auth";
import { governanceTransitionSchema } from "@grc/shared";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { applyGovernanceAction } from "@/lib/eam-governance";
import { invalidUuidParam, isUuidParam } from "@/lib/query-schema";

// POST /api/v1/eam/governance/publish — Governance state transition
//
// [OP-394] The lifecycle lives in lib/eam-governance.ts, shared with the bulk
// route: an approved element can be archived again, an admin may review, the
// person who submitted an element may not.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const elementId = url.searchParams.get("elementId");
  if (!elementId)
    return Response.json({ error: "elementId required" }, { status: 400 });
  if (!isUuidParam(elementId)) return invalidUuidParam(req, "elementId");

  const body = await req.json();
  const parsed = governanceTransitionSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });

  const [outcome] = await applyGovernanceAction(
    ctx,
    [elementId],
    parsed.data.action,
    parsed.data.justification,
  );
  if (!outcome!.success) {
    const error = outcome!.error ?? "not allowed";
    const status =
      error === "not_found"
        ? 404
        : error.startsWith("cannot")
          ? 409
          : error.startsWith("a justification")
            ? 422
            : 403;
    return Response.json(
      { error: error === "not_found" ? "Element not found" : error },
      { status },
    );
  }

  return Response.json({
    data: {
      elementId,
      fromStatus: outcome!.fromStatus,
      toStatus: outcome!.toStatus,
      action: parsed.data.action,
    },
  });
});
