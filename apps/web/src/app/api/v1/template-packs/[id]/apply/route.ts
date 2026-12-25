import { db, templatePack, importJob, templatePackEntries } from "@grc/db";
import { applyTemplatePackSchema } from "@grc/shared";
import { eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/template-packs/:id/apply — Apply template pack to org
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;

  const body = applyTemplatePackSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [pack] = await db
    .select()
    .from(templatePack)
    .where(eq(templatePack.id, id));
  if (!pack) {
    return Response.json({ error: "Template pack not found" }, { status: 404 });
  }

  // [OP-404] The content is the requirement level of the pack's catalog
  // (template_pack_item was never filled). A pack without content is
  // refused instead of queued for a job that can only fail.
  const items = await templatePackEntries(db, pack.frameworkKey);
  if (items.length === 0) {
    return Response.json(
      {
        error:
          "This template pack has no content in this installation (no framework catalog behind it)",
      },
      { status: 422 },
    );
  }

  // Create import job for async processing
  const [job] = await db
    .insert(importJob)
    .values({
      orgId: ctx.orgId,
      entityType: "template_pack",
      source: "template_pack",
      fileName: `template-pack-${id}`,
      fileSize: 0,
      mimeType: "application/x-template-pack",
      templatePackId: id,
      totalItems: items.length,
      columnMapping: body.data.options as Record<string, unknown>,
      status: "pending",
      createdBy: ctx.userId,
    })
    .returning();

  return Response.json({ data: job }, { status: 202 });
});
