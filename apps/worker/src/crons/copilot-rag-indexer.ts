// Sprint 67: Copilot RAG Indexer Worker
// Runs every 6 hours — indexes org data for RAG retrieval
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-16 (Medium) ───────────────────
//
// Finding, three related defects:
//
//  1. `SELECT id, title, description FROM risk WHERE org_id = …` without
//     `deleted_at IS NULL`. A risk that was soft-deleted BECAUSE its
//     description contained personal data that did not belong there
//     still ended up in the index.
//  2. `onConflictDoNothing()`: a record, once indexed, was never
//     updated. A correction of the description never reached the index
//     — Art. 5(1)(d), accuracy.
//  3. There was no path that would ever have cleaned up
//     `copilot_rag_source`. The stock grows and nobody clears it.
//
// For context, because it determines the severity: `copilot_rag_source`
// is today only read in aggregate (`count`, `max(lastIndexedAt)` per
// `sourceType`), the contents do not yet go to any model, and
// `packages/ai/src/embeddings.ts` records that the `embedding` column
// was never populated. The data stock is created nonetheless — and the day
// someone completes the retrieval side is the day deleted content goes to
// a model.
//
// Cross-check from the report: `control-embedding-sync.ts` filters
// `isNull(control.deletedAt)` correctly. The defect was specific to
// this indexer, not system-wide.

import { db, copilotRagSource } from "@grc/db";
import { sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

interface IndexerResult {
  orgsProcessed: number;
  sourcesIndexed: number;
  sourcesUpdated: number;
  sourcesPruned: number;
}

function unwrap<T>(rows: unknown): T[] {
  return (
    Array.isArray(rows) ? rows : ((rows as { rows?: T[] }).rows ?? [])
  ) as T[];
}

export const processCopilotRagIndexer = withCronInstrumentation(
  "copilot-rag-indexer",
  async (): Promise<IndexerResult> => {
    const orgs = unwrap<{ org_id: string }>(
      await db.execute(
        sql`SELECT DISTINCT org_id FROM copilot_conversation
             WHERE last_message_at > now() - interval '30 days'`,
      ),
    );

    let sourcesIndexed = 0;
    let sourcesUpdated = 0;
    let sourcesPruned = 0;
    const errors: string[] = [];

    for (const row of orgs) {
      const orgId = row.org_id;
      try {
        // 1. Clean up BEFORE re-indexing — otherwise a row that was just
        //    deleted stays in the index until the next run.
        const pruned = unwrap<{ n: number }>(
          await db.execute(
            sql`SELECT public.copilot_rag_prune(${orgId}::uuid) AS n`,
          ),
        );
        sourcesPruned += Number(pruned[0]?.n ?? 0);

        // 2. Index — with the soft-delete filter.
        const risks = unwrap<{
          id: string;
          title: string | null;
          description: string | null;
        }>(
          await db.execute(
            sql`SELECT id, title, description
                  FROM risk
                 WHERE org_id = ${orgId}::uuid
                   AND deleted_at IS NULL
                 LIMIT 1000`,
          ),
        );

        for (const r of risks) {
          // `onConflictDoUpdate` instead of `onConflictDoNothing`: a
          // correction must reach the index.
          const res = await db
            .insert(copilotRagSource)
            .values({
              orgId,
              sourceType: "risk",
              entityId: r.id,
              title: r.title ?? "Untitled Risk",
              content: `${r.title ?? ""}\n${r.description ?? ""}`,
              lastIndexedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [
                copilotRagSource.orgId,
                copilotRagSource.sourceType,
                copilotRagSource.entityId,
                copilotRagSource.chunkIndex,
              ],
              set: {
                title: sql`excluded.title`,
                content: sql`excluded.content`,
                lastIndexedAt: new Date(),
              },
            })
            .returning({ id: copilotRagSource.id });
          if (res.length > 0) sourcesIndexed++;
          else sourcesUpdated++;
        }
      } catch (err) {
        // Previously an empty `catch {}` stood here (S10-11). An org for
        // which the clean-up fails keeps deleted content in the
        // index — that must not go unnoticed.
        errors.push(
          `${orgId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (errors.length > 0) {
      throw new Error(
        `copilot-rag-indexer: ${errors.length} org(s) failed — ${errors.join("; ")}`,
      );
    }

    return {
      orgsProcessed: orgs.length,
      sourcesIndexed,
      sourcesUpdated,
      sourcesPruned,
    };
  },
);
