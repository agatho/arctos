// Cron Job: Regulatory Relevance Scorer (runs after feed fetcher)
// Scores new regulatory feed items for relevance per organization using AI.
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-09, S05-06, S05-11, S05-12, S05-01]
//
// This was the most serious single case of S05-09 and the product's only
// unsupervised AI path. Four defects, all fixed:
//
//  1. **Substitute score 50.** On an unparseable model response the job
//     wrote
//         result = { relevanceScore: 50, reasoning: "Unable to parse AI
//                    response", affectedModules: [] };
//     and persisted that as a regular score — indistinguishable from a
//     real one. Now the output is validated against
//     `regulatoryRelevanceSchema` and on failure **nothing** is
//     written; the failure appears as `invalid_output` in
//     `ai_egress_log` and in the job's return value (`invalidOutput`).
//     The same pattern as S14-02 (fabricated evidence) — a
//     placeholder that looks like a result is worse than a
//     gap.
//  2. **NaN through the clamp.** `Math.max(0, Math.min(100, NaN))` is
//     `NaN`; the value went into the column. `z.number().int()` rules
//     that out.
//  3. **No org context.** The job used the base pool without
//     `app.current_org_id`. `regulatory_relevance_score` carries
//     RLS + FORCE; in a `grc_app` deployment every INSERT failed on
//     the WITH CHECK policy (the same silent non-function as
//     S05-08). Every organisation is now processed in `withOrgContext`.
//  4. **Unhardened prompt.** The title and summary of the item
//     came from an external feed and stood raw in the running text —
//     third-party content with a direct effect on a persisted score.
//     Now via `buildRegulatoryRelevancePrompt` in the data envelope.

import {
  db,
  regulatoryFeedItem,
  regulatoryRelevanceScore,
  organization,
  withOrgReadContext,
} from "@grc/db";
import { eq, isNull, sql, and } from "drizzle-orm";
import {
  AiOutputInvalidError,
  AiPolicyViolationError,
  aiCompleteGoverned,
  buildRegulatoryRelevancePrompt,
  loadOrgAiPolicy,
  regulatoryRelevanceSchema,
} from "@grc/ai";
import { withCronInstrumentation } from "../lib/cron-instrument";

import { log } from "../lib/logger";
interface RelevanceScorerResult {
  processed: number;
  scored: number;
  notified: number;
  /** The model returned no schema-conformant score — nothing stored. */
  invalidOutput: number;
  /** The organisation's policy forbids the call — nothing stored. */
  policyBlocked: number;
  errors: number;
}

