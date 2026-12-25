// [ARCTOS-FULL-2026-08-31 / WP6]
//
// `aiCompleteGoverned()` — the one path by which a business route or a
// cron obtains a model response. It bundles the five controls that the
// audit reported as individually missing across 23 routes:
//
//   S05-01/-02/-03/-22  Provider per ORG policy, fail-closed
//   S05-09              Output validation against a schema
//   S05-11              Logging WITH provider and jurisdiction
//   S05-12              Transparency notice in the response (AI Act Art. 50)
//   S05-23              Length caps and prompt hash instead of prompt text
//
// Why a wrapper and not 23 individual fixes: the audit report shows
// exactly the pattern that emerges when every route brings its own
// variant — 5 of 23 with a rate limit, 7 of 23 with logging, 3 of 23 with
// schema validation, 2 with a hard-coded `provider: "claude_api"`. A
// central call point makes the next route compliant automatically,
// instead of once again making coverage depend on someone remembering it.

import { createHash } from "node:crypto";
import { aiComplete } from "./router";
import {
  AiPolicyViolationError,
  providerPlacements,
  type OrgAiPolicySnapshot,
} from "./policy";
import {
  loadOrgAiPolicy,
  type LoadedOrgAiPolicy,
  type SqlExecutor,
} from "./org-policy";
import type { AiCompletionResponse, AiMessage, AiProvider } from "./types";

/** Minimal contract that a Zod schema satisfies structurally. */
export interface OutputSchema<T> {
  safeParse(value: unknown): { success: boolean; data?: T; error?: unknown };
}

export class AiOutputInvalidError extends Error {
  readonly rawSample: string;
  constructor(message: string, rawSample: string) {
    super(message);
    this.name = "AiOutputInvalidError";
    this.rawSample = rawSample;
  }
}

/**
 * Transparency notice per AI Act Art. 50 / GDPR Art. 13. Returned by EVERY
 * AI route together with the response, so that the UI can display the
 * notice without reinventing it per feature — the audit found it in 3 of
 * 23 features (S05-12).
 */
export interface AiDisclosure {
  /** Key from `ai_feature_registry`. */
  feature: string;
  aiGenerated: true;
  provider: AiProvider;
  model: string;
  /** `local` = the data has not left the installation. */
  processing: "local" | "third_country";
  processingCountry: string;
  processingController: string;
  /** Only for `third_country`: transfer to a third country. */
  thirdCountryTransfer: boolean;
  egressMode: OrgAiPolicySnapshot["egressMode"];
  policySource: OrgAiPolicySnapshot["modeSource"];
  /**
   * Short English text, for logs and API clients without a catalogue. The
   * web UI renders the catalogue sentence `common.ai.notice.<processing>`
   * with the same `processingController` / `processingCountry`, so the
   * notice follows the user's language and still states what happened.
   */
  notice: string;
  /** Human review required? Always true on interactive paths. */
  humanReviewRequired: boolean;
}

export interface GovernedRequest<T = unknown> {
  /** Key from `ai_feature_registry` — mandatory, not free text. */
  feature: string;
  orgId: string;
  userId?: string | null;
  messages: AiMessage[];
  maxTokens?: number;
  temperature?: number;
  model?: string;
  /** Preference from the request; checked against the policy. */
  requestedProvider?: AiProvider | null;
  containsPersonalData?: boolean;
  /** Business object the call refers to (for the evidence trail). */
  entityType?: string | null;
  entityId?: string | null;
  /**
   * Schema of the model output. Without a schema the raw text is
   * returned — that is expressly intended only for paths that reuse the
   * text as text (translation).
   */
  outputSchema?: OutputSchema<T>;
  /** Turns the raw text into the object that `outputSchema` checks. */
  parse?: (raw: string) => unknown;
  /** Preloaded policy (saves a query in loops). */
  policy?: LoadedOrgAiPolicy;
  /**
   * Org-scoped connection for the log tables. Only for callers without
   * a request context (worker crons) — otherwise the `db` proxy
   * automatically uses the right connection via AsyncLocalStorage.
   * `ai_egress_log` and `ai_prompt_log` have RLS + FORCE; without
   * `app.current_org_id` set, the INSERT fails at the WITH CHECK policy
   * (exactly the pattern from S05-08).
   */
  logDb?: SqlExecutor;
  humanReviewRequired?: boolean;
}

