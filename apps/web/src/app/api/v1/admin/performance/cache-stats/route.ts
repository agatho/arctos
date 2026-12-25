import { withAuth } from "@/lib/api";
import type { CacheStatsResponse } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/admin/performance/cache-stats — Redis cache hit/miss stats
export const GET = withErrorHandler(async function GET(_req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  // [OP-414] This returned zeros ("In production, this would read from a
  // shared DashboardCache instance") that the page showed as a measured hit
  // rate of 0 %. No route uses DashboardCache, so there is nothing to
  // measure; the answer says so.
  const stats: CacheStatsResponse = {
    configured: false,
    totalKeys: 0,
    totalHits: 0,
    totalMisses: 0,
    overallHitRate: 0,
    memoryUsedMb: 0,
    entries: [],
  };
  return Response.json({ data: stats });
});
