import { db, consolidationEntry } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { consolidationEntryStatusSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  conflict,
  invalidTransition,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

type Params = { params: Promise<{ id: string; entryId: string }> };

async function loadEntry(orgId: string, groupId: string, entryId: string) {
  const [row] = await db
    .select()
    .from(consolidationEntry)
    .where(
      and(
        eq(consolidationEntry.id, entryId),
        eq(consolidationEntry.groupId, groupId),
        eq(consolidationEntry.orgId, orgId),
      ),
    );
  return row;
}

// [OP-474] PATCH …/consolidation-groups/:id/entries/:entryId — post a draft
// entry. A posted entry counts towards the group totals and is final; a
// correction is a new adjustment entry, not an edit.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const p = await params;
  const groupId = requireUuidParam(p.id);
  const entryId = requireUuidParam(p.entryId, "entryId");
  const body = consolidationEntryStatusSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  const entry = await loadEntry(ctx.orgId, groupId, entryId);
  if (!entry) return notFound("Consolidation entry");
  if (entry.status !== "draft" || body.data.status !== "posted") {
    return invalidTransition(entry.status, body.data.status);
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(consolidationEntry)
      .set({ status: "posted" })
      .where(
        and(
          eq(consolidationEntry.id, entryId),
          eq(consolidationEntry.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});

// DELETE …/consolidation-groups/:id/entries/:entryId — drafts only.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const p = await params;
  const groupId = requireUuidParam(p.id);
  const entryId = requireUuidParam(p.entryId, "entryId");

  const entry = await loadEntry(ctx.orgId, groupId, entryId);
  if (!entry) return notFound("Consolidation entry");
  if (entry.status !== "draft") {
    return conflict("A posted entry cannot be deleted");
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(consolidationEntry)
      .where(
        and(
          eq(consolidationEntry.id, entryId),
          eq(consolidationEntry.orgId, ctx.orgId),
        ),
      );
  });

  return Response.json({ data: { id: entryId, deleted: true } });
});