export interface GovernedResult<T> {
  /** Validated output (or the raw text when no schema is set). */
  data: T;
  text: string;
  provider: AiProvider;
  model: string;
  usage?: AiCompletionResponse["usage"];
  latencyMs: number;
  disclosure: AiDisclosure;
  policy: LoadedOrgAiPolicy;
  /** Row in `ai_egress_log` — attached to persisted outputs as provenance. */
  egressLogId: string | null;
  /** SHA-256 of the prompt sent (no plain text). */
  promptSha256: string;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function noticeText(
  placement: "local" | "third_country",
  controller: string,
  country: string,
): string {
  return placement === "local"
    ? "AI-generated suggestion. Processing took place exclusively on a model in " +
        "the operator's network; the content did not leave the installation. " +
        "Please review it on its merits — the output may be wrong."
    : `AI-generated suggestion. To produce it, the underlying content was sent to ` +
        `${controller} (${country}). Please review it on its merits — the output may ` +
        `be wrong.`;
}

/**
 * Writes `ai_prompt_log` and `ai_egress_log`. Errors while recording are
 * logged, but not swallowed and forgotten as in the old `catch {}` of the
 * translation route (S05-11): they appear on stderr with the real error
 * text.
 */
async function record(args: {
  orgId: string;
  userId?: string | null;
  feature: string;
  outcome: "completed" | "blocked" | "provider_error" | "invalid_output";
  provider?: AiProvider | null;
  model?: string | null;
  policy: OrgAiPolicySnapshot;
  containsPersonalData: boolean;
  promptText: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
  entityType?: string | null;
  entityId?: string | null;
  policyReason?: string | null;
  logDb?: SqlExecutor;
}): Promise<string | null> {
  try {
    // Load `@grc/db` ONLY when no adapter was passed in: loading the module
    // sets up connection pools and starts the runtime role check. Callers
    // without a request context (crons, tests) pass in their own
    // org-scoped connection.
    const { sql } = await import("drizzle-orm");
    const db = (args.logDb ?? (await import("@grc/db")).db) as {
      execute: (q: unknown) => Promise<unknown>;
    };
    const placements = providerPlacements(args.policy.localRegion);
    const placement = args.provider ? placements[args.provider] : null;
    const promptHash = sha256(args.promptText);

    const inserted = (await db.execute(sql`
      INSERT INTO ai_egress_log (
        org_id, user_id, feature, outcome, provider, model,
        provider_placement, provider_country, provider_regions,
        egress_mode, contains_personal_data, prompt_sha256, prompt_chars,
        input_tokens, output_tokens, latency_ms, entity_type, entity_id, policy_reason
      ) VALUES (
        ${args.orgId}::uuid,
        ${args.userId ?? null}::uuid,
        ${args.feature},
        ${args.outcome},
        ${args.provider ?? null},
        ${args.model ?? null},
        ${placement?.kind ?? null},
        ${placement?.country ?? null},
        ${JSON.stringify(placement?.regions ?? [])}::jsonb,
        ${args.policy.egressMode}::ai_egress_mode,
        ${args.containsPersonalData},
        ${promptHash},
        ${args.promptText.length},
        ${args.inputTokens ?? null},
        ${args.outputTokens ?? null},
        ${args.latencyMs ?? null},
        ${args.entityType ?? null},
        ${args.entityId ?? null}::uuid,
        ${args.policyReason ?? null}
      )
      RETURNING id
    `)) as unknown as Array<{ id: string }>;
    const egressLogId = inserted?.[0]?.id ?? null;

    // `ai_prompt_log` remains the cost/usage view (GET /ai/usage).
    // It is only written when a provider was actually contacted.
    if (args.provider && args.outcome !== "blocked") {
      await db.execute(sql`
        INSERT INTO ai_prompt_log (
          org_id, user_id, prompt_template, input_tokens, output_tokens,
          model, latency_ms, cached_result, provider, feature,
          entity_type, entity_id, contains_personal_data, prompt_sha256, outcome
        ) VALUES (
          ${args.orgId}::uuid, ${args.userId ?? null}::uuid, ${args.feature},
          ${args.inputTokens ?? 0}, ${args.outputTokens ?? 0},
          ${args.model ?? "unknown"}, ${args.latencyMs ?? 0}, false,
          ${args.provider}, ${args.feature},
          ${args.entityType ?? null}, ${args.entityId ?? null}::uuid,
          ${args.containsPersonalData}, ${promptHash}, ${args.outcome}
        )
      `);
    }
    return egressLogId;
  } catch (err) {
    // Recording must not make the business call fail — but it does not
    // vanish silently either.
    console.error(
      `[ai/governed] recording failed for feature=${args.feature} outcome=${args.outcome}:`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

/**
 * The central call point. Throws
 *   * `AiPolicyViolationError` — the policy forbids the call
 *   * `AiOutputInvalidError`   — the model output does not match the schema
 *   * the provider error       — provider not reachable
 * and records in all three cases.
 */
export async function aiCompleteGoverned<T = string>(
  req: GovernedRequest<T>,
): Promise<GovernedResult<T>> {
  const policy =
    req.policy ?? (await loadOrgAiPolicy(req.orgId, { db: req.logDb }));
  const promptText = req.messages.map((m) => m.content).join("\n\n");
  const containsPersonalData = Boolean(req.containsPersonalData);

  let response: AiCompletionResponse;
  const startMs = Date.now();
  try {
    response = await aiComplete({
      messages: req.messages,
      maxTokens: req.maxTokens,
      temperature: req.temperature,
      model: req.model,
      provider: req.requestedProvider ?? undefined,
      containsPersonalData,
      policy,
    });
  } catch (err) {
    const isPolicy = err instanceof AiPolicyViolationError;
    await record({
      orgId: req.orgId,
      userId: req.userId,
      feature: req.feature,
      outcome: isPolicy ? "blocked" : "provider_error",
      provider: isPolicy ? null : (req.requestedProvider ?? null),
      policy,
      containsPersonalData,
      promptText,
      latencyMs: Date.now() - startMs,
      entityType: req.entityType,
      entityId: req.entityId,
      policyReason: err instanceof Error ? err.message : String(err),
      logDb: req.logDb,
    });
    throw err;
  }

  const latencyMs = Date.now() - startMs;
  const placements = providerPlacements(policy.localRegion);
  const placement = placements[response.provider];

  const disclosure: AiDisclosure = {
    feature: req.feature,
    aiGenerated: true,
    provider: response.provider,
    model: response.model,
    processing: placement.kind,
    processingCountry: placement.country,
    processingController: placement.controller,
    thirdCountryTransfer: placement.kind === "third_country",
    egressMode: policy.egressMode,
    policySource: policy.modeSource,
    notice: noticeText(placement.kind, placement.controller, placement.country),
    humanReviewRequired: req.humanReviewRequired ?? true,
  };

  // ── Output validation (S05-09) ───────────────────────────────────
  let data: T;
  if (req.outputSchema) {
    const raw = req.parse ? req.parse(response.text) : response.text;
    const parsed = req.outputSchema.safeParse(raw);
    if (!parsed.success || parsed.data === undefined) {
      await record({
        orgId: req.orgId,
        userId: req.userId,
        feature: req.feature,
        outcome: "invalid_output",
        provider: response.provider,
        model: response.model,
        policy,
        containsPersonalData,
        promptText,
        inputTokens: response.usage?.inputTokens,
        outputTokens: response.usage?.outputTokens,
        latencyMs,
        entityType: req.entityType,
        entityId: req.entityId,
        policyReason: "output schema validation failed",
        logDb: req.logDb,
      });
      throw new AiOutputInvalidError(
        "The model output does not match the expected schema.",
        response.text.slice(0, 300),
      );
    }
    data = parsed.data;
  } else {
    data = response.text as unknown as T;
  }

  const egressLogId = await record({
    orgId: req.orgId,
    userId: req.userId,
    feature: req.feature,
    outcome: "completed",
    provider: response.provider,
    model: response.model,
    policy,
    containsPersonalData,
    promptText,
    inputTokens: response.usage?.inputTokens,
    outputTokens: response.usage?.outputTokens,
    latencyMs,
    entityType: req.entityType,
    entityId: req.entityId,
    logDb: req.logDb,
  });

  return {
    data,
    text: response.text,
    provider: response.provider,
    model: response.model,
    usage: response.usage,
    latencyMs,
    disclosure,
    policy,
    egressLogId,
    promptSha256: sha256(promptText),
  };
}
