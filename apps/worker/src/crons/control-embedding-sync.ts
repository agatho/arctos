// Cron Job: Control Embedding Sync (companion to migration 0377)
//
// Keeps `control_embedding` in sync with the org's controls so that
// POST /api/v1/ai/suggest-controls can rank candidate controls by
// pgvector cosine similarity instead of the token-overlap heuristic.
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-08, S05-07, S05-11]
//
// ── S05-08: the job was permanently non-functional and reported that as success
//
// It ran over the base pool WITHOUT org context. The policy from 0377 used
// `current_setting('app.current_org_id')` without `missing_ok`, so that the
// candidate query as `grc_app` aborted with
//     ERROR: unrecognized configuration parameter "app.current_org_id"
// The `catch` caught that, logged "pgvector not installed" as the cause
// (although pgvector was installed and the table existed) and returned
// `{ skipped: true }` — which `withCronInstrumentation` books as a
// SUCCESSFUL run. `control_embedding` stayed empty for ever;
// `suggest-controls` silently reverted to the token-overlap heuristic.
//
// Reassessment after WP2: 0397 normalised all policies to
// `NULLIF(current_setting('app.current_org_id', true), '')::uuid`.
// The query no longer throws — instead it returns ZERO rows without
// context, and the INSERT fails on the WITH CHECK policy. A loud error has
// thus become a silent zero: the same defect, less visible.
//
// Hence here: the job iterates over the organisations and processes each
// in `withOrgReadContext()`. And — this is the second part of the
// finding — a failure is no longer reported as a "skip". A run that could
// process 0 of N organisations reports `degraded: true` with the real
// error message.
//
// ── S05-07: the embedding path knew no privacy routing
//
// `getEmbeddingProvider()` preferred OpenAI over Ollama. An operator with
// Ollama AND an OPENAI_API_KEY thereby sent the title and description of
// EVERY control of EVERY tenant to OpenAI. The job now checks the org
// policy before the first call: if it requires local processing
// (`local_only`/`eu_only`), an organisation is skipped as long as the
// embedding provider is a third-country provider.

import {
  db,
  control,
  controlEmbedding,
  organization,
  withOrgReadContext,
} from "@grc/db";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import {
  generateEmbedding,
  getEmbeddingProvider,
  providerPlacements,
  localModelRegion,
  loadOrgAiPolicy,
  type AiProvider,
} from "@grc/ai";
import { controlEmbeddingContentHash, controlEmbeddingText } from "@grc/shared";
import { withCronInstrumentation } from "../lib/cron-instrument";

import { log } from "../lib/logger";
const BATCH_LIMIT = 50;

interface ControlEmbeddingSyncResult {
  skipped: boolean;
  /** At least one organisation could not be processed. */
  degraded: boolean;
  orgsTotal: number;
  orgsProcessed: number;
  /** Skipped because the policy forbids third-country embeddings. */
  orgsPolicyBlocked: number;
  candidates: number;
  processed: number;
  errors: number;
  model?: string;
  reason?: string;
}

