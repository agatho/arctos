/**
 * AI Provider Router (ADR-008)
 *
 * [ARCTOS-FULL-2026-08-31 / WP6 · S05-01, S05-02, S05-15]
 *
 * Two behavioural changes compared with the audited state, both of which
 * concern the product promise "no US cloud dependency":
 *
 *  1. **`claude_cli` is no longer available by default.** Previously:
 *
 *         if (process.env.CLAUDE_CLI_ENABLED !== "false") available.push("claude_cli");
 *
 *     An installation without a single AI variable thus reported
 *     `["claude_cli"]` and sent every prompt to Anthropic without the
 *     operator ever having decided anything. Now the CLI path must be
 *     enabled explicitly (`CLAUDE_CLI_ENABLED=true` or
 *     `CLAUDE_CLI_PATH`). Without AI configuration the list is empty and
 *     every AI route fails visibly — that is the intended state.
 *
 *  2. **No silent cloud fallback for personal data.**
 *     `containsPersonalData: true` without a local model now throws an
 *     `AiPolicyViolationError` instead of falling back to the cloud
 *     default. The same rule applies in `aiCompleteWithFailover` — the
 *     privacy condition there previously applied only to the FIRST
 *     attempt (S05-15).
 *
 * The org-specific policy (`packages/ai/src/policy.ts`) is passed through
 * via the optional `policy` field on the request. Callers that have an
 * org context use `aiCompleteGoverned()` from `governed.ts` and get it
 * automatically.
 */

import type {
  AiProvider,
  AiCompletionRequest,
  AiCompletionResponse,
} from "./types";
import {
  AiPolicyViolationError,
  DEFAULT_LOCAL_REGION,
  providerPlacements,
  selectProvider,
  type OrgAiPolicySnapshot,
} from "./policy";
import { callClaudeCli } from "./providers/claude-cli";
import { callClaudeApi } from "./providers/claude-api";
import { callOpenAI } from "./providers/openai";
import { callGemini } from "./providers/gemini";
import { callOllama } from "./providers/ollama";
import { callLmStudio } from "./providers/lmstudio";

const PROVIDER_FNS: Record<
  AiProvider,
  (req: AiCompletionRequest) => Promise<AiCompletionResponse>
> = {
  claude_cli: callClaudeCli,
  claude_api: callClaudeApi,
  openai: callOpenAI,
  gemini: callGemini,
  ollama: callOllama,
  lmstudio: callLmStudio,
};

export const ALL_PROVIDERS: AiProvider[] = [
  "claude_cli",
  "claude_api",
  "openai",
  "gemini",
  "ollama",
  "lmstudio",
];

export function isAiProvider(v: unknown): v is AiProvider {
  return typeof v === "string" && (ALL_PROVIDERS as string[]).includes(v);
}

/** Region in which the local models run (default EU). */
export function localModelRegion(): string {
  return process.env.AI_LOCAL_REGION?.trim() || DEFAULT_LOCAL_REGION;
}

/**
 * Which providers has the operator explicitly enabled?
 *
 * "Explicitly" is the whole design here: no provider is available without
 * a variable being set — not even `claude_cli` (S05-02).
 */
export function getAvailableProviders(): AiProvider[] {
  const available: AiProvider[] = [];

  // Claude CLI — subscription-based, no API key. It must therefore be
  // switched on explicitly, otherwise "nothing configured" would be
  // indistinguishable from "cloud default".
  if (
    process.env.CLAUDE_CLI_ENABLED === "true" ||
    (process.env.CLAUDE_CLI_PATH ?? "").trim().length > 0
  ) {
    available.push("claude_cli");
  }
  if (process.env.ANTHROPIC_API_KEY) available.push("claude_api");
  if (process.env.OPENAI_API_KEY) available.push("openai");
  if (process.env.GOOGLE_AI_API_KEY) available.push("gemini");
  if (process.env.OLLAMA_BASE_URL || process.env.OLLAMA_ENABLED === "true") {
    available.push("ollama");
  }
  if (
    process.env.LMSTUDIO_BASE_URL ||
    process.env.LMSTUDIO_ENABLED === "true"
  ) {
    available.push("lmstudio");
  }
  return available;
}

/** Local (egress-free) providers among the configured ones. */
export function getLocalProviders(): AiProvider[] {
  const placements = providerPlacements(localModelRegion());
  return getAvailableProviders().filter((p) => placements[p].kind === "local");
}

/**
 * The default the operator wants — or `null`.
 *
 * Previously this function ended with `?? "claude_cli"`: it returned a
 * cloud provider even when none was configured. Now "none" is a
 * representable state that callers must handle.
 */
export function getDefaultProvider(): AiProvider | null {
  const explicit = process.env.AI_DEFAULT_PROVIDER as AiProvider | undefined;
  const available = getAvailableProviders();
  if (explicit && isAiProvider(explicit) && available.includes(explicit)) {
    return explicit;
  }
  return available[0] ?? null;
}

/**
 * Policy snapshot for callers without an org context (system jobs,
 * health probe). It evaluates only the operator level; the org level is
 * supplied by `org-policy.ts`.
 */
export function operatorPolicySnapshot(): OrgAiPolicySnapshot {
  return {
    orgId: "",
    egressMode: "any_configured",
    allowedProviders: [],
    allowUserProviderChoice: true,
    defaultProvider: null,
    dataResidency: null,
    residencyRules: [],
    localRegion: localModelRegion(),
    modeSource: "operator_default",
  };
}

