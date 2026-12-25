import { db, architectureElement } from "@grc/db";
import { requireModule } from "@grc/auth";
import { governanceRoleAssignmentSchema } from "@grc/shared";
import { eq, and } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgMember } from "@/lib/org-refs";

// PUT /api/v1/eam/governance/roles — Assign examiner/responsible roles
export const PUT = withErrorHandler(async function PUT(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const elementId = url.searchParams.get("elementId");
  if (!elementId)
    return Response.json({ error: "elementId required" }, { status: 400 });

  const body = await req.json();
  const parsed = governanceRoleAssignmentSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });

  // [OP-394] Examiner and responsible were stored as given: a user of another
  // organisation could be made examiner, and the examiner may review.
  const memberError =
    (await checkOrgMember(ctx.orgId, "examinerId", parsed.data.examinerId)) ??
    (await checkOrgMember(
      ctx.orgId,
      "responsibleId",
      parsed.data.responsibleId,
    ));
  if (memberError) return memberError;

  const updateData: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.examinerId !== undefined)
    updateData.examinerId = parsed.data.examinerId;
  if (parsed.data.responsibleId !== undefined)
    updateData.responsibleId = parsed.data.responsibleId;

  const updated = await db
    .update(architectureElement)
    .set(updateData)
    .where(
      and(
        eq(architectureElement.id, elementId),
        eq(architectureElement.orgId, ctx.orgId),
      ),
    )
    .returning();

  if (!updated.length)
    return Response.json({ error: "Element not found" }, { status: 404 });
  return Response.json({ data: updated[0] });
});
