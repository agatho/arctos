// Server-only companion to `url-safety.ts`. Pulls Node's `dns/promises`
// directly — this file MUST NOT be imported from any code path that
// could be bundled for the browser. Next.js's webpack rejects the
// `node:` scheme during client-bundling and the whole build fails.
//
// Subpath export: `@grc/shared/lib/url-safety-server`. Use from server
// code only (worker, Next.js Route Handlers, API endpoints).

import { lookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { Agent } from "undici";
import {
  __privateIpHelpers,
  checkOutboundUrl,
  type OutboundUrlCheckOptions,
  type WebhookUrlCheckResult,
} from "../url-safety";

const { isPrivateIPv4, isPrivateIPv6Literal } = __privateIpHelpers;

/** Wrap a bare IPv6 literal in brackets so `new URL()` accepts it. */
function hostForUrl(hostname: string): string {
  return hostname.includes(":") && !hostname.startsWith("[")
    ? `[${hostname}]`
    : hostname;
}

/** A resolved address, as `dns.lookup(..., { all: true })` returns it. */
export interface ResolvedAddress {
  address: string;
  family: number;
}

/**
 * Result of `checkResolvedHostIsPublic`. The `ok` branch additionally carries
 * the addresses that were checked — exactly these must be pinned to the
 * subsequent `fetch`, otherwise the rebinding window between check and
 * connection stays open. `WebhookUrlCheckResult` stays assignable so that
 * existing callers compile unchanged.
 */
export type ResolvedHostCheckResult =
  | (Extract<WebhookUrlCheckResult, { ok: true }> & {
      addresses: readonly ResolvedAddress[];
    })
  | Extract<WebhookUrlCheckResult, { ok: false }>;

// ─────────────────────────────────────────────────────────────────────
// [OP-112 · Wave 6a] The dispatcher that closes the TOCTOU window.
//
// `checkResolvedHostIsPublic` resolves and checks. Afterwards `fetch`
// resolves AGAIN — and an attacker resolver that returns a different address
// the second time bypasses the whole check. This is not a theoretical
// residual risk; it was measured in this environment on 2026-09-07 (two
// HTTP servers on 127.0.0.1 and 127.0.0.2 on the same port, a resolver that
// switches over on the second call):
//
//   pre-check resolves to: [{"address":"127.0.0.1","family":4}]
//   UNPINNED    -> server=B-rebind-target          ← check bypassed
//   PINNED      -> server=A-public-validated       ← check holds
//   lookup calls of the agent:
//     [{"hostname":"rebind.invalid","opts":{"hints":32,"all":true}}]
//
// Two properties of the approach that make it usable in the first place:
//
//   * The `Host` header and TLS SNI remain the HOSTNAME. The pin only acts
//     on the transport address; the certificate is still checked against
//     the name. A `fetch` to the IP address would have destroyed both.
//   * undici calls `lookup` with `{ all: true }`. The return value MUST then
//     be an array — the single-address form ends in "Invalid IP address:
//     undefined". Both forms are served here.
//
// Since this wave `undici` is a real `dependency` of `@grc/shared`
// (previously it was only in the tree as a devDependency of `jsdom`, which is
// why Wave 5c measured the dispatcher but did not deploy it):
//
//   $ npm ls undici --all --omit=dev
//   `-- @grc/shared@0.1.0 -> ./packages/shared
//     `-- undici@7.29.0 overridden
// ─────────────────────────────────────────────────────────────────────

/**
 * `RequestInit` without the dispatcher field.
 *
 * This file is compiled under TWO different `lib` settings: in `apps/web`
 * the DOM declaration of `RequestInit` applies (it does not know
 * `dispatcher`; `Pick<RequestInit, "dispatcher">` is a compile error there),
 * in the worker and in `packages/*` the one from `@types/node` (it does know
 * it). `Omit` is valid in both cases — which is why this says `Omit` and not
 * `Pick`.
 */
type PinnableInit = Omit<RequestInit, "dispatcher">;

/**
 * Builds an undici `Agent` that NO longer resolves when connecting, but uses
 * exactly the addresses passed in.
 *
 * The agent serves exactly one request and should be closed afterwards —
 * `withPinnedDispatcher` takes care of that for you. Callers that drive their
 * own `fetch` loop (webhook delivery, interface health check) use this
 * function directly.
 */
export function createPinnedDispatcher(
  addresses: readonly ResolvedAddress[],
): Agent {
  const [first, ...rest] = addresses;
  if (first === undefined) {
    throw new Error("createPinnedDispatcher: no address to pin.");
  }
  // undici passes the array to Node unchanged; Node expects a writable
  // `LookupAddress[]`. So a separate copy per call, instead of exposing the
  // caller's input.
  const pinned: readonly ResolvedAddress[] = [first, ...rest];
  const lookupPinned: LookupFunction = (_hostname, options, callback) => {
    if (options.all === true) {
      callback(
        null,
        pinned.map(({ address, family }) => ({ address, family })),
      );
      return;
    }
    callback(null, first.address, first.family);
  };

  return new Agent({
    // One request per agent; short keep-alive time, so that an unread
    // response body does not hold a connection for minutes.
    connections: 1,
    keepAliveTimeout: 1_000,
    keepAliveMaxTimeout: 1_000,
    connect: { lookup: lookupPinned },
  });
}

/**
 * `fetch`, but pinned to exactly the addresses passed in: between the check
 * that produced these addresses and the connection being established, no
 * second name resolution takes place. The `Host` header and TLS SNI remain
 * the hostname from `url`.
 *
 * This is the path for every caller that calls `checkResolvedHostIsPublic`
 * itself and then fetches itself (webhook delivery, interface health check,
 * automation webhooks). `safeFetch` uses it internally.
 *
 * The dispatcher is closed after the call. `close()` waits for the running
 * request — and therefore also for the response body — and is thus
 * deliberately not awaited; the caller gets the response immediately.
 *
 * ── The one type special case in this file, and it is NOT a runtime problem ──
 *
 * `@types/node` describes `RequestInit.dispatcher` via its bundled
 * `undici-types@6.21.0`; our `Agent` comes from `undici@7.29.0`. The two
 * declarations are structurally incompatible (differing `FormData` and
 * iterator signatures), although Node's global `fetch` accepts the foreign
 * dispatcher at runtime — measured on 2026-09-07, Node 22.22.2. The narrowing
 * therefore sits at this ONE place and only on the `dispatcher` field;
 * method, headers, `redirect` and `signal` stay fully type-checked
 * everywhere.
 */
export async function fetchPinned(
  url: string,
  addresses: readonly ResolvedAddress[],
  init: PinnableInit = {},
): Promise<Response> {
  const dispatcher = createPinnedDispatcher(addresses);
  const withDispatcher: PinnableInit & { dispatcher: unknown } = {
    ...init,
    dispatcher,
  };
  try {
    return await fetch(url, withDispatcher as RequestInit);
  } finally {
    void dispatcher.close().catch(() => {
      /* Cleanup must not bring down the caller. */
    });
  }
}

/**
 * The path for callers that call `checkResolvedHostIsPublic` themselves and
 * then fetch themselves: they pass the check result through, and this
 * function pins the connection to the checked addresses.
 *
 * An EMPTY address list is not an edge case but exactly ONE state, and it
 * arises at only one place in this file: `WEBHOOK_ALLOW_PRIVATE_HOSTS=1` has
 * switched the check off and therefore did not resolve at all. Then there is
 * nothing to pin — and nothing to protect either. A pin to an empty list
 * would be an error and is rejected loudly accordingly by
 * `createPinnedDispatcher`.
 */
export async function fetchResolvedHost(
  url: string,
  check: { readonly addresses: readonly ResolvedAddress[] },
  init: PinnableInit = {},
): Promise<Response> {
  if (check.addresses.length === 0) return fetch(url, init);
  return fetchPinned(url, check.addresses, init);
}

/**
 * Async DNS check that closes the DNS-rebinding hole left open by the
 * sync `checkWebhookUrl`. Call this right before issuing an outbound
 * `fetch` on a webhook URL — resolves the hostname via the system
 * resolver (so `/etc/hosts`, split-horizon DNS, and CNAME chains that
 * land on a private IP all get caught) and verifies the resolved IP is
 * not in a private/reserved range.
 *
 * [OP-112 · Wave 6a] The TOCTOU window between this lookup and the
 * resolution by `fetch` is NO longer a residual risk: the `ok` branch returns
 * the checked addresses, and whoever fetches afterwards pins them via
 * `createPinnedDispatcher`/`withPinnedDispatcher`. `safeFetch` does that by
 * itself. A caller that ignores `addresses` still has the window open —
 * which is why the field is in the result and not in a footnote.
 *
 * Caveats:
 * - Skips when WEBHOOK_ALLOW_PRIVATE_HOSTS=1, matching the sync check's
 *   escape hatch. In that case `addresses` is empty: there are no checked
 *   addresses, so nothing is pinned either.
 */
export async function checkResolvedHostIsPublic(
  hostname: string,
): Promise<ResolvedHostCheckResult> {
  if (process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS === "1") {
    return {
      ok: true,
      url: new URL(`https://${hostForUrl(hostname)}`),
      addresses: [],
    };
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await lookup(hostname, { all: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: `DNS lookup failed for '${hostname}': ${message}`,
    };
  }

  if (resolved.length === 0) {
    return {
      ok: false,
      reason: `DNS lookup returned no addresses for '${hostname}'.`,
    };
  }

  for (const { address, family } of resolved) {
    if (family === 4 && isPrivateIPv4(address)) {
      return {
        ok: false,
        reason: `'${hostname}' resolves to private IPv4 ${address}; refusing.`,
      };
    }
    if (family === 6 && isPrivateIPv6Literal(address)) {
      return {
        ok: false,
        reason: `'${hostname}' resolves to private IPv6 ${address}; refusing.`,
      };
    }
  }

  return {
    ok: true,
    url: new URL(`https://${hostForUrl(hostname)}`),
    addresses: resolved.map(({ address, family }) => ({ address, family })),
  };
}

// ─────────────────────────────────────────────────────────────────────
// #S04-02 / S04-03 — SSRF-safe outbound fetch
//
// The audit found two paths (SAML metadata / OIDC discovery, and the ISMS
// threat feed in the worker) that called bare `fetch()` on a user-supplied
// URL. It also flagged that the existing guard, even where it *was* used,
// left one hole open that a pre-flight check can never close on its own:
//
//   REDIRECTS. `fetch()` follows up to 20 redirects by default and only
//   the FIRST URL was ever validated. `https://attacker.test/x` →
//   302 → `http://169.254.169.254/latest/meta-data/` reached the metadata
//   service with a fully "validated" starting URL.
//
// `safeFetch` closes that by driving the redirect chain itself with
// `redirect: "manual"` and re-running the full guard (literal check +
// DNS resolution) on EVERY hop, including the first.
//
// [OP-112 · Wave 6a] The third hole — DNS REBINDING — is closed as of this
// wave too: every hop goes through an `Agent` whose `connect.lookup` returns
// exactly the addresses that `checkResolvedHostIsPublic` checked one line
// earlier. No second name resolution takes place any more between check and
// connection. Measurement and rationale are at the head of
// `createPinnedDispatcher`.
//
// Wave 5c had measured the approach and deliberately NOT deployed it, because
// `undici` was then only in the tree as a devDependency of `jsdom`, and an
// import in production (`npm ci --omit=dev`) would have broken every outbound
// call with ERR_MODULE_NOT_FOUND. That is fixed: `undici` is in the
// `dependencies` of `packages/shared/package.json`.

export interface SafeFetchOptions extends OutboundUrlCheckOptions {
  /** Maximum redirect hops to follow. 0 disables redirect following. */
  maxRedirects?: number;
  /** Per-request timeout in ms (applies to each hop). Default 10 000. */
  timeoutMs?: number;
  /** Headers sent with the request. */
  headers?: Record<string, string>;
  /** HTTP method. Default GET. */
  method?: string;
  /**
   * [OP-470] Request body (messaging webhooks post JSON). Sent on every hop
   * unchanged, so callers that post should pass `maxRedirects: 0`.
   */
  body?: string;
}

export class SsrfBlockedError extends Error {
  constructor(reason: string) {
    super(`Blocked by SSRF guard: ${reason}`);
    this.name = "SsrfBlockedError";
  }
}

/**
 * Validate one URL completely: scheme/host literal check plus DNS
 * resolution of the hostname. Exported so callers that must fetch through
 * another client can still reuse the exact same decision.
 */
export async function assertUrlIsSafe(
  rawUrl: string,
  options: OutboundUrlCheckOptions = {},
): Promise<ResolvedHostCheckResult> {
  const literal = checkOutboundUrl(rawUrl, options);
  if (!literal.ok) return literal;
  const resolved = await checkResolvedHostIsPublic(literal.url.hostname);
  if (!resolved.ok) return resolved;
  // The URL comes from the literal check (path, port, scheme are preserved),
  // the addresses from the name resolution.
  return { ok: true, url: literal.url, addresses: resolved.addresses };
}

/**
 * Drop-in replacement for `fetch()` on any URL that is influenced by user
 * input. Throws `SsrfBlockedError` when the target — or any redirect hop —
 * is not a public host.
 */
export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 3;
  const timeoutMs = options.timeoutMs ?? 10_000;

  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await assertUrlIsSafe(current, {
      requireHttps: options.requireHttps,
      purpose: options.purpose,
    });
    if (!check.ok) throw new SsrfBlockedError(check.reason);

    // [OP-112] The hop goes through exactly the addresses that `check`
    // checked one line earlier. Without addresses (escape hatch
    // WEBHOOK_ALLOW_PRIVATE_HOSTS=1) there is nothing to pin — the check is
    // switched off in that case anyway.
    const target = check.url.toString();
    const init: PinnableInit = {
      method: options.method ?? "GET",
      headers: options.headers,
      body: options.body,
      // We follow redirects ourselves so every hop is validated.
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    };
    const response = await fetchResolvedHost(target, check, init);

    const isRedirect =
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.has("location");
    if (!isRedirect) return response;

    if (hop === maxRedirects) {
      throw new SsrfBlockedError(
        `too many redirects (limit ${maxRedirects}) starting at ${rawUrl}`,
      );
    }

    const location = response.headers.get("location") as string;
    // Resolve relative Locations against the hop we just fetched.
    current = new URL(location, check.url).toString();
  }

  // Unreachable — the loop either returns or throws.
  throw new SsrfBlockedError("redirect loop exhausted");
}
