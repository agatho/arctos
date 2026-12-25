import { db, contentPlaceholder, narrativeInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray } from "drizzle-orm";
import {
  readNarrativeBlocks,
  renderNarrativeBlocks,
  renderNarrativeSchema,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { loadNarrativeTemplate } from "@/lib/narrative-template";
import { resolvePlaceholders } from "@/lib/placeholder-values";
import {
  conflict,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] POST /api/v1/reports/narrative-templates/:id/render
//
// Renders a published template with the current placeholder values and
// stores the result as a narrative instance. `data_snapshot` keeps every
// value used and the template version, so the text of a filed report can be
// explained later even after the data moved on.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = renderNarrativeSchema.safeParse((await readJsonBody(req)) ?? {});
  if (!body.success) return validationFailed(body.error);

  const template = await loadNarrativeTemplate(ctx.orgId, id);
  if (!template) return notFound("Narrative template");
  if (template.status !== "published") {
    return conflict("Only a published template can be rendered");
  }

  const tokens = template.placeholders ?? [];
  const rows =
    tokens.length === 0
      ? []
      : await db
          .select()
          .from(contentPlaceholder)
          .where(
            and(
              eq(contentPlaceholder.orgId, ctx.orgId),
              eq(contentPlaceholder.isActive, true),
              inArray(contentPlaceholder.token, tokens),
            ),
          );
  const resolved = await resolvePlaceholders(ctx.orgId, rows);
  const values: Record<string, string> = {};
  for (const r of rows) {
    const v = resolved.get(r.id);
    if (v?.value !== null && v?.value !== undefined) values[r.token] = v.value;
  }

  const { text, missing } = renderNarrativeBlocks(
    readNarrativeBlocks(template.contentBlocks),
    values,
  );
  if (missing.length > 0) {
    return Response.json(
      { error: "Placeholders without a current value", missing },
      { status: 422 },
    );
  }

  const now = new Date();
  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(narrativeInstance)
      .values({
        templateId: id,
        orgId: ctx.orgId,
        entityType: body.data.entityType ?? null,
        entityId: body.data.entityId ?? null,
        reportId: body.data.reportId ?? null,
        renderedContent: text,
        dataSnapshot: {
          templateVersion: template.version,
          language: template.language,
          values,
          renderedAt: now.toISOString(),
        },
        status: "rendered",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