/** Provider responses are JSON objects, not arrays — dedicated parser. */
function parseJsonObject(text: string): unknown {
  const stripped = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const match = stripped.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

export const processRegulatoryRelevanceScorer = withCronInstrumentation(
  "regulatory-relevance-scorer",
  async (): Promise<RelevanceScorerResult> => {
    let processed = 0;
    let scored = 0;
    let notified = 0;
    let invalidOutput = 0;
    let policyBlocked = 0;
    let errors = 0;

    const orgs = await db
      .select({ id: organization.id, name: organization.name })
      .from(organization)
      .where(isNull(organization.deletedAt));

    const recentItems = await db
      .select()
      .from(regulatoryFeedItem)
      .where(
        sql`${regulatoryFeedItem.fetchedAt} >= NOW() - INTERVAL '24 hours'`,
      )
      .limit(50);

    for (const org of orgs) {
      // Load the policy once per organisation, not once per item.
      let policy;
      try {
        // Org context set: `ai_org_policy` carries RLS + FORCE, and the
        // worker runs as `grc_app` depending on the deployment.
        policy = await withOrgReadContext(org.id, (tx) =>
          loadOrgAiPolicy(org.id, { db: tx as never }),
        );
      } catch (err) {
        errors++;
        log.error("[regulatory-relevance-scorer] policy load failed for org", {
          orgId: org.id,
          err,
        });
        continue;
      }

      // Adapter for the log tables: `ai_egress_log` and
      // `ai_prompt_log` carry RLS + FORCE. Every `execute` runs in its own
      // connection with `app.current_org_id` set, instead of holding a
      // reserved connection across the (up to two-minute) provider call.
      const orgLogDb = {
        execute: (query: never) =>
          withOrgReadContext(org.id, (tx) =>
            (
              tx as unknown as { execute: (q: never) => Promise<unknown> }
            ).execute(query),
          ),
      };

      // `disabled` → do not even start per item.
      if (policy.egressMode === "disabled") {
        policyBlocked += recentItems.length;
        continue;
      }

      for (const item of recentItems) {
        try {
          const alreadyScored = await withOrgReadContext(org.id, async (tx) => {
            const [existing] = await tx
              .select({ id: regulatoryRelevanceScore.id })
              .from(regulatoryRelevanceScore)
              .where(
                and(
                  eq(regulatoryRelevanceScore.feedItemId, item.id),
                  eq(regulatoryRelevanceScore.orgId, org.id),
                ),
              )
              .limit(1);
            return Boolean(existing);
          });

          if (alreadyScored) {
            processed++;
            continue;
          }

          let result;
          try {
            result = await aiCompleteGoverned({
              feature: "worker.regulatory_relevance_scorer",
              orgId: org.id,
              policy,
              logDb: orgLogDb,
              entityType: "regulatory_feed_item",
              entityId: item.id,
              // No human in the loop: the job is explicitly listed in
              // `ai_feature_registry` as
              // `human_in_the_loop = false`.
              humanReviewRequired: false,
              messages: buildRegulatoryRelevancePrompt({
                orgName: org.name,
                item: {
                  source: item.source,
                  title: item.title,
                  summary: item.summary ?? null,
                  category: item.category ?? null,
                  jurisdictions: item.jurisdictions ?? null,
                  frameworks: item.frameworks ?? null,
                },
              }),
              maxTokens: 500,
              temperature: 0.1,
              parse: parseJsonObject,
              outputSchema: regulatoryRelevanceSchema,
            });
          } catch (err) {
            // Name-based in addition to instanceof: with separate
            // module instances (bundling, test mocks) the class identity
            // is not guaranteed, the name is.
            const errName = (err as { name?: string })?.name;
            if (
              err instanceof AiOutputInvalidError ||
              errName === "AiOutputInvalidError"
            ) {
              // NO substitute score. The item stays unscored and is
              // retried in the next run.
              invalidOutput++;
              log.warn(
                "[regulatory-relevance-scorer] unusable model output — nothing persisted",
                { itemId: item.id, orgId: org.id },
              );
              continue;
            }
            if (
              err instanceof AiPolicyViolationError ||
              errName === "AiPolicyViolationError"
            ) {
              policyBlocked++;
              const code =
                (err as { code?: string }).code ?? "policy_violation";
              log.warn(
                "[regulatory-relevance-scorer] blocked by AI policy for org",
                {
                  orgId: org.id,
                  code,
                },
              );
              // The policy applies to all items of this org.
              break;
            }
            throw err;
          }

          await withOrgReadContext(org.id, async (tx) => {
            await tx.execute(sql`
              INSERT INTO regulatory_relevance_score (
                feed_item_id, org_id, relevance_score, reasoning,
                affected_modules, is_notified,
                ai_provider, ai_model, prompt_sha256, egress_log_id,
                is_ai_generated, review_status
              ) VALUES (
                ${item.id}::uuid, ${org.id}::uuid,
                ${result.data.relevanceScore}, ${result.data.reasoning},
                ${result.data.affectedModules}::text[], false,
                ${result.provider}, ${result.model},
                ${result.promptSha256}, ${result.egressLogId}::uuid,
                true, 'unreviewed'
              )
            `);
          });

          scored++;
          if (result.data.relevanceScore >= 70) notified++;
          processed++;
        } catch (err) {
          errors++;
          log.error("[regulatory-relevance-scorer] item failed", {
            itemId: item.id,
            orgId: org.id,
            err,
          });
        }
      }
    }

    return {
      processed,
      scored,
      notified,
      invalidOutput,
      policyBlocked,
      errors,
    };
  },
);
