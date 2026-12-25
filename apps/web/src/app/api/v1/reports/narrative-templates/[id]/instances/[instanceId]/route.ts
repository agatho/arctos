import { db, narrativeInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import {
  NARRATIVE_INSTANCE_TRANSITIONS,
  isAllowedTransition,
  narrativeInstanceStatusSchema,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  invalidTransition,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

type Params = { params: Promise<{ id: string; instanceId: string }> };

async function loadInstance(orgId: string, templateId: string, id: string) {
  const [row] = await db
    .select()
    .from(narrativeInstance)
    .where(
      and(
        eq(narrativeInstance.id, id),
        eq(narrativeInstance.templateId, templateId),
        eq(narrativeInstance.orgId, orgId),
      ),
    );
  return row;
}

// [OP-474] GET …/narrative-templates/:id/instances/:instanceId
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const p = await params;
  const row = await loadInstance(
    ctx.orgId,
    requireUuidParam(p.id),
    requireUuidParam(p.instanceId, "instanceId"),
  );
  if (!row) return notFound("Narrative instance");
  return Response.json({ data: row });
});

// PATCH …/narrative-templates/:id/instances/:instanceId — rendered ->
// approved -> published. The rendered text itself never changes.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const p = await params;
  const templateId = requireUuidParam(p.id);
  const instanceId = requireUuidParam(p.instanceId, "instanceId");
  const body = narrativeInstanceStatusSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const row = await loadInstance(ctx.orgId, templateId, instanceId);
  if (!row) return notFound("Narrative instance");
  if (
    !isAllowedTransition(
      NARRATIVE_INSTANCE_TRANSITIONS,
      row.status,
      body.data.status,
    )
  ) {
    return invalidTransition(row.status, body.data.status);
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [r] = await tx
      .update(narrativeInstance)
      .set({ status: body.data.status, updatedAt: new Date() })
      .where(
        and(
          eq(narrativeInstance.id, instanceId),
          eq(narrativeInstance.orgId, ctx.orgId),
        ),
      )
      .returning();
    return r;
  });

  return Response.json({ data: updated });
});
