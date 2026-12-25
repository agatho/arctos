import { db, documentEntityLink } from "@grc/db";
import { eq, and, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { DOCUMENT_LINK_ENTITY_TYPES } from "@grc/shared";
import { documentLinkRefusal } from "@/lib/document-link-access";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-523] The record types live in @grc/shared next to the auditor's limit.
const linkSchema = z.object({
  documentId: z.string().guid(),
  entityType: z.enum(DOCUMENT_LINK_ENTITY_TYPES),
  entityId: z.string().guid(),
  linkDescription: z.string().max(500).optional(),
});

// GET /api/v1/entity-documents?entityType=risk&entityId=xxx — Get documents linked to an entity
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { searchParams } = new URL(req.url);
  const entityType = searchParams.get("entityType");
  const entityId = searchParams.get("entityId");

  if (!entityType || !entityId) {
    return Response.json(
      { error: "entityType and entityId are required" },
      { status: 400 },
    );
  }

  const links = await db.execute(
    sql`SELECT
          del.id AS link_id,
          del.link_description,
          del.created_at AS linked_at,
          d.id AS document_id,
          d.title,
          d.category,
          d.status,
          d.current_version,
          d.file_name,
          d.file_size,
          d.mime_type,
          d.published_at,
          d.updated_at
        FROM document_entity_link del
        JOIN document d ON del.document_id = d.id
        WHERE del.org_id = ${ctx.orgId}
          AND del.entity_type = ${entityType}
          AND del.entity_id = ${entityId}
          AND d.deleted_at IS NULL
        ORDER BY d.updated_at DESC`,
  );

  return Response.json({ data: links });
});
// POST /api/v1/entity-documents — Link a document to an entity
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "process_owner",
    "dpo",
    "auditor",
  );
  if (ctx instanceof Response) return ctx;

  const body = await req.json();
  const parsed = linkSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  // [OP-523] An auditor links documents to audit records only.
  const refusal = await documentLinkRefusal(
    ctx,
    parsed.data.entityType,
    parsed.data.entityId,
  );
  if (refusal) return refusal;

  const [link] = await db
    .insert(documentEntityLink)
    .values({
      documentId: parsed.data.documentId,
      entityType: parsed.data.entityType,
      entityId: parsed.data.entityId,
      linkDescription: parsed.data.linkDescription ?? null,
      orgId: ctx.orgId,
    })
    .onConflictDoNothing()
    .returning();

  if (!link) {
    return Response.json({ error: "Link already exists" }, { status: 409 });
  }

  return Response.json({ data: link }, { status: 201 });
});
// DELETE /api/v1/entity-documents?id=xxx — Remove a document link
export const DELETE = withErrorHandler(async function DELETE(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "control_owner",
    "process_owner",
    "dpo",
    "auditor",
  );
  if (ctx instanceof Response) return ctx;

  const { searchParams } = new URL(req.url);
  const linkId = searchParams.get("id");

  if (!linkId) {
    return Response.json({ error: "id is required" }, { status: 400 });
  }

  // [OP-523] An auditor removes links to audit records only.
  const [existing] = await db
    .select({
      entityType: documentEntityLink.entityType,
      entityId: documentEntityLink.entityId,
    })
    .from(documentEntityLink)
    .where(
      and(
        eq(documentEntityLink.id, linkId),
        eq(documentEntityLink.orgId, ctx.orgId),
      ),
    );
  if (existing) {
    const refusal = await documentLinkRefusal(
      ctx,
      existing.entityType,
      existing.entityId,
    );
    if (refusal) return refusal;
  }

  const deleted = await db
    .delete(documentEntityLink)
    .where(
      and(
        eq(documentEntityLink.id, linkId),
        eq(documentEntityLink.orgId, ctx.orgId),
      ),
    )
    .returning();

  return Response.json({ deleted: deleted.length });
});
