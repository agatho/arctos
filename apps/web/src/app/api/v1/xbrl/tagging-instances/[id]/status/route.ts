import { xbrlTaggingInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import {
  XBRL_INSTANCE_TRANSITIONS,
  checkXbrlFact,
  isAllowedTransition,
  xbrlTaggingInstanceStatusSchema,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { loadTaggingInstance } from "@/lib/xbrl-tagging";
import {
  invalidTransition,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] POST /api/v1/xbrl/tagging-instances/:id/status
//
// draft -> validated | rejected, validated -> final | draft, rejected ->
// draft. Validation checks the fact against its element (`checkXbrlFact`):
// a fact that does not fit is refused with the problems found, and the
// reviewer can reject it instead.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = xbrlTaggingInstanceStatusSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);
  const to = body.data.status;

  const row = await loadTaggingInstance(ctx.orgId, id);
  if (!row) return notFound("Tagging instance");
  const from = row.instance.status;
  if (!isAllowedTransition(XBRL_INSTANCE_TRANSITIONS, from, to)) {
    return invalidTransition(from, to);
  }

  if (to === "validated") {
    const problems = checkXbrlFact(row.tag, {
      taggedValue: row.instance.taggedValue ?? "",
      contextPeriod: row.instance.contextPeriod ?? "",
      unit: row.instance.unit,
    });
    if (problems.length > 0) {
      return Response.json(
        { error: "The fact does not fit its element", problems },
        { status: 422 },
      );
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [r] = await tx
      .update(xbrlTaggingInstance)
      .set({ status: to })
      .where(
        and(
          eq(xbrlTaggingInstance.id, id),
          eq(xbrlTaggingInstance.orgId, ctx.orgId),
        ),
      )
      .returning();
    return r;
  });

  return Response.json({ data: updated });
});
