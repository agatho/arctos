import { db, soaEntry, catalogEntry } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, or } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

interface PriorityRecommendation {
  rank: number;
  catalogCode: string;
  catalogTitle: string;
  // [OP-492] Both languages, so the page shows the one of its locale.
  catalogTitleDe: string | null;
  catalogTitleEn: string | null;
  implementation: string;
  reason: string;
  estimatedEffort: string;
}

// POST /api/v1/isms/certification/ai-priority — AI prioritization of gaps
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // Get top gaps (not implemented controls)
  const gaps = await db
    .select({
      catalogCode: catalogEntry.code,
      catalogTitleDe: catalogEntry.nameDe,
      catalogTitleEn: catalogEntry.name,
      implementation: soaEntry.implementation,
      catalogLevel: catalogEntry.level,
    })
    .from(soaEntry)
    .leftJoin(catalogEntry, eq(soaEntry.catalogEntryId, catalogEntry.id))
    .where(
      and(
        eq(soaEntry.orgId, ctx.orgId),
        or(
          eq(soaEntry.applicability, "applicable"),
          eq(soaEntry.applicability, "partially_applicable"),
        ),
        or(
          eq(soaEntry.implementation, "not_implemented"),
          eq(soaEntry.implementation, "planned"),
        ),
      ),
    )
    .orderBy(catalogEntry.sortOrder)
    .limit(50);

  // Rule-based prioritization (deterministic, no external AI call needed)
  // Priority = not_implemented > planned, lower level (more fundamental) > higher
  const scored = gaps.map((g) => ({
    ...g,
    priority:
      (g.implementation === "not_implemented" ? 100 : 50) +
      (5 - (g.catalogLevel ?? 3)) * 10,
  }));

  scored.sort((a, b) => b.priority - a.priority);

  const priorities: PriorityRecommendation[] = scored
    .slice(0, 3)
    .map((g, i) => ({
      rank: i + 1,
      catalogCode: g.catalogCode ?? "",
      catalogTitle: g.catalogTitleDe ?? g.catalogTitleEn ?? "",
      catalogTitleDe: g.catalogTitleDe ?? null,
      catalogTitleEn: g.catalogTitleEn ?? null,
      implementation: g.implementation ?? "not_implemented",
      reason:
        g.implementation === "not_implemented"
          ? "This control is not implemented yet and is highly relevant for certification."
          : "This control is planned but should be implemented with priority.",
      // [OP-532] A value, not a sentence: the page translates it.
      estimatedEffort:
        g.catalogLevel && g.catalogLevel <= 2
          ? ("high" as const)
          : ("medium" as const),
    }));

  return Response.json({
    data: {
      priorities,
      totalGaps: gaps.length,
      analyzedAt: new Date().toISOString(),
    },
  });
});
