import { db, grcTimeEntry } from "@grc/db";
import { updateBudgetTimeEntrySchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext, type ApiContext } from "@/lib/api";
import { at, readJsonBody } from "@/lib/admin-workflows";
import { problem } from "@/lib/api-errors";
import { TIME_RECORDING_ROLES } from "@/lib/budget/time-analysis";
import { requireUuidParam } from "@/lib/param-validation";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-477] One time entry of the budget time tracking. A wrongly recorded
// entry could be neither corrected nor removed — every hour typed in went
// into the department analysis and the budget report for good.
//
// Everyone who records hours may correct or remove their own entries. The
// budget owners (admin, risk_manager) may do so for every entry of the
// organisation. Auditors see every entry but change none: the third line
// reviews the figures, it does not edit them.

type Params = { params: Promise<{ id: string }> };

const EDITS_ALL = new Set(["admin", "risk_manager"]);

/** The entry when the caller may change it; otherwise a problem response. */
async function editableEntry(req: Request, ctx: ApiContext, id: string) {
  const [row] = await db
    .select({ id: grcTimeEntry.id, userId: grcTimeEntry.userId })
    .from(grcTimeEntry)
    .where(and(eq(grcTimeEntry.id, id), eq(grcTimeEntry.orgId, ctx.orgId)));
  const editsAll = (ctx.roles ?? []).some((r) => EDITS_ALL.has(r));
  // Someone else's entry is reported as missing to a caller who may not
  // even list it (GET shows them their own entries only).
  const seesAll = editsAll || (ctx.roles ?? []).includes("auditor");
  if (!row || (!seesAll && row.userId !== ctx.userId)) {
    return problem.notFound({ ...at(req), detail: "Time entry not found" });
  }
  if (!editsAll && row.userId !== ctx.userId) {
    return problem.forbidden({
      ...at(req),
      detail:
        "Only the person who recorded the entry or a budget owner may change it",
    });
  }
  return row;
}

// PATCH /api/v1/budget/time/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(...TIME_RECORDING_ROLES);
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const parsed = updateBudgetTimeEntrySchema.safeParse(await readJsonBody(req));
  if (!parsed.success) {
    return problem.validation({
      ...at(req),
      errors: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        message: i.message,
      })),
    });
  }
  const body = parsed.data;

  const entry = await editableEntry(req, ctx, id);
  if (entry instanceof Response) return entry;

  const updated = await withAuditContext(ctx, async (tx) => {
    const [saved] = await tx
      .update(grcTimeEntry)
      .set({
        ...(body.grcArea !== undefined ? { grcArea: body.grcArea } : {}),
        ...(body.department !== undefined
          ? { department: body.department || null }
          : {}),
        ...(body.hours !== undefined ? { hours: body.hours.toString() } : {}),
        ...(body.date !== undefined ? { date: body.date } : {}),
        ...(body.description !== undefined
          ? { description: body.description || null }
          : {}),
      })
      .where(and(eq(grcTimeEntry.id, id), eq(grcTimeEntry.orgId, ctx.orgId)))
      .returning();
    return saved;
  });
  return Response.json({ data: updated });
});

// DELETE /api/v1/budget/time/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(...TIME_RECORDING_ROLES);
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const entry = await editableEntry(req, ctx, id);
  if (entry instanceof Response) return entry;

  await withAuditContext(ctx, async (tx) =>
    tx
      .delete(grcTimeEntry)
      .where(and(eq(grcTimeEntry.id, id), eq(grcTimeEntry.orgId, ctx.orgId))),
  );
  return Response.json({ data: { id, deleted: true } });
});
