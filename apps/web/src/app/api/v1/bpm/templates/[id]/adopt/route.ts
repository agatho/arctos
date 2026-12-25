import {
  db,
  process,
  processTemplate,
  processVersion,
  userOrganizationRole,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { emitEntityCreated } from "@/lib/entity-events";

const adoptSchema = z.object({
  name: z.string().min(1).max(500).optional(),
  processOwnerId: z.string().guid().optional(),
  locale: z.enum(["de", "en"]).default("de"),
});

// POST /api/v1/bpm/templates/:id/adopt
//
// [OP-387] The template library pointed here ("use POST
// /api/v1/bpm/templates/:id/adopt"), and the route did not exist. Adopting
// creates a draft process of the organisation from a published template:
// name and description in the requested language, the template's BPMN as
// version 1, as POST /processes creates a process with an empty model. The
// owner must be a member of the organisation (422 otherwise).
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = adoptSchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [template] = await db
    .select()
    .from(processTemplate)
    .where(
      and(eq(processTemplate.id, id), eq(processTemplate.isPublished, true)),
    );
  if (!template) {
    return Response.json({ error: "Template not found" }, { status: 404 });
  }

  if (body.data.processOwnerId) {
    const [member] = await db
      .select({ id: userOrganizationRole.userId })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.userId, body.data.processOwnerId),
          eq(userOrganizationRole.orgId, ctx.orgId),
          isNull(userOrganizationRole.deletedAt),
        ),
      );
    if (!member) {
      return Response.json(
        { error: "Process owner not found in this organization" },
        { status: 422 },
      );
    }
  }

  const pick = (value: unknown): string | null => {
    if (!value || typeof value !== "object") return null;
    const v = value as Record<string, unknown>;
    const text = v[body.data.locale] ?? v.de ?? v.en;
    return typeof text === "string" ? text : null;
  };
  const name = (body.data.name ?? pick(template.name) ?? "Process").slice(
    0,
    500,
  );

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(process)
      .values({
        orgId: ctx.orgId,
        name,
        description: pick(template.description),
        processOwnerId: body.data.processOwnerId,
        status: "draft",
        currentVersion: 1,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();
    await tx.insert(processVersion).values({
      processId: row.id,
      orgId: ctx.orgId,
      versionNumber: 1,
      bpmnXml: template.bpmnXml,
      isCurrent: true,
      createdBy: ctx.userId,
    });
    return row;
  });

  emitEntityCreated({
    orgId: ctx.orgId,
    entityType: "process",
    entityId: created.id,
    userId: ctx.userId,
    data: created,
  });

  return Response.json(
    { data: { ...created, templateId: template.id } },
    { status: 201 },
  );
});
