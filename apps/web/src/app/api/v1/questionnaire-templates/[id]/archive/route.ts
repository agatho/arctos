import { db, questionnaireTemplate } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** Statuses from which a template may be archived. */
const ARCHIVABLE = ["draft", "published"] as const;

// POST /api/v1/questionnaire-templates/:id/archive — Archive a template
//
// [OP-475] Lifecycle step after 'published' (the list page offers it there):
// draft|published → archived. An archived template no longer appears as
// "published", so it cannot be used for new invitations (the invite route
// only accepts published templates); sessions already sent keep working,
// because they reference the template by id and version. Archiving twice is
// a 409, not a silent no-op. Same role as publishing (admin).
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const template = await db.query.questionnaireTemplate.findFirst({
    where: and(
      eq(questionnaireTemplate.id, id),
      eq(questionnaireTemplate.orgId, ctx.orgId),
      isNull(questionnaireTemplate.deletedAt),
    ),
  });
  if (!template) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  if (template.status === "archived") {
    return Response.json(
      { error: "Template is already archived", code: "invalid_transition" },
      { status: 409 },
    );
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(questionnaireTemplate)
      .set({ status: "archived", updatedAt: new Date() })
      .where(
        and(
          eq(questionnaireTemplate.id, id),
          eq(questionnaireTemplate.orgId, ctx.orgId),
          inArray(questionnaireTemplate.status, [...ARCHIVABLE]),
        ),
      )
      .returning();
    return row;
  });

  if (!updated) {
    return Response.json(
      { error: "Template is already archived", code: "invalid_transition" },
      { status: 409 },
    );
  }

  return Response.json({ data: updated });
});
