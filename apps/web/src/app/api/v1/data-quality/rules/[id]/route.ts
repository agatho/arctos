import { db, dataValidationRule } from "@grc/db";
import {
  DATA_QUALITY_RULE_TYPES,
  dataQualityConfigurationSchema,
  dataQualityRuleProblems,
  updateDataQualityRuleSchema,
  workflowEntityTypeSchema,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { at, readJsonBody } from "@/lib/admin-workflows";
import { toDataQualityRuleDto } from "@/lib/data-quality";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] One data-quality rule. Entity type, field and rule type are the
// rule's identity and stay fixed; name, configuration, severity and the
// active flag can change.

type Params = { params: Promise<{ id: string }> };

// PATCH /api/v1/data-quality/rules/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = updateDataQualityRuleSchema.parse(await readJsonBody(req));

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

  if (body.configuration !== undefined) {
    const entityType = workflowEntityTypeSchema.safeParse(row.entityType);
    const ruleType = (DATA_QUALITY_RULE_TYPES as readonly string[]).includes(
      row.ruleType,
    )
      ? (row.ruleType as (typeof DATA_QUALITY_RULE_TYPES)[number])
      : null;
    const problems =
      entityType.success && ruleType
        ? dataQualityRuleProblems({
            entityType: entityType.data,
            fieldName: row.fieldName,
            ruleType,
            configuration: dataQualityConfigurationSchema.parse(
              body.configuration,
            ),
          })
        : ["This rule has a legacy type and can only be deleted"];
    if (problems.length > 0) {
      return problem.validation({
        ...at(req),
        detail: "The configuration does not fit the rule",
        errors: problems.map((message) => ({ path: "configuration", message })),
      });
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [saved] = await tx
      .update(dataValidationRule)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.configuration !== undefined
          ? { configuration: body.configuration }
          : {}),
        ...(body.severity !== undefined ? { severity: body.severity } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        updatedAt: new Date(),
        updatedBy: ctx.userId,
      })
      .where(
        and(
          eq(dataValidationRule.id, id),
          eq(dataValidationRule.orgId, ctx.orgId),
        ),
      )
      .returning();
    return saved;
  });
  return Response.json({
    data: updated ? toDataQualityRuleDto(updated) : null,
  });
});

// DELETE /api/v1/data-quality/rules/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const deleted = await withAuditContext(ctx, async (tx) =>
    tx
      .delete(dataValidationRule)
      .where(
        and(
          eq(dataValidationRule.id, id),
          eq(dataValidationRule.orgId, ctx.orgId),
        ),
      )
      .returning({ id: dataValidationRule.id }),
  );
  if (deleted.length === 0) {
    return problem.notFound({
      ...at(req),
      detail: "Data-quality rule not found",
    });
  }
  return Response.json({ data: { id, deleted: true } });
});
