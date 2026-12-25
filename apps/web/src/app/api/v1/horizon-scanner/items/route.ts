import { db, horizonScanItem } from "@grc/db";
import { horizonItemQuerySchema } from "@grc/shared";
import { eq, and, desc, sql, gte } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "dpo",
    "risk_manager",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;
  const url = new URL(req.url);
  const query = horizonItemQuerySchema.safeParse(
    Object.fromEntries(url.searchParams),
  );
  if (!query.success)
    return Response.json(
      { error: "Invalid query", details: query.error.flatten() },
      { status: 422 },
    );

  const {
    page,
    limit,
    classification,
    itemType,
    status,
    jurisdiction,
    since,
    framework,
  } = query.data;
  const offset = (page - 1) * limit;
  const conditions = [eq(horizonScanItem.orgId, ctx.orgId)];
  if (classification)
    conditions.push(eq(horizonScanItem.classification, classification));
  if (itemType) conditions.push(eq(horizonScanItem.itemType, itemType));
  if (status) conditions.push(eq(horizonScanItem.status, status));
  if (jurisdiction)
    conditions.push(eq(horizonScanItem.jurisdiction, jurisdiction));
  if (since) conditions.push(gte(horizonScanItem.publishedAt, new Date(since)));
  // [ARCTOS-FULL-2026-08-31 / Wave 4b-4 · OP-176] `framework` was extracted
  // and translated into no condition at all: anyone filtering by a framework
  // got the unfiltered list — including `total`, which did not know the
  // filter either. `affected_frameworks` is `text[]`, so the condition is
  // a containment check (the same form as in `assets/route.ts` for
  // `visible_in_modules`).
  if (framework)
    conditions.push(
      sql`${horizonScanItem.affectedFrameworks} @> ARRAY[${framework}]::text[]`,
    );

  const [rows, countResult] = await Promise.all([
    db
      .select()
      .from(horizonScanItem)
      .where(and(...conditions))
      .orderBy(desc(horizonScanItem.publishedAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)` })
      .from(horizonScanItem)
      .where(and(...conditions)),
  ]);
  return Response.json({
    data: rows,
    pagination: { page, limit, total: Number(countResult[0]?.count ?? 0) },
  });
});
