import { db, dataValidationRule } from "@grc/db";
import { createDataQualityRuleSchema } from "@grc/shared";
import { count, desc, eq } from "drizzle-orm";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { at, readJsonBody } from "@/lib/admin-workflows";
import {
  dataQualityStats,
  runDataQualityRule,
  toDataQualityRuleDto,
} from "@/lib/data-quality";
import { problem } from "@/lib/api-errors";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Data-quality rules (table data_validation_rule): plausibility
// checks over a field of an entity type — range, pattern, required, unique.
// Evaluated on demand (…/run) and nightly by the worker job
// `data-quality-check`.

// GET /api/v1/data-quality/rules — rules plus the page's KPIs in `stats`
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset } = paginate(req);
  const where = eq(dataValidationRule.orgId, ctx.orgId);
  const [rows, [{ value: total }], all] = await Promise.all([
    db
      .select()
      .from(dataValidationRule)
      .where(where)
      .orderBy(desc(dataValidationRule.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(dataValidationRule).where(where),
    db.select().from(dataValidationRule).where(where),
  ]);

  return Response.json({
    data: rows.map(toDataQualityRuleDto),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    stats: dataQualityStats(all),
  });
});

// POST /api/v1/data-quality/rules — define a rule; an active rule is
// evaluated immediately so the page shows real figures from the start.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createDataQualityRuleSchema.parse(await readJsonBody(req));
  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(dataValidationRule)
      .values({
        orgId: ctx.orgId,
        name: body.name,
        description: body.description ?? null,
        entityType: body.entityType,
        fieldName: body.fieldName,
        ruleType: body.ruleType,
        configuration: body.configuration,
        severity: body.severity,
        isActive: body.isActive,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();
    return row;
  });
  if (!created) {
    return problem.internal({ ...at(req), detail: "The rule was not stored" });
  }
  const evaluated = created.isActive
    ? await runDataQualityRule(ctx, created)
    : created;
  return Response.json(
    { data: toDataQualityRuleDto(evaluated) },
    { status: 201 },
  );
});
