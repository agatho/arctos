import { db, contentPlaceholder, narrativeTemplate } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, inArray } from "drizzle-orm";
import {
  NARRATIVE_TEMPLATE_TRANSITIONS,
  isAllowedTransition,
  narrativeTemplateStatusSchema,
  readNarrativeBlocks,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  loadNarrativeTemplate,
  presentNarrativeTemplate,
} from "@/lib/narrative-template";
import {
  invalidTransition,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] POST /api/v1/reports/narrative-templates/:id/status
//
// draft -> published, published -> draft | archived, archived -> draft.
// Publishing needs content and an active placeholder for every token the
// text uses. Reopening a published or archived template starts the next
// version, so instances keep pointing at the version they were rendered from
// (their snapshot records it).
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = narrativeTemplateStatusSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);
  const to = body.data.status;

  const existing = await loadNarrativeTemplate(ctx.orgId, id);
  if (!existing) return notFound("Narrative template");
  if (
    !isAllowedTransition(NARRATIVE_TEMPLATE_TRANSITIONS, existing.status, to)
  ) {
    return invalidTransition(existing.status, to);
  }

  if (to === "published") {
    const blocks = readNarrativeBlocks(existing.contentBlocks);
    if (!blocks.some((b) => b.kind === "placeholder" || b.value.trim())) {
      return Response.json(
        { error: "A template without content cannot be published" },
        { status: 422 },
      );
    }
    const tokens = existing.placeholders ?? [];
    if (tokens.length > 0) {
      const known = await db
        .select({ token: contentPlaceholder.token })
        .from(contentPlaceholder)
        .where(
          and(
            eq(contentPlaceholder.orgId, ctx.orgId),
            eq(contentPlaceholder.isActive, true),
            inArray(contentPlaceholder.token, tokens),
          ),
        );
      const have = new Set(known.map((k) => k.token));
      const unknownTokens = tokens.filter((t) => !have.has(t));
      if (unknownTokens.length > 0) {
        return Response.json(
          {
            error:
              "The template uses placeholders that do not exist or are inactive",
            unknownTokens,
          },
          { status: 422 },
        );
      }
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(narrativeTemplate)
      .set({
        status: to,
        ...(to === "draft" ? { version: existing.version + 1 } : {}),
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
