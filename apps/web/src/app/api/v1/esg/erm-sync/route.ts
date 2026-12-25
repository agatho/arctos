import { toRows, firstRow } from "@grc/db";
import { requireModule } from "@grc/auth";
import { sql } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { problem, getRequestId } from "@/lib/api-errors";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationLocale } from "@/lib/output-locale";
import { outputTranslator } from "@/lib/output-i18n";

/**
 * POST /api/v1/esg/erm-sync
 * Synchronizes material ESG risk IROs into the ERM risk register.
 * - Reads threshold from erm_sync_config (module_key = 'esg')
 * - Creates risk entries for materiality_iro where is_material = true,
 *   iro_type = 'risk', financial_materiality_score >= threshold, erm_risk_id IS NULL
 * - Updates materiality_iro.erm_risk_id and erm_synced_at
 */
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "esg_manager",
    "esg_contributor",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // [OP-532] The synchronised risk is a record every member reads: written
  // in the organisation's default language (`serverOutput.records.ermSync`).
  const recordText = outputTranslator(
    await organisationLocale(ctx.orgId),
    "serverOutput.records.ermSync",
  );
  const synced = await withAuditContext(ctx, async (tx) => {
    // 1. Read threshold from erm_sync_config
    const configResult = await tx.execute(
      sql`SELECT score_threshold FROM erm_sync_config
          WHERE org_id = ${ctx.orgId} AND module_key = 'esg'
          LIMIT 1`,
    );
    const threshold = firstRow(configResult)?.score_threshold ?? 15;

    // 2. Find material risk IROs eligible for sync
    const candidates = await tx.execute(
      sql`SELECT mi.id, mi.title, mi.esrs_topic,
                 mi.financial_materiality_score, mi.impact_materiality_score
          FROM materiality_iro mi
          WHERE mi.org_id = ${ctx.orgId}
            AND mi.is_material = true
            AND mi.iro_type = 'risk'
            AND mi.financial_materiality_score IS NOT NULL
            AND mi.financial_materiality_score >= ${threshold}
            AND mi.erm_risk_id IS NULL`,
    );

    if (!toRows(candidates).length) {
      return [];
    }

    const results: Array<{ iroId: string; riskId: string; title: string }> = [];

    // 3. For each candidate, create a risk entry and link back
    for (const row of toRows(candidates)) {
      const title = recordText("esgRiskTitle", { title: String(row.title) });
      const description = recordText("esgRiskDescription", {
        topic: String(row.esrs_topic),
        financial: String(row.financial_materiality_score),
        impact:
          row.impact_materiality_score == null
            ? recordText("notAvailable")
            : String(row.impact_materiality_score),
      });

      // [OP-536] The insert named `inherent_score`, a column risk does not
      // have: every sync failed with 42703 and no IRO ever reached the ERM
      // register. risk_score_inherent is computed by compute_risk_scores()
      // from likelihood x impact; the financial materiality score (0-100)
      // maps onto the 1-5 impact scale.
      const impact = Math.max(
        1,
        Math.min(5, Math.ceil(Number(row.financial_materiality_score) / 20)),
      );
      const riskResult = await tx.execute(
        sql`INSERT INTO risk (
              id, org_id, title, description,
              risk_source, risk_category, status,
              inherent_likelihood, inherent_impact,
              created_by, created_at, updated_at
            ) VALUES (
              gen_random_uuid(), ${ctx.orgId}, ${title},
              ${description},
              'esg', 'esg', 'identified',
              3, ${impact},
              ${ctx.userId}, NOW(), NOW()
            )
            RETURNING id`,
      );

      const riskId = firstRow(riskResult)?.id as string;

      // 4. Update materiality_iro with erm_risk_id
      await tx.execute(
        sql`UPDATE materiality_iro
            SET erm_risk_id = ${riskId},
                erm_synced_at = NOW(),
                updated_at = NOW()
            WHERE id = ${row.id} AND org_id = ${ctx.orgId}`,
      );

      results.push({
        iroId: row.id as string,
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
// #NIGHT-018: this is a sync trigger — POST-only. Make the Allow header
// explicit so callers don't have to read source.
export function GET(req: Request) {
  return problem.methodNotAllowed({
    requestId: getRequestId(req),
    instance: req.url,
    method: "GET",
    allow: ["POST"],
  });
}