/**
 * Route an AI completion request to a provider.
 *
 * Order of decision:
 *   1. `request.policy` (org policy) — if set, `selectProvider()` alone
 *      decides. The user's preference (`request.provider`) is checked
 *      against the policy there.
 *   2. Without a policy: operator level, but still fail-closed for
 *      `containsPersonalData`.
 */
export async function aiComplete(
  request: AiCompletionRequest,
): Promise<AiCompletionResponse> {
  const policy = request.policy ?? operatorPolicySnapshot();
  const selection = selectProvider({
    policy,
    configured: getAvailableProviders(),
    operatorDefault: getDefaultProvider(),
    requested: request.provider ?? null,
    containsPersonalData: request.containsPersonalData,
  });

  const fn = PROVIDER_FNS[selection.provider];
  if (!fn) {
    throw new Error(`Unknown AI provider: ${selection.provider}`);
  }

  // The chosen provider is passed explicitly so that the provider
  // implementation and the logging see the same thing.
  return fn({ ...request, provider: selection.provider });
}

export { aiComplete as aiRouter };
export { AiPolicyViolationError };

// ──────────────────────────────────────────────────────────────────
// Failover wrapper (Wave-19-N2)
// ──────────────────────────────────────────────────────────────────
//
// [WP6 · S05-15] `fallbackProviders` used to be appended to the attempt
// list unfiltered. A timeout of the local model thus sent to OpenAI
// exactly the content the `containsPersonalData` flag was meant to
// protect. The list now goes through the same policy check as the first
// attempt; non-permitted fallbacks are discarded, not attempted.

export interface FailoverOptions {
  /** Providers to try in order if the primary attempt fails. */
  fallbackProviders?: AiProvider[];
  /** Per-attempt timeout in milliseconds. */
  timeoutMs?: number;
  /** Notification hook fired on every attempt — for audit-log. */
  onAttempt?: (event: {
    provider: AiProvider;
    attempt: number;
    success: boolean;
    error?: string;
    elapsedMs: number;
  }) => void | Promise<void>;
  /** Fallbacks the policy excludes (for display only). */
  onRejectedFallback?: (provider: AiProvider, reasons: string[]) => void;
}

export class AllProvidersFailedError extends Error {
  constructor(
    public readonly attempts: Array<{
      provider: AiProvider;
      error: string;
    }>,
  ) {
    super(
      `All ${attempts.length} AI providers failed: ${attempts.map((a) => `${a.provider}=${a.error}`).join(", ")}`,
    );
    this.name = "AllProvidersFailedError";
  }
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`provider timeout after ${ms}ms`)),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export async function aiCompleteWithFailover(
  request: AiCompletionRequest,
  options: FailoverOptions = {},
): Promise<AiCompletionResponse> {
  const { fallbackProviders = [], timeoutMs, onAttempt } = options;

  const policy = request.policy ?? operatorPolicySnapshot();
  const configured = getAvailableProviders();

  // The first attempt is exactly the one aiComplete would have chosen —
  // including the policy check. Throws if nothing is permitted.
  const primarySelection = selectProvider({
    policy,
    configured,
    operatorDefault: getDefaultProvider(),
    requested: request.provider ?? null,
    containsPersonalData: request.containsPersonalData,
  });
  const primary = primarySelection.provider;

  // Fallbacks must pass the same check. `selectProvider` with `requested`
  // either returns exactly this provider or throws — the throw is turned
  // into a discard here.
  const permittedFallbacks: AiProvider[] = [];
  for (const candidate of fallbackProviders) {
    if (candidate === primary) continue;
    if (!configured.includes(candidate)) continue;
    try {
      selectProvider({
        policy: { ...policy, allowUserProviderChoice: true },
        configured,
        requested: candidate,
        containsPersonalData: request.containsPersonalData,
      });
      permittedFallbacks.push(candidate);
    } catch (err) {
      options.onRejectedFallback?.(
        candidate,
        err instanceof AiPolicyViolationError ? [err.message] : [String(err)],
      );
    }
  }

  const order: AiProvider[] = [primary, ...permittedFallbacks];
  const attempts: Array<{ provider: AiProvider; error: string }> = [];

  // [OP-065] `order[i]` was `AiProvider | undefined` and was used as a key
  // into `PROVIDER_FNS` as well as written into every `attempts` entry.
  // `entries()` hands out rank and provider together and knows no
  // `undefined` — the access disappears instead of being guarded.
  for (const [i, provider] of order.entries()) {
    const fn = PROVIDER_FNS[provider];
    if (!fn) {
      attempts.push({ provider, error: "unknown_provider" });
      continue;
    }
    const start = Date.now();
    try {
      const reqWithProvider = { ...request, provider };
      const result = timeoutMs
        ? await withTimeout(fn(reqWithProvider), timeoutMs)
        : await fn(reqWithProvider);
      await onAttempt?.({
        provider,
        attempt: i + 1,
        success: true,
        elapsedMs: Date.now() - start,
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      attempts.push({ provider, error: msg });
      await onAttempt?.({
        provider,
        attempt: i + 1,
        success: false,
        error: msg,
        elapsedMs: Date.now() - start,
      });
      // Continue to the next provider in the fallback chain.
    }
  }

  throw new AllProvidersFailedError(attempts);
}
