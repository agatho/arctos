import { toRows, firstRow } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { crisisRiskLevels } from "@/lib/crisis-severity";
import { organisationLocale } from "@/lib/output-locale";
import { outputTranslator } from "@/lib/output-i18n";

/**
 * POST /api/v1/bcms/erm-sync
 * Synchronizes high-risk crisis scenarios into the ERM risk register.
 * - Reads threshold from erm_sync_config (module_key = 'bcms')
 * - Creates risk entries for crisis_scenarios where risk_score >= threshold and erm_risk_id IS NULL
 * - Updates crisis_scenario.erm_risk_id and erm_synced_at
 *
 * [OP-497] The risk is a record every member of the organisation reads, so
 * its title and description are written in the organisation's default
 * language (rule 3 in lib/output-locale.ts), not fixed German. Its inherent
 * impact is the 1-5 ERM level of the scenario's severity: the enum text
 * (`level_3_crisis`) used to be written into the integer column.
 */
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bcms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const t = outputTranslator(
    await organisationLocale(ctx.orgId),
    "serverOutput.records.ermSync",
  );

  const synced = await withAuditContext(ctx, async (tx) => {
    // 1. Read threshold from erm_sync_config
    const configResult = await tx.execute(
      sql`SELECT score_threshold FROM erm_sync_config
          WHERE org_id = ${ctx.orgId} AND module_key = 'bcms'
          LIMIT 1`,
    );
    const threshold = firstRow(configResult)?.score_threshold ?? 12;

    // 2. Find crisis scenarios eligible for sync
    const candidates = await tx.execute(
      // [OP-465] The column is `severity`, and crisis_scenario has no soft
      // delete; `severity_level` and `deleted_at` made the sync fail.
      sql`SELECT id, name, risk_score, likelihood, severity AS severity_level
          FROM crisis_scenario
          WHERE org_id = ${ctx.orgId}
            AND risk_score IS NOT NULL
            AND risk_score >= ${threshold}
            AND erm_risk_id IS NULL`,
    );

    if (!toRows(candidates).length) {
      return [];
    }

    const results: Array<{ crisisId: string; riskId: string; title: string }> =
      [];

    // 3. For each candidate, create a risk entry and link back
    for (const row of toRows(candidates)) {
      const name = String(row.name ?? "");
      const title = t("riskTitle", { name });
      // [OP-538] Likelihood and impact come from the scenario itself:
      // crisisRiskLevels() takes the impact from the severity level (the
      // same 1-5 table the crisis risk panel uses) and the scenario's own
      // likelihood; a scenario without one gets it back from its risk score
      // (risk_score = likelihood x impact, see 0091 and the risk panel).
      // risk_score_inherent is then computed by compute_risk_scores(). The
      // insert used to name `inherent_score`, a column risk does not have,
      // so every sync failed with 42703.
      const { likelihood, impact } = crisisRiskLevels({
        severity:
          typeof row.severity_level === "string" ? row.severity_level : null,
        likelihood: row.likelihood == null ? null : Number(row.likelihood),
        riskScore: row.risk_score == null ? null : Number(row.risk_score),
      });
      const riskResult = await tx.execute(
        sql`INSERT INTO risk (
              id, org_id, title, description,
              risk_source, risk_category, status,
              inherent_likelihood, inherent_impact,
              created_by, created_at, updated_at
            ) VALUES (
              gen_random_uuid(), ${ctx.orgId}, ${title},
              ${t("riskDescription", { name })},
              'bcm', 'operational', 'identified',
              ${likelihood}, ${impact},
              ${ctx.userId}, NOW(), NOW()
            )
            RETURNING id`,
      );

      const riskId = firstRow(riskResult)?.id as string;

      // 4. Update crisis_scenario with erm_risk_id
      await tx.execute(
        sql`UPDATE crisis_scenario
            SET erm_risk_id = ${riskId},
                erm_synced_at = NOW(),
                updated_at = NOW()
            WHERE id = ${row.id} AND org_id = ${ctx.orgId}`,
      );

      results.push({
        crisisId: row.id as string,
        riskId,
        title,
      });
    }

    return results;
  });

  return Response.json({
    data: {
      syncedCount: synced.length,
      items: synced,
    },
  });
});