export const processControlEmbeddingSync = withCronInstrumentation(
  "control-embedding-sync",
  async (): Promise<ControlEmbeddingSyncResult> => {
    const provider = getEmbeddingProvider();
    if (!provider) {
      // This is the ONLY legitimate skip: the operator has not enabled an
      // embedding provider. No error, no degradation.
      log.info(
        "[control-embedding-sync] no embedding provider configured (OPENAI_API_KEY or OLLAMA_BASE_URL) — skipping run",
      );
      return {
        skipped: true,
        degraded: false,
        orgsTotal: 0,
        orgsProcessed: 0,
        orgsPolicyBlocked: 0,
        candidates: 0,
        processed: 0,
        errors: 0,
        reason: "no_embedding_provider_configured",
      };
    }

    // The embedding provider is either `openai` (third country) or
    // `ollama` (local) — the same jurisdiction table as in the router.
    const placements = providerPlacements(localModelRegion());
    const embeddingPlacement = placements[provider.provider as AiProvider];
    const isThirdCountry = embeddingPlacement?.kind === "third_country";

    // SQL twin of @grc/shared controlEmbeddingContentHash — keep in sync.
    const contentHashSql = sql`encode(digest(coalesce(${control.title}, '') || E'\n' || coalesce(${control.description}, ''), 'sha256'), 'hex')`;

    const orgs = await db
      .select({ id: organization.id })
      .from(organization)
      .where(isNull(organization.deletedAt));

    let orgsProcessed = 0;
    let orgsPolicyBlocked = 0;
    let candidatesTotal = 0;
    let processed = 0;
    let errors = 0;
    const failures: string[] = [];

    for (const org of orgs) {
      try {
        const policy = await withOrgReadContext(org.id, (tx) =>
          loadOrgAiPolicy(org.id, { db: tx as never }),
        );

        if (policy.egressMode === "disabled") {
          orgsPolicyBlocked++;
          continue;
        }
        if (isThirdCountry && policy.egressMode !== "any_configured") {
          // S05-07: in practice, control texts contain names of
          // responsible persons and organisational units. If the
          // policy requires local processing, NOTHING is embedded for
          // this organisation — instead of doing it anyway.
          orgsPolicyBlocked++;
          log.warn(
            "[control-embedding-sync] embedding provider processes outside the policy — skipping org. " +
              "Set EMBEDDING_PROVIDER=ollama to embed locally.",
            {
              orgId: org.id,
              provider: provider.provider,
              country: embeddingPlacement?.country,
              egressMode: policy.egressMode,
            },
          );
          continue;
        }

        const candidates = await withOrgReadContext(org.id, (tx) =>
          tx
            .select({
              id: control.id,
              orgId: control.orgId,
              title: control.title,
              description: control.description,
            })
            .from(control)
            .leftJoin(
              controlEmbedding,
              eq(controlEmbedding.controlId, control.id),
            )
            .where(
              and(
                eq(control.orgId, org.id),
                isNull(control.deletedAt),
                or(
                  isNull(controlEmbedding.id),
                  ne(controlEmbedding.model, provider.model),
                  sql`${controlEmbedding.contentHash} <> ${contentHashSql}`,
                ),
              ),
            )
            .limit(BATCH_LIMIT),
        );

        candidatesTotal += candidates.length;
        orgsProcessed++;

        for (const c of candidates) {
          try {
            const vector = await generateEmbedding(
              controlEmbeddingText(c.title, c.description),
              provider,
            );
            const contentHash = controlEmbeddingContentHash(
              c.title,
              c.description,
            );
            const now = new Date();
            await withOrgReadContext(org.id, (tx) =>
              tx
                .insert(controlEmbedding)
                .values({
                  orgId: c.orgId,
                  controlId: c.id,
                  embedding: vector,
                  contentHash,
                  model: provider.model,
                  createdAt: now,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: controlEmbedding.controlId,
                  set: {
                    embedding: vector,
                    contentHash,
                    model: provider.model,
                    updatedAt: now,
                  },
                }),
            );
            processed++;
          } catch (err) {
            errors++;
            const msg = err instanceof Error ? err.message : String(err);
            failures.push(`control ${c.id}: ${msg}`);
            if (errors >= 3 && processed === 0) {
              // Provider evidently down — abort instead of burning the
              // whole batch; the next run retries.
              log.error(
                "[control-embedding-sync] aborting after 3 consecutive failures",
                { err: msg },
              );
              break;
            }
          }
        }
      } catch (err) {
        errors++;
        const msg = err instanceof Error ? err.message : String(err);
        failures.push(`org ${org.id}: ${msg}`);
        log.error("[control-embedding-sync] org failed", {
          orgId: org.id,
          err: msg,
        });
      }
    }

    // A run in which NO organisation could be processed, although
    // there are some and no policy forbade it, is not a success.
    // Exactly this distinction was missing at the time of the audit.
    const degraded =
      orgs.length > 0 && orgsProcessed === 0 && orgsPolicyBlocked < orgs.length;

    if (degraded) {
      log.error(
        "[control-embedding-sync] run degraded — no organisation could be processed",
        { failures: failures.slice(0, 5).join(" | ") },
      );
    }

    return {
      skipped: false,
      degraded,
      orgsTotal: orgs.length,
      orgsProcessed,
      orgsPolicyBlocked,
      candidates: candidatesTotal,
      processed,
      errors,
      model: provider.model,
      ...(failures.length > 0
        ? { reason: failures.slice(0, 5).join(" | ") }
        : {}),
    };
  },
);
