import { db, firstRow, toRows } from "@grc/db";
import { sql } from "drizzle-orm";

export interface QueueGauges {
  queuedTotal: number;
  oldestQueuedAgeSeconds: number;
  byPriority: Record<string, number>;
  failedLast24h: number;
  sendingTotal: number;
}

interface TotalsRow {
  [key: string]: string | number;
  queued_total: string | number;
  sending_total: string | number;
  failed_24h: string | number;
  oldest_age: string | number;
}

interface PriorityRow {
  [key: string]: string | number;
  priority: number;
  n: string | number;
}

/**
 * What was missing before (OP-281): a growing backlog could only be inferred
 * from silence. These four numbers make it a value somebody can alert on.
 */
export async function readQueueGauges(): Promise<QueueGauges> {
  const totals = await db.execute<TotalsRow>(sql`
    SELECT
      count(*) FILTER (WHERE status = 'queued')                       AS queued_total,
      count(*) FILTER (WHERE status = 'sending')                      AS sending_total,
      count(*) FILTER (WHERE status = 'failed'
                         AND updated_at > now() - interval '24 hours') AS failed_24h,
      COALESCE(EXTRACT(EPOCH FROM (now() - min(created_at)
               FILTER (WHERE status = 'queued'))), 0)                  AS oldest_age
      FROM email_delivery
     WHERE deleted_at IS NULL
  `);

  const priorities = await db.execute<PriorityRow>(sql`
    SELECT priority, count(*) AS n
      FROM email_delivery
     WHERE status = 'queued' AND deleted_at IS NULL
     GROUP BY priority
  `);

  const r = firstRow<TotalsRow>(totals);
  return {
    queuedTotal: Number(r?.queued_total ?? 0),
    sendingTotal: Number(r?.sending_total ?? 0),
    failedLast24h: Number(r?.failed_24h ?? 0),
    oldestQueuedAgeSeconds: Math.round(Number(r?.oldest_age ?? 0)),
    byPriority: Object.fromEntries(
      toRows<PriorityRow>(priorities).map((p) => [
        String(p.priority),
        Number(p.n),
      ]),
    ),
  };
}
