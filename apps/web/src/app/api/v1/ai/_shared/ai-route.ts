// [ARCTOS-FULL-2026-08-31 / WP6 · S05-09, S05-10, S05-12, S05-14]
//
// Shared route layer for all 23 AI endpoints.
//
// The audit collected the control coverage mechanically
// (`evidence/S05_ai_route_controls.csv`): rate limit on 5 of 23,
// output validation on 3 of 23, logging on 7 of 23 — and each of the
// five rate-limit implementations was a different one (two separate
// `Map`s, a time-window list, a DB query on `created_at`, and once
// `@/lib/rate-limit`). This file is the one place where an AI route
// gets its cross-cutting controls.
//
// The rate limit explicitly uses `@/lib/rate-limit` (owned by WP9) via
// its existing API — nothing in the library is changed here. Known
// limits, reported to WP9: fail-open without Redis and an in-memory
// bucket per container.
//
// Directory name with an underscore: Next.js treats `_shared` as a
// private folder and does not generate a route from it.

import { NextResponse } from "next/server";
import { log } from "@/lib/logger";
import { rateLimit, LIMITS } from "@/lib/rate-limit";
import {
  AiPolicyViolationError,
  AiOutputInvalidError,
  type AiDisclosure,
} from "@grc/ai";

const PROBLEM_BASE = "https://arctos.charliehund.de/errors";

function problem(
  status: number,
  type: string,
  title: string,
  detail: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Response {
  return new Response(
    JSON.stringify({
      type: `${PROBLEM_BASE}/${type}`,
      title,
      status,
      detail,
      ...extra,
    }),
    {
      status,
      headers: {
        "Content-Type": "application/problem+json; charset=utf-8",
        ...headers,
      },
    },
  );
}

/**
 * Per-user token bucket for AI calls. Returns `null` when the call is
 * allowed, otherwise the finished 429 response.
 *
 * `bucket` allows expensive endpoints (BPMN generation, translation into
 * all target languages) to be put into their own, tighter bucket instead
 * of sharing one with the cheap ones.
 */
export async function aiRateLimit(
  userId: string,
  opts: { bucket?: string; capacity?: number; windowSeconds?: number } = {},
): Promise<Response | null> {
  const limits = {
    capacity: opts.capacity ?? LIMITS.AI_ASSIST.capacity,
    windowSeconds: opts.windowSeconds ?? LIMITS.AI_ASSIST.windowSeconds,
  };
  const limit = await rateLimit({
    key: `ai:${opts.bucket ?? "assist"}:${userId}`,
    ...limits,
  });
  if (limit.allowed) return null;
  return problem(
    429,
    "rate-limited",
    "Rate limit exceeded",
    `AI rate limit reached. Try again in ${limit.retryAfterSeconds}s.`,
    {},
    { "Retry-After": String(limit.retryAfterSeconds) },
  );
}

/**
 * Uniform error mapping for AI calls.
 *
 *   403 — the organisation's policy forbids the call. This is the
 *         visible failure S05-01 demands: it replaces the silent cloud
 *         fallback.
 *   503 — the operator has not enabled any provider at all.
 *   422 — the model returned something that does not satisfy the schema
 *         (S05-09). NOTHING is persisted.
 *   502 — the provider itself has failed.
 */
export function aiErrorResponse(
  err: unknown,
  /**
   * [OP-261] The caller's role context, when the route has it —
   * `ctx.roles` from `withAuth(...)`, as in `ai/router/health/route.ts`.
   *
   * Deliberately optional, and the default is the NARROWER answer: a call
   * site that passes nothing gets the sentence without the operator hint.
   * A forgotten parameter thus withholds something instead of blurting
   * something out — the direction in which a mistake is cheap.
   */
  opts?: { roles?: readonly string[] },
): Response {
  if (err instanceof AiPolicyViolationError) {
    const status = err.code === "no_provider_configured" ? 503 : 403;
    // [OP-261] Role check as in the neighbouring routes
    // (`ai/router/health/route.ts:61`), not reinvented.
    const isAdmin = (opts?.roles ?? []).includes("admin");
    const detail =
      isAdmin && err.operatorHint
        ? `${err.message} ${err.operatorHint}`
        : err.message;
    return problem(
      status,
      status === 503 ? "ai-not-configured" : "ai-policy-violation",
      status === 503
        ? "No AI provider configured"
        : "AI policy of the organisation",
      detail,
      {
        // [OP-532] The page shows the catalogue sentence of this code.
        detailCode:
          status === 503 ? "ai_not_configured" : "ai_policy_violation",
        code: err.code,
        egressMode: err.egressMode,
        permittedProviders: err.permittedProviders,
        requestedProvider: err.requestedProvider,
      },
    );
  }
  if (err instanceof AiOutputInvalidError) {
    return problem(
      422,
      "ai-output-invalid",
      "Unusable model response",
      "The model did not answer in the expected format. Nothing was saved.",
      { rawSample: err.rawSample, detailCode: "ai_output_invalid" },
    );
  }
  // Until now the message of the provider or of the underlying library
  // went back to the caller unchanged as `detail`. That was not a stack
  // trace and the path is authenticated — but the message carries host
  // names, ports and occasionally table and column names, and none of
  // that needs to be seen by a signed-in tenant user. The same split as in
  // `@/lib/api-wrapper.ts`: the full message including the stack goes to
  // the log for operations, a fixed message goes into the response.
  //
  // There is no `requestId` correlation key at this point:
  // `aiErrorResponse(err)` does not receive a `Request` — `getRequestId()`
  // from `@/lib/api-errors` needs one, and all 26 call sites pass only the
  // error. The `component` field narrows down the log lines.
  log.withContext({ component: "ai-route" }).error("AI provider call failed", {
    message: err instanceof Error ? err.message : String(err),
    stack:
      err instanceof Error ? err.stack?.split("\n").slice(0, 5) : undefined,
  });
  return problem(
    502,
    "ai-provider-failure",
    "AI provider unavailable",
    "The AI provider cannot be reached right now. The error has been logged. Please try again later.",
    { detailCode: "ai_provider_unavailable" },
  );
}

/**
 * Response envelope for AI results. The transparency notice (AI Act
 * Art. 50) now travels WITH the response — previously it was attached to
 * three individual React components that had it hard-coded (S05-12),
 * and it did not name the recipient of the data.
 */
export function aiJson<T extends Record<string, unknown>>(
  data: T,
  disclosure: AiDisclosure,
  init?: { status?: number },
): Response {
  return NextResponse.json(
    { data: { ...data, aiDisclosure: disclosure } },
    { status: init?.status ?? 200 },
  );
}

export { PROBLEM_BASE };
