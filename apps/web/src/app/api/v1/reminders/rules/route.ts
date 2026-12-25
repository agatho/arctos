import { db, reminderRule } from "@grc/db";
import { createReminderRuleSchema } from "@grc/shared";
import { count, desc, eq } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { at, readJsonBody, toReminderRuleDto } from "@/lib/admin-workflows";
import { problem } from "@/lib/api-errors";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Reminder rules — "notify the owner N days before / after a date
// field of a record", evaluated daily by the worker job `reminder-rules`.

// GET /api/v1/reminders/rules
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset } = paginate(req);
  const where = eq(reminderRule.orgId, ctx.orgId);
  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(reminderRule)
      .where(where)
      .orderBy(desc(reminderRule.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(reminderRule).where(where),
  ]);
  return paginatedResponse(rows.map(toReminderRuleDto), total, page, limit);
});

// POST /api/v1/reminders/rules
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createReminderRuleSchema.parse(await readJsonBody(req));
  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(reminderRule)
      .values({
        orgId: ctx.orgId,
        name: body.name,
        entityType: body.entityType,
        conditionType: body.conditionType,
        conditionField:
          body.conditionType === "no_activity"
            ? "updated_at"
            : body.conditionField,
        conditionValue: body.conditionValue,
        channel: body.channel,
        template: body.template || null,
        isActive: body.isActive,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });
  if (!created) {
    return problem.internal({ ...at(req), detail: "The rule was not stored" });
  }
  return Response.json({ data: toReminderRuleDto(created) }, { status: 201 });
});
