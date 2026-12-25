import { db, dataLink } from "@grc/db";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { checkAndRecordDataLink } from "@/lib/data-links";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] POST /api/v1/data-links/check — check every active link of the
// organisation and report how many are intact.
const MAX_LINKS = 500;

export const POST = withErrorHandler(async function POST() {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const links = await db
    .select()
    .from(dataLink)
    .where(and(eq(dataLink.orgId, ctx.orgId), eq(dataLink.isActive, true)))
    .limit(MAX_LINKS);

  const results = await withAuditContext(ctx, async (tx) => {
    const out: Array<{ id: string; status: string | null }> = [];
    for (const link of links) {
      const saved = await checkAndRecordDataLink(tx, ctx, link);
      out.push({ id: saved.id, status: saved.lastCheckStatus });
    }
    return out;
  });

  return Response.json({
    data: {
      checked: results.length,
      ok: results.filter((r) => r.status === "ok").length,
      errors: results.filter((r) => r.status === "error").length,
    },
  });
});
