// [OP-426] Executor of continuous-audit rules of type "api_check".
//
// One request through safeFetch (private, loopback and link-local targets
// are refused before a connection is made, on every redirect hop). The
// answer is compared with the rule's condition; every deviation becomes one
// line of a single exception, so one run records at most one exception.
// An endpoint that does not answer is an exception too: that is what the
// rule watches for. A definition that is invalid, or a target the SSRF
// guard refuses, is a configuration error and is thrown, so the runner
// records an error result instead of a pass.

import { validateApiCheckRule } from "../continuous-audit-builtins";
import { safeFetch, SsrfBlockedError } from "./url-safety-server";

const TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 1_000_000;

interface ApiCheckOutcome {
  violations: string[];
  httpStatus: number | null;
  responseTimeMs: number;
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_BODY_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const buf = new Uint8Array(Math.min(total, MAX_BODY_BYTES));
  let off = 0;
  for (const c of chunks) {
    const part = c.subarray(0, buf.length - off);
    buf.set(part, off);
    off += part.byteLength;
    if (off >= buf.length) break;
  }
  return new TextDecoder().decode(buf);
}

export async function runApiCheck(
  dataSource: Record<string, unknown>,
  condition: Record<string, unknown>,
  fetchImpl: typeof safeFetch = safeFetch,
): Promise<ApiCheckOutcome> {
  const invalid = validateApiCheckRule(dataSource, condition);
  if (invalid) throw new Error(invalid);
  const url = dataSource.url as string;
  const method = (dataSource.method as string | undefined) ?? "GET";
  const expected = condition.expected_status as number[] | undefined;
  const maxMs = condition.max_response_ms as number | undefined;
  const contains = condition.body_contains as string | undefined;

  const started = Date.now();
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method,
      timeoutMs: TIMEOUT_MS,
      requireHttps: true,
      purpose: "continuous audit API checks",
    });
  } catch (err) {
    if (err instanceof SsrfBlockedError) throw err;
    return {
      violations: [
        `no answer: ${err instanceof Error ? err.message : "request failed"}`,
      ],
      httpStatus: null,
      responseTimeMs: Date.now() - started,
    };
  }
  const body = contains !== undefined ? await readCapped(res) : "";
  if (contains === undefined) await res.body?.cancel().catch(() => undefined);
  const responseTimeMs = Date.now() - started;

  const violations: string[] = [];
  const statusOk = expected
    ? expected.includes(res.status)
    : res.status >= 200 && res.status < 300;
  if (!statusOk) {
    violations.push(
      `status ${res.status}, expected ${expected ? expected.join(" or ") : "2xx"}`,
    );
  }
  if (maxMs !== undefined && responseTimeMs > maxMs) {
    violations.push(`answered in ${responseTimeMs} ms, limit ${maxMs} ms`);
  }
  if (contains !== undefined && !body.includes(contains)) {
    violations.push(`body does not contain "${contains}"`);
  }
  return { violations, httpStatus: res.status, responseTimeMs };
}
