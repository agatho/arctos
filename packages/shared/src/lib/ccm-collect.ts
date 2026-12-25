// [OP-483] Collection of one continuous-control-monitoring connector.
//
// Until now a CCM connector could be created through the API, and the
// dashboard (OP-472) summarised its evidence — but nothing ever ran a
// connector, so no evidence could exist. This is the collector the worker
// cron (apps/worker/src/crons/ccm-collector.ts) and
// POST /api/v1/ics/ccm/connectors/:id/run share.
//
// One connector type: an HTTPS endpoint that answers JSON. The request goes
// through `safeFetch` (private, loopback and link-local targets are refused
// on every hop); the credential, if any, is sent in one header. Each rule
// reads one value from the answer by a dot path and compares it; the
// evidence records the values read and each rule's outcome — never the
// whole answer, which may carry data nobody asked to keep in an immutable
// log.
//
// Result: every rule passes → "pass"; none → "fail"; some → "degraded"; no
// usable answer (refused, timeout, non-2xx, not JSON) → "error". The score
// is the share of passed rules in percent.

import type { CcmRuleOperator } from "../schemas/ics-advanced";
import { safeFetch, SsrfBlockedError } from "./url-safety-server";

const TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 2_000_000;

interface CcmRule {
  field: string;
  operator: CcmRuleOperator;
  expectedValue: unknown;
}

interface CcmRuleResult {
  field: string;
  operator: CcmRuleOperator;
  expectedValue: unknown;
  actualValue: unknown;
  passed: boolean;
  reason: string | null;
}

/**
 * [OP-486] Why a collection gave no usable answer. `detail` stays the
 * English record kept on the evidence; the interface words the code.
 */
type CcmErrorCode =
  | "blocked"
  | "no_answer"
  | "http_status"
  | "too_large"
  | "not_json"
  | "misconfigured";

export interface CcmCollectOutcome {
  evaluationResult: "pass" | "fail" | "degraded" | "error";
  score: number | null;
  httpStatus: number | null;
  responseTimeMs: number;
  rules: CcmRuleResult[];
  detail: string;
  /** Set when `evaluationResult` is "error", otherwise null. */
  errorCode: CcmErrorCode | null;
}

/**
 * The value at a dot path ("data.items.0.state"). `length` on an array or
 * a string is its length, so "findings.length" counts entries.
 */
export function readJsonPath(data: unknown, path: string): unknown {
  let current: unknown = data;
  for (const key of path.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (
      key === "length" &&
      (Array.isArray(current) || typeof current === "string")
    ) {
      current = current.length;
      continue;
    }
    if (Array.isArray(current)) {
      const index = Number(key);
      current = Number.isInteger(index) ? current[index] : undefined;
      continue;
    }
    if (typeof current !== "object") return undefined;
    current = Object.prototype.hasOwnProperty.call(current, key)
      ? (current as Record<string, unknown>)[key]
      : undefined;
  }
  return current;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  return null;
}

/** Scalars compare by value; "true" equals true, "3" equals 3. */
function sameValue(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  const a = asNumber(actual);
  const e = asNumber(expected);
  if (a !== null && e !== null && typeof actual !== "boolean") return a === e;
  if (typeof actual === "boolean" || typeof expected === "boolean") {
    return String(actual) === String(expected);
  }
  if (typeof actual === "object" || typeof expected === "object") {
    return JSON.stringify(actual) === JSON.stringify(expected);
  }
  return String(actual) === String(expected);
}

function includesValue(actual: unknown, expected: unknown): boolean | null {
  if (Array.isArray(actual)) return actual.some((v) => sameValue(v, expected));
  if (typeof actual === "string") return actual.includes(String(expected));
  return null;
}

