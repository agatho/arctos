import { db, copilotRagSource } from "@grc/db";
import { ragIndexRequestSchema } from "@grc/shared";
import { eq, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/copilot/rag — Trigger RAG indexing
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = ragIndexRequestSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // [ARCTOS-FULL-2026-08-31 / WP6 · S05-17]
  //
  // This route answered `status: "queued"` and created nothing — there
  // was no job, no queue, no entry. A status claim about something that
  // did not happen is the same defect as in S14-02 (invented test
  // results), only smaller.
  //
  // The index run itself belongs to `copilot-rag-indexer` (owned by WP8).
  // This route therefore now tells the truth: it reports the actual
  // index state and whether a rebuild can be requested — instead of
  // claiming an enqueueing.
  const stats = (await db.execute(sql`
    SELECT source_type,
           count(*)::int AS chunks,
           max(last_indexed_at)::text AS last_indexed
      FROM copilot_rag_source
     WHERE org_id = ${ctx.orgId}::uuid
     GROUP BY source_type
  `)) as unknown as Array<{
    source_type: string;
    chunks: number;
    last_indexed: string;
  }>;

  return Response.json(
    {
      data: {
        requestedSourceTypes: body.data.sourceTypes,
        forceReindex: body.data.forceReindex,
        // Honestly: nothing is enqueued here.
        status: "not_enqueued",
        note:
          "Indexing runs as a scheduled job (copilot-rag-indexer), not on request through this route. " +
          "The current index state is in `currentIndex`.",
        currentIndex: stats,
      },
    },
    { status: 200 },
  );
});
// GET /api/v1/copilot/rag — Get RAG indexing status
export const GET = withErrorHandler(async function GET(_req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const stats = await db
    .select({
      sourceType: copilotRagSource.sourceType,
      count: sql<number>`count(*)`,
      lastIndexed: sql<string>`max(${copilotRagSource.lastIndexedAt})`,
    })
    .from(copilotRagSource)
    .where(eq(copilotRagSource.orgId, ctx.orgId))
    .groupBy(copilotRagSource.sourceType);

  return Response.json({ data: stats });
});
