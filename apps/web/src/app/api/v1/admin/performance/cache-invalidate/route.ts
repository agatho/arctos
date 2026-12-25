import { withAuth } from "@/lib/api";
import { cacheInvalidateSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/admin/performance/cache-invalidate — Manual cache invalidation
//
// [OP-414] This answered "Cache invalidation completed" with keysRemoved 0
// ("In production, use the DashboardCache.invalidateForOrg() method"). No
// route uses DashboardCache, so there is no cache to clear; the route says
// so instead of confirming an action that did not happen.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = cacheInvalidateSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  return Response.json(
    {
      error: "Not implemented",
      detail:
        "No dashboard cache is configured in this build, so there is nothing to invalidate.",
    },
    { status: 501 },
  );
});
