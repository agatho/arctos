// plugin-execution-log-retention.ts
//
// [OP-522] Retention of `plugin_execution_log`. The log is the audit trail of
// what plugins did; it outlives an uninstalled installation (installation_id
// becomes NULL, plugin_id and org_id stay, migration 0528) and is kept for
// the organisation's retention period: `organization.settings` key
// PLUGIN_LOG_RETENTION_SETTING_KEY, 30 to 3650 days, default 365
// (`pluginLogRetentionDays` in @grc/shared, which also falls back to the
// default for a damaged value, so a bad setting never widens the deletion).
//
// Nightly. Every organisation is handled on its own, with its own cutoff;
// a failure in one does not stop the others but fails the run.

import { db, organization } from "@grc/db";
import { pluginLogRetentionDays } from "@grc/shared";
import { sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

const DAY_MS = 24 * 60 * 60 * 1000;

function rowCount(result: unknown): number {
  if (Array.isArray(result)) return result.length;
  const r = result as { rowCount?: number; rows?: unknown[] } | null;
  return r?.rowCount ?? r?.rows?.length ?? 0;
}

export const processPluginExecutionLogRetention = withCronInstrumentation(
  "plugin-execution-log-retention",
  async (): Promise<{
    organisations: number;
    deleted: number;
    perOrg: { orgId: string; retentionDays: number; deleted: number }[];
  }> => {
    const orgs = await db
      .select({ id: organization.id, settings: organization.settings })
      .from(organization);

    const now = Date.now();
    const perOrg: { orgId: string; retentionDays: number; deleted: number }[] =
      [];
    const errors: string[] = [];
    let deleted = 0;

    for (const org of orgs) {
      const retentionDays = pluginLogRetentionDays(org.settings);
      const cutoff = new Date(now - retentionDays * DAY_MS).toISOString();
      try {
        const result = await db.execute(sql`
          DELETE FROM plugin_execution_log
           WHERE org_id = ${org.id}::uuid
             AND created_at < ${cutoff}::timestamptz
          RETURNING id
        `);
        const n = rowCount(result);
        deleted += n;
        perOrg.push({ orgId: org.id, retentionDays, deleted: n });
      } catch (err) {
        errors.push(
          `${org.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (errors.length > 0) {
      throw new Error(
        `plugin-execution-log-retention: ${errors.length} organisation(s) failed — ${errors.join("; ")}`,
      );
    }

    return { organisations: orgs.length, deleted, perOrg };
  },
);
