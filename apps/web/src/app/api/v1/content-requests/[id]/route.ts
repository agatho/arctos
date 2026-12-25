import { db, contentRequest } from "@grc/db";
import { updateContentRequestSchema } from "@grc/shared";
import { and, eq, inArray } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { at, isOrgAdmin, readJsonBody } from "@/lib/admin-workflows";
import {
  contentRequestScope,
  isOpenContentRequest,
  toContentRequestDtos,
} from "@/lib/content-requests";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] One content request.

type Params = { params: Promise<{ id: string }> };

// GET /api/v1/content-requests/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select()
    .from(contentRequest)
    .where(and(eq(contentRequest.id, id), contentRequestScope(ctx)));
  if (!row) {
    return problem.notFound({
      ...at(req),
      detail: "Content request not found",
    });
  }
  const [dto] = await toContentRequestDtos(db, ctx, [row]);
  return Response.json({ data: dto });
});

// PATCH /api/v1/content-requests/:id — edit or cancel an open request.
// The requester or an admin; an answered request is not rewritten.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = updateContentRequestSchema.parse(await readJsonBody(req));

  const [row] = await db
    .select()
    .from(contentRequest)
    .where(and(eq(contentRequest.id, id), contentRequestScope(ctx)));
  if (!row) {
    return problem.notFound({
      ...at(req),
      detail: "Content request not found",
    });
  }
  if (!isOrgAdmin(ctx) && row.requestedBy !== ctx.userId) {
    return problem.forbidden({
      ...at(req),
      detail: "Only the requester or an admin can change a request",
    });
  }
  if (!isOpenContentRequest(row)) {
    return problem.conflict({
      ...at(req),
      detail: "Only an open request can be changed",
    });
  }

  const updated = await withAuditContext(
    ctx,
    async (tx) => {
      const [saved] = await tx
        .update(contentRequest)
        .set({
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined
            ? { description: body.description }
            : {}),
          ...(body.dueDate !== undefined ? { dueDate: body.dueDate } : {}),
          ...(body.priority !== undefined ? { priority: body.priority } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
        })
        .where(
          and(
            eq(contentRequest.id, id),
            eq(contentRequest.orgId, ctx.orgId),
            inArray(contentRequest.status, ["pending", "in_progress"]),
          ),
        )
        .returning();
      return saved;
    },
    body.status ? { actionDetail: "content_request_cancelled" } : undefined,
  );
  if (!updated) {
    return problem.conflict({
      ...at(req),
      detail: "The request was answered in the meantime",
    });
  }
  const [dto] = await toContentRequestDtos(db, ctx, [updated]);
  return Response.json({ data: dto });
});
