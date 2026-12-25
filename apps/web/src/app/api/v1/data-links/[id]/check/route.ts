import { db, dataLink } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { at } from "@/lib/admin-workflows";
import { checkAndRecordDataLink, toDataLinkDtos } from "@/lib/data-links";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/data-links/:id/check — check one link now and store
// the outcome (status `error` with the reason when it is broken).
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select()
    .from(dataLink)
    .where(and(eq(dataLink.id, id), eq(dataLink.orgId, ctx.orgId)));
  if (!row) {
    return problem.notFound({ ...at(req), detail: "Data link not found" });
  }
  const checked = await withAuditContext(ctx, (tx) =>
    checkAndRecordDataLink(tx, ctx, row),
  );
  const [dto] = await toDataLinkDtos(db, ctx, [checked]);
  return Response.json({ data: dto });
});
