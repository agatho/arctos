import { db, grcTimeEntry, user } from "@grc/db";
import {
  budgetTimeQuerySchema,
  recordBudgetTimeEntrySchema,
} from "@grc/shared";
import { and, count, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { problem } from "@/lib/api-errors";
import { departmentOf, TIME_RECORDING_ROLES } from "@/lib/budget/time-analysis";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-471] Time tracking of the budget section (page budget/time). The path
// used to fall through to budget/[year] and answer "Invalid year".
//
// Anyone who does GRC work can record their own hours, so the role set is
// wider than the budget planning routes; viewers cannot. Budget owners
// (admin, risk_manager) and auditors see every entry of the organisation,
// everyone else sees their own.

const SEES_ALL = new Set(["admin", "risk_manager", "auditor"]);

const validation = (
  req: Request,
  issues: { path: PropertyKey[]; message: string }[],
) =>
  problem.validation({
    requestId: req.headers.get("x-request-id") ?? "",
    instance: req.url,
    errors: issues.map((i) => ({
      path: i.path.map(String).join("."),
      message: i.message,
    })),
  });

// GET /api/v1/budget/time?area=&from=&to=&page=&limit=
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(...TIME_RECORDING_ROLES);
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req, {
    allowedParams: ["area", "from", "to"],
  });
  const parsed = budgetTimeQuerySchema.safeParse({
    area: searchParams.get("area") ?? undefined,
    from: searchParams.get("from") ?? undefined,
    to: searchParams.get("to") ?? undefined,
  });
  if (!parsed.success) return validation(req, parsed.error.issues);
  const q = parsed.data;

  const conditions: SQL[] = [eq(grcTimeEntry.orgId, ctx.orgId)];
  if (!(ctx.roles ?? []).some((r) => SEES_ALL.has(r))) {
    conditions.push(eq(grcTimeEntry.userId, ctx.userId));
  }
  if (q.area) conditions.push(eq(grcTimeEntry.grcArea, q.area));
  if (q.from) conditions.push(gte(grcTimeEntry.date, q.from));
  if (q.to) conditions.push(lte(grcTimeEntry.date, q.to));
  const where = and(...conditions);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: grcTimeEntry.id,
        orgId: grcTimeEntry.orgId,
        userId: grcTimeEntry.userId,
        userName: user.name,
        taskId: grcTimeEntry.taskId,
        entityType: grcTimeEntry.entityType,
        entityId: grcTimeEntry.entityId,
        grcArea: grcTimeEntry.grcArea,
        department: grcTimeEntry.department,
        hours: grcTimeEntry.hours,
        date: grcTimeEntry.date,
        description: grcTimeEntry.description,
        createdAt: grcTimeEntry.createdAt,
      })
      .from(grcTimeEntry)
      .leftJoin(user, eq(grcTimeEntry.userId, user.id))
      .where(where)
      .orderBy(desc(grcTimeEntry.date), desc(grcTimeEntry.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(grcTimeEntry).where(where),
  ]);

  return paginatedResponse(items, total, page, limit);
});

// POST /api/v1/budget/time — record the caller's own hours. The department is
// the one given, else the caller's department in this organisation
// (user_organization_role.department), so the department analysis can
// attribute the hours.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...TIME_RECORDING_ROLES);
  if (ctx instanceof Response) return ctx;

  const parsed = recordBudgetTimeEntrySchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!parsed.success) return validation(req, parsed.error.issues);
  const body = parsed.data;

  const department =
    body.department?.trim() || (await departmentOf(ctx.orgId, ctx.userId));

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(grcTimeEntry)
      .values({
        orgId: ctx.orgId,
        userId: ctx.userId,
        taskId: body.taskId,
        entityType: body.entityType,
        entityId: body.entityId,
        grcArea: body.grcArea,
        department,
        hours: body.hours.toString(),
        date: body.date,
        description: body.description,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
