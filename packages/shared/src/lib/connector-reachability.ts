// [OP-417] Reachability check of an evidence connector's endpoint.
//
// What it measures, and what not: one request (HEAD, then GET when HEAD is
// not allowed) to the connector's base URL through safeFetch, so private
// and link-local targets are refused before any connection is made. The
// result says whether the endpoint answers and how fast. It does not test
// the connector's credentials or run any evidence test: an answer of 401
// or 403 counts as reachable, because the endpoint is there and asks for
// authentication.

import { safeFetch, SsrfBlockedError } from "./url-safety-server";

type ReachabilityStatus = "healthy" | "degraded" | "unhealthy";

const SLOW_MS = 3000;

export function classifyReachability(
  httpStatus: number | null,
  responseTimeMs: number,
): ReachabilityStatus {
  if (httpStatus === null || httpStatus >= 500) return "unhealthy";
  const answered =
    httpStatus < 400 ||
    httpStatus === 401 ||
    httpStatus === 403 ||
    httpStatus === 405;
  if (!answered) return "degraded";
  return responseTimeMs > SLOW_MS ? "degraded" : "healthy";
}

export async function checkConnectorReachability(
  baseUrl: string,
  fetchImpl: typeof safeFetch = safeFetch,
): Promise<{
  status: ReachabilityStatus;
  responseTimeMs: number;
  httpStatus: number | null;
  error: string | null;
}> {
  const started = Date.now();
  try {
    let res = await fetchImpl(baseUrl, {
      method: "HEAD",
      timeoutMs: 10_000,
      purpose: "connector reachability checks",
    });
    if (res.status === 405 || res.status === 501) {
      res = await fetchImpl(baseUrl, {
        method: "GET",
        timeoutMs: 10_000,
        purpose: "connector reachability checks",
      });
    }
    const responseTimeMs = Date.now() - started;
    await res.body?.cancel().catch(() => undefined);
    return {
      status: classifyReachability(res.status, responseTimeMs),
      responseTimeMs,
      httpStatus: res.status,
      error: res.status >= 500 ? `HTTP ${res.status}` : null,
    };
  } catch (err) {
    return {
      status: "unhealthy",
      responseTimeMs: Date.now() - started,
      httpStatus: null,
      error:
        err instanceof SsrfBlockedError
          ? `refused: ${err.message}`
          : err instanceof Error
            ? err.message
            : "request failed",
    };
  }
}
