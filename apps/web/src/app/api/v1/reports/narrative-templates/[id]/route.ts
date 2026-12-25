import { db, narrativeTemplate, narrativeInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, count, eq } from "drizzle-orm";
import {
  parseNarrativeContent,
  updateNarrativeTemplateSchema,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  loadNarrativeTemplate,
  presentNarrativeTemplate,
} from "@/lib/narrative-template";
import {
  conflict,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

type Params = { params: Promise<{ id: string }> };

async function instanceCount(orgId: string, id: string): Promise<number> {
  const [{ value }] = await db
    .select({ value: count() })
    .from(narrativeInstance)
    .where(
      and(
        eq(narrativeInstance.templateId, id),
        eq(narrativeInstance.orgId, orgId),
      ),
    );
  return value;
}

// [OP-474] GET /api/v1/reports/narrative-templates/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const row = await loadNarrativeTemplate(ctx.orgId, id);
  if (!row) return notFound("Narrative template");

  return Response.json({
    data: {
      ...presentNarrativeTemplate(row),
      instanceCount: await instanceCount(ctx.orgId, id),
    },
  });
});

// PUT /api/v1/reports/narrative-templates/:id — drafts only; a published
// template is revised by moving it back to draft (which opens a new version).
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateNarrativeTemplateSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const existing = await loadNarrativeTemplate(ctx.orgId, id);
  if (!existing) return notFound("Narrative template");
  if (existing.status !== "draft") {
    return conflict("Only a draft template can be edited");
  }

  const { content, ...rest } = body.data;
  const parsed = content === undefined ? null : parseNarrativeContent(content);
  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(narrativeTemplate)
      .set({
        ...rest,
        ...(parsed
          ? { contentBlocks: parsed.blocks, placeholders: parsed.placeholders }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(narrativeTemplate.id, id),
          eq(narrativeTemplate.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  return Response.json({ data: presentNarrativeTemplate(updated) });
});

// DELETE /api/v1/reports/narrative-templates/:id — only while nothing was
// rendered from it; a template with renderings is archived instead.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const existing = await loadNarrativeTemplate(ctx.orgId, id);
  if (!existing) return notFound("Narrative template");
  if ((await instanceCount(ctx.orgId, id)) > 0) {
    return conflict(
      "Texts were rendered from this template; archive it instead",
    );
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(narrativeTemplate)
      .where(
        and(
          eq(narrativeTemplate.id, id),
          eq(narrativeTemplate.orgId, ctx.orgId),
        ),
      );
  });

  return Response.json({ data: { id, deleted: true } });
});
