import { db, contentPlaceholder, narrativeTemplate } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, arrayContains, eq, ne } from "drizzle-orm";
import {
  placeholderSourceIssues,
  updateContentPlaceholderSchema,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  presentPlaceholder,
  resolvePlaceholders,
} from "@/lib/placeholder-values";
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

async function loadPlaceholder(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(contentPlaceholder)
    .where(
      and(eq(contentPlaceholder.id, id), eq(contentPlaceholder.orgId, orgId)),
    );
  return row;
}

/** Published templates of the organisation that embed the token. */
async function publishedTemplatesUsing(orgId: string, token: string) {
  return db
    .select({ id: narrativeTemplate.id, name: narrativeTemplate.name })
    .from(narrativeTemplate)
    .where(
      and(
        eq(narrativeTemplate.orgId, orgId),
        eq(narrativeTemplate.status, "published"),
        arrayContains(narrativeTemplate.placeholders, [token]),
      ),
    );
}

// [OP-474] GET /api/v1/reports/placeholders/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const row = await loadPlaceholder(ctx.orgId, id);
  if (!row) return notFound("Placeholder");

  const resolved = await resolvePlaceholders(ctx.orgId, [row]);
  return Response.json({ data: presentPlaceholder(row, resolved.get(row.id)) });
});

// PUT /api/v1/reports/placeholders/:id — the merged row must still resolve;
// a token embedded in a published template cannot be renamed or retired.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateContentPlaceholderSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  const existing = await loadPlaceholder(ctx.orgId, id);
  if (!existing) return notFound("Placeholder");

  const merged = { ...existing, ...body.data };
  const issues = placeholderSourceIssues(merged);
  if (issues.length > 0) {
    return Response.json(
      { error: "Validation failed", details: { formErrors: issues } },
      { status: 422 },
    );
  }

  const renaming = merged.token !== existing.token;
  const retiring = existing.isActive && !merged.isActive;
  if (renaming || retiring) {
    const users = await publishedTemplatesUsing(ctx.orgId, existing.token);
    if (users.length > 0) {
      return conflict(
        `Token ${existing.token} is used by published templates: ${users
          .map((u) => u.name)
          .join(", ")}`,
      );
    }
  }
  if (renaming) {
    const [duplicate] = await db
      .select({ id: contentPlaceholder.id })
      .from(contentPlaceholder)
      .where(
        and(
          eq(contentPlaceholder.orgId, ctx.orgId),
          eq(contentPlaceholder.token, merged.token),
          ne(contentPlaceholder.id, id),
        ),
      );
    if (duplicate) return conflict(`Token ${merged.token} already exists`);
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(contentPlaceholder)
      .set(body.data)
      .where(
        and(
          eq(contentPlaceholder.id, id),
          eq(contentPlaceholder.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  const resolved = await resolvePlaceholders(ctx.orgId, [updated]);
  return Response.json({
    data: presentPlaceholder(updated, resolved.get(updated.id)),
  });
});

// DELETE /api/v1/reports/placeholders/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const existing = await loadPlaceholder(ctx.orgId, id);
  if (!existing) return notFound("Placeholder");

  const users = await publishedTemplatesUsing(ctx.orgId, existing.token);
  if (users.length > 0) {
    return conflict(
      `Token ${existing.token} is used by published templates: ${users
        .map((u) => u.name)
        .join(", ")}`,
    );
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(contentPlaceholder)
      .where(
        and(
          eq(contentPlaceholder.id, id),
          eq(contentPlaceholder.orgId, ctx.orgId),
        ),
      );
  });

  return Response.json({ data: { id, deleted: true } });
});
