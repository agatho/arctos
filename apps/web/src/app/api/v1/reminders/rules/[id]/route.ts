import { db, reminderRule } from "@grc/db";
import {
  REMINDER_CHANNELS,
  REMINDER_CONDITION_TYPES,
  reminderRuleProblems,
  updateReminderRuleSchema,
  workflowEntityTypeSchema,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext } from "@/lib/api";
import { at, readJsonBody, toReminderRuleDto } from "@/lib/admin-workflows";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] One reminder rule. The entity type is the rule's identity and
// stays fixed; everything else can change and is re-validated as a whole.

type Params = { params: Promise<{ id: string }> };

// PATCH /api/v1/reminders/rules/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = updateReminderRuleSchema.parse(await readJsonBody(req));

  const [row] = await db
    .select()
    .from(reminderRule)
    .where(and(eq(reminderRule.id, id), eq(reminderRule.orgId, ctx.orgId)));
  if (!row) {
    return problem.notFound({ ...at(req), detail: "Reminder rule not found" });
  }

  const merged = z
    .object({
      entityType: workflowEntityTypeSchema,
      conditionType: z.enum(REMINDER_CONDITION_TYPES),
      conditionField: z.string(),
      channel: z.enum(REMINDER_CHANNELS),
    })
    .safeParse({
      entityType: row.entityType,
      conditionType: body.conditionType ?? row.conditionType,
      conditionField:
        (body.conditionType ?? row.conditionType) === "no_activity"
          ? "updated_at"
          : (body.conditionField ?? row.conditionField),
      channel: body.channel ?? row.channel,
    });
  const problems = merged.success
    ? reminderRuleProblems(merged.data)
    : ["This rule has a legacy configuration and can only be deleted"];
  if (problems.length > 0) {
    return problem.validation({
      ...at(req),
      detail: "The rule is not valid with these changes",
      errors: problems.map((message) => ({ path: "conditionField", message })),
    });
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [saved] = await tx
      .update(reminderRule)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(merged.success
          ? {
              conditionType: merged.data.conditionType,
              conditionField: merged.data.conditionField,
              channel: merged.data.channel,
            }
          : {}),
        ...(body.conditionValue !== undefined
          ? { conditionValue: body.conditionValue }
          : {}),
        ...(body.template !== undefined
          ? { template: body.template || null }
          : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      })
      .where(and(eq(reminderRule.id, id), eq(reminderRule.orgId, ctx.orgId)))
      .returning();
    return saved;
  });
  return Response.json({ data: updated ? toReminderRuleDto(updated) : null });
});

// DELETE /api/v1/reminders/rules/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const deleted = await withAuditContext(ctx, async (tx) =>
    tx
      .delete(reminderRule)
      .where(and(eq(reminderRule.id, id), eq(reminderRule.orgId, ctx.orgId)))
      .returning({ id: reminderRule.id }),
  );
  if (deleted.length === 0) {
    return problem.notFound({ ...at(req), detail: "Reminder rule not found" });
  }
  return Response.json({ data: { id, deleted: true } });
});
