import { db, contentPlaceholder } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq } from "drizzle-orm";
import {
  createContentPlaceholderSchema,
  listContentPlaceholdersQuerySchema,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { parseQueryParams } from "@/lib/query-schema";
import {
  presentPlaceholder,
  resolvePlaceholders,
} from "@/lib/placeholder-values";
import {
  conflict,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] Data placeholders — named tokens (`{{RISKS_OPEN}}`) that report
// texts embed and that resolve to a live value when a text is rendered.

// GET /api/v1/reports/placeholders — all of the organisation's placeholders
// (a handful to a few dozen), resolved.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const q = parseQueryParams(
    listContentPlaceholdersQuerySchema,
    new URL(req.url).searchParams,
  );
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const conditions = [eq(contentPlaceholder.orgId, ctx.orgId)];
  if (q.data.category)
    conditions.push(eq(contentPlaceholder.category, q.data.category));
  if (q.data.isActive)
    conditions.push(
      eq(contentPlaceholder.isActive, q.data.isActive === "true"),
    );

  const rows = await db
    .select()
    .from(contentPlaceholder)
    .where(and(...conditions))
    .orderBy(asc(contentPlaceholder.category), asc(contentPlaceholder.token))
    .limit(500);

  const resolved = await resolvePlaceholders(ctx.orgId, rows);
  return Response.json({
    data: rows.map((r) => presentPlaceholder(r, resolved.get(r.id))),
  });
});

// POST /api/v1/reports/placeholders
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createContentPlaceholderSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  // Tokens are unique per organisation (constraint cp_org_token_uq).
  const [duplicate] = await db
    .select({ id: contentPlaceholder.id })
    .from(contentPlaceholder)
    .where(
      and(
        eq(contentPlaceholder.orgId, ctx.orgId),
        eq(contentPlaceholder.token, body.data.token),
      ),
    );
  if (duplicate) return conflict(`Token ${body.data.token} already exists`);

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(contentPlaceholder)
      .values({
        orgId: ctx.orgId,
        token: body.data.token,
        label: body.data.label,
        description: body.data.description ?? null,
        category: body.data.category,
        sourceType: body.data.sourceType,
        sourceField: body.data.sourceField ?? null,
        staticValue: body.data.staticValue ?? null,
        formatPattern: body.data.formatPattern ?? null,
        isActive: body.data.isActive,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  const resolved = await resolvePlaceholders(ctx.orgId, [created]);
  return Response.json(
    { data: presentPlaceholder(created, resolved.get(created.id)) },
    { status: 201 },
  );
});
