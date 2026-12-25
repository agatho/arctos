// GET /api/v1/ai/features — self-classification of the AI functions (EU AI Act)
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-12]
//
// The audit: "A self-classification of the product's own AI functions does
// not exist … the user would have to inventory manually the AI functions
// of the product that is supposed to help them with AI Act compliance."
// This route delivers the inventory from `ai_feature_registry` (migration
// 0415) — including risk class, rationale, transparency obligation and the
// statement of which function works WITHOUT a human in the loop.
//
// In addition: the actual usage per function from `ai_egress_log`, so
// that an operator can back up Art. 26 AI Act ("deployer obligations")
// with numbers instead of with an assertion.

import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { loadOrgAiPolicy } from "@grc/ai";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

interface RegistryRow {
  feature_key: string;
  module: string;
  title_de: string;
  title_en: string;
  purpose_de: string;
  ai_act_role: string;
  ai_act_risk_class: string;
  risk_class_rationale: string;
  transparency_required: boolean;
  human_in_the_loop: boolean;
  persists_output: boolean;
  processes_personal_data: boolean;
  api_path: string;
}

interface UsageRow {
  feature: string;
  calls: number;
  blocked: number;
  invalid_output: number;
  third_country_calls: number;
  last_used: string | null;
}

export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const policy = await loadOrgAiPolicy(ctx.orgId);

  const features = (await db.execute(sql`
    SELECT feature_key, module, title_de, title_en, purpose_de, ai_act_role,
           ai_act_risk_class, risk_class_rationale, transparency_required,
           human_in_the_loop, persists_output, processes_personal_data, api_path
      FROM ai_feature_registry
     ORDER BY module, feature_key
  `)) as unknown as RegistryRow[];

  const usage = (await db.execute(sql`
    SELECT feature,
           count(*) FILTER (WHERE outcome = 'completed')::int      AS calls,
           count(*) FILTER (WHERE outcome = 'blocked')::int        AS blocked,
           count(*) FILTER (WHERE outcome = 'invalid_output')::int AS invalid_output,
           count(*) FILTER (WHERE provider_placement = 'third_country')::int
                                                                   AS third_country_calls,
           max(created_at)::text                                   AS last_used
      FROM ai_egress_log
     WHERE org_id = ${ctx.orgId}::uuid
     GROUP BY feature
  `)) as unknown as UsageRow[];

  const usageByFeature = new Map(usage.map((u) => [u.feature, u]));

  return Response.json({
    data: {
      aiActRole: "deployer",
      egressMode: policy.egressMode,
      // None of the functions falls under Annex III; the rationale is
      // given per row in `risk_class_rationale`.
      highRiskFeatures: features.filter((f) => f.ai_act_risk_class === "high")
        .length,
      unattendedFeatures: features
        .filter((f) => !f.human_in_the_loop)
        .map((f) => f.feature_key),
      features: features.map((f) => ({
        featureKey: f.feature_key,
        module: f.module,
        title: { de: f.title_de, en: f.title_en },
        purpose: f.purpose_de,
        aiActRole: f.ai_act_role,
        riskClass: f.ai_act_risk_class,
        riskClassRationale: f.risk_class_rationale,
        transparencyRequired: f.transparency_required,
        humanInTheLoop: f.human_in_the_loop,
        persistsOutput: f.persists_output,
        processesPersonalData: f.processes_personal_data,
        apiPath: f.api_path,
        usage: usageByFeature.get(f.feature_key) ?? {
          calls: 0,
          blocked: 0,
          invalid_output: 0,
          third_country_calls: 0,
          last_used: null,
        },
      })),
    },
  });
});
