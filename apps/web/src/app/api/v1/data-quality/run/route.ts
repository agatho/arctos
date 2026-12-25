import { db, dataValidationRule } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { runDataQualityRule } from "@/lib/data-quality";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/data-quality/run — evaluate every active rule of the
// organisation now (the same work the nightly `data-quality-check` job does).
const MAX_RULES = 200;

export const POST = withErrorHandler(async function POST() {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const rules = await db
    .select()
    .from(dataValidationRule)
    .where(
      and(
        eq(dataValidationRule.orgId, ctx.orgId),
        eq(dataValidationRule.isActive, true),
      ),
    )
    .limit(MAX_RULES);

  let failed = 0;
  let violations = 0;
  for (const rule of rules) {
    const saved = await runDataQualityRule(ctx, rule);
    if (saved.lastRunStatus === "error") failed += 1;
    else violations += saved.lastViolationCount ?? 0;
  }
  return Response.json({
    data: { rules: rules.length, failed, violations },
  });
});
