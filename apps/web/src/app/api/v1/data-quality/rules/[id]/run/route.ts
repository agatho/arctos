import { db, dataValidationRule } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { at } from "@/lib/admin-workflows";
import { runDataQualityRule, toDataQualityRuleDto } from "@/lib/data-quality";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/data-quality/rules/:id/run — evaluate one rule now.
// Inactive rules can be run too: that is how a rule is tried before it is
// switched on.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select()
    .from(dataValidationRule)
    .where(
      and(
        eq(dataValidationRule.id, id),
        eq(dataValidationRule.orgId, ctx.orgId),
      ),
    );
  if (!row) {
    return problem.notFound({
      ...at(req),
      detail: "Data-quality rule not found",
    });
  }
  const evaluated = await runDataQualityRule(ctx, row);
  return Response.json({ data: toDataQualityRuleDto(evaluated) });
});