export function evaluateCcmRule(data: unknown, rule: CcmRule): CcmRuleResult {
  const actual = readJsonPath(data, rule.field);
  const base = {
    field: rule.field,
    operator: rule.operator,
    expectedValue: rule.expectedValue,
    actualValue: actual === undefined ? null : actual,
  };
  if (actual === undefined) {
    return { ...base, passed: false, reason: "field not found" };
  }
  switch (rule.operator) {
    case "gte":
    case "lte": {
      const a = asNumber(actual);
      const e = asNumber(rule.expectedValue);
      if (a === null || e === null) {
        return { ...base, passed: false, reason: "not a number" };
      }
      return {
        ...base,
        passed: rule.operator === "gte" ? a >= e : a <= e,
        reason: null,
      };
    }
    case "eq":
      return {
        ...base,
        passed: sameValue(actual, rule.expectedValue),
        reason: null,
      };
    case "ne":
      return {
        ...base,
        passed: !sameValue(actual, rule.expectedValue),
        reason: null,
      };
    case "contains":
    case "not_contains": {
      const found = includesValue(actual, rule.expectedValue);
      if (found === null) {
        return { ...base, passed: false, reason: "neither a list nor a text" };
      }
      return {
        ...base,
        passed: rule.operator === "contains" ? found : !found,
        reason: null,
      };
    }
  }
}

/** Evaluate every rule against an answer already read. */
export function evaluateCcmRules(
  data: unknown,
  rules: CcmRule[],
): Pick<CcmCollectOutcome, "evaluationResult" | "score" | "rules" | "detail"> {
  const results = rules.map((r) => evaluateCcmRule(data, r));
  const passed = results.filter((r) => r.passed).length;
  const score = results.length
    ? Math.round((passed / results.length) * 100)
    : 0;
  const evaluationResult =
    passed === results.length ? "pass" : passed === 0 ? "fail" : "degraded";
  const failed = results.filter((r) => !r.passed);
  return {
    evaluationResult,
    score,
    rules: results,
    detail:
      failed.length === 0
        ? `${results.length} of ${results.length} rules passed`
        : `${passed} of ${results.length} rules passed; failed: ${failed
            .map(
              (f) =>
                `${f.field} ${f.operator} ${JSON.stringify(f.expectedValue)} (actual ${JSON.stringify(f.actualValue)}${f.reason ? `, ${f.reason}` : ""})`,
            )
            .join("; ")}`.slice(0, 2000),
  };
}

async function readCapped(res: Response): Promise<string | null> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

export function ccmErrorOutcome(
  errorCode: CcmErrorCode,
  detail: string,
  httpStatus: number | null,
  responseTimeMs: number,
): CcmCollectOutcome {
  return {
    evaluationResult: "error",
    score: null,
    httpStatus,
    responseTimeMs,
    rules: [],
    detail,
    errorCode,
  };
}

/**
 * Run one connector: request the endpoint, evaluate the rules. Never
 * throws for a failed collection — an unreachable or refused target is an
 * "error" result, which is what the dashboard must show.
 */
export async function collectCcmConnector(
  connector: {
    config: { url: string; authHeaderName?: string };
    credential: string | null;
    rules: CcmRule[];
  },
  fetchImpl: typeof safeFetch = safeFetch,
): Promise<CcmCollectOutcome> {
  const started = Date.now();
  const headers: Record<string, string> = { accept: "application/json" };
  if (connector.credential) {
    headers[connector.config.authHeaderName || "Authorization"] =
      connector.credential;
  }
  let res: Response;
  try {
    res = await fetchImpl(connector.config.url, {
      method: "GET",
      headers,
      timeoutMs: TIMEOUT_MS,
      // A credential must not follow a redirect to another host.
      maxRedirects: connector.credential ? 0 : 3,
      requireHttps: true,
      purpose: "continuous control monitoring",
    });
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      return ccmErrorOutcome(
        "blocked",
        err.message,
        null,
        Date.now() - started,
      );
    }
    return ccmErrorOutcome(
      "no_answer",
      `no answer: ${err instanceof Error ? err.message : "request failed"}`,
      null,
      Date.now() - started,
    );
  }
  const text = await readCapped(res);
  const responseTimeMs = Date.now() - started;
  if (res.status < 200 || res.status >= 300) {
    return ccmErrorOutcome(
      "http_status",
      `status ${res.status}`,
      res.status,
      responseTimeMs,
    );
  }
  if (text === null) {
    return ccmErrorOutcome(
      "too_large",
      `answer larger than ${MAX_BODY_BYTES} bytes`,
      res.status,
      responseTimeMs,
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return ccmErrorOutcome(
      "not_json",
      "answer is not JSON",
      res.status,
      responseTimeMs,
    );
  }
  return {
    ...evaluateCcmRules(data, connector.rules),
    httpStatus: res.status,
    responseTimeMs,
    errorCode: null,
  };
}
