import { db, auditChecklistItem, auditChecklist } from "@grc/db";
import { createChecklistItemSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, asc, sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string; checklistId: string }> };

// GET /api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const { id, checklistId } = await params;
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // Verify checklist belongs to audit and org
  const [checklist] = await db
    .select()
    .from(auditChecklist)
    .where(
      and(
        eq(auditChecklist.id, checklistId),
        eq(auditChecklist.auditId, id),
        eq(auditChecklist.orgId, ctx.orgId),
      ),
    );

  if (!checklist) {
    return Response.json({ error: "Checklist not found" }, { status: 404 });
  }

  const items = await db
    .select()
    .from(auditChecklistItem)
    .where(
      and(
        eq(auditChecklistItem.checklistId, checklistId),
        eq(auditChecklistItem.orgId, ctx.orgId),
      ),
    )
    .orderBy(asc(auditChecklistItem.sortOrder));

  return Response.json({ data: items, checklist });
});

// POST /api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items
// [OP-498] Adds a question by hand. Until now the route had only GET, so an
// auditor could not add a single question to a checklist, only generate,
// import or duplicate whole checklists. The item is appended at the end and
// the item count of the checklist follows.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id, checklistId } = await params;
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const body = createChecklistItemSchema.safeParse(raw);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [checklist] = await db
    .select({ id: auditChecklist.id })
    .from(auditChecklist)
    .where(
      and(
        eq(auditChecklist.id, checklistId),
        eq(auditChecklist.auditId, id),
        eq(auditChecklist.orgId, ctx.orgId),
      ),
    );
  if (!checklist) {
    return Response.json({ error: "Checklist not found" }, { status: 404 });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [{ maxSort }] = await tx
      .select({
        maxSort: sql<number>`COALESCE(MAX(${auditChecklistItem.sortOrder}), 0)::int`,
      })
      .from(auditChecklistItem)
      .where(eq(auditChecklistItem.checklistId, checklistId));

    const [row] = await tx
      .insert(auditChecklistItem)
      .values({
        orgId: ctx.orgId,
        checklistId,
        question: body.data.question,
        expectedEvidence: body.data.expectedEvidence || undefined,
        criterionReference: body.data.criterionReference || undefined,
        sortOrder: maxSort + 1,
      })
      .returning();

    const [counts] = await tx
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(auditChecklistItem)
      .where(eq(auditChecklistItem.checklistId, checklistId));
    await tx
      .update(auditChecklist)
      .set({ totalItems: counts!.total })
      .where(eq(auditChecklist.id, checklistId));

    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
