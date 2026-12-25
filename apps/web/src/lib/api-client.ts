// api-client.ts — the browser's one read path to its own API.
//
// [ARCTOS-FULL-2026-08-31 · OP-050]
//
// The trigger is not the number 200 but what happens after it. Measured in
// the existing code, three patterns stood side by side, and all three turn an
// error into an empty list:
//
//   (1) `const json = await res.json(); setRows(json.data ?? [])`
//       — no status check. A 422 problem+json has no `data`, so
//         `?? []` yields the empty list, and the page shows its
//         empty state ("No entries found") over a tenant whose data
//         the API hands out without complaint when asked.
//   (2) `if (res.ok) { … }` without `else` — the same outcome, just slower
//         to read.
//   (3) `catch { setRows([]) }` — the error is caught and translated into
//         exactly what it does not mean.
//
// In this product the empty state is the most dangerous form of error: an
// incomplete list looks wrong, an empty list looks like a statement.
// "There are no applicable SoA entries" is an ISO 27001 statement. A broken
// request must not make it.
//
// Hence: a helper that (a) only asks with an allowed page size, (b) throws on
// every non-2xx instead of returning `undefined`, and (c) never silently
// truncates when paging. Whoever uses it can no longer build the defect; the
// guard in `src/__tests__/lib/client-pagination-contract.test.ts` catches
// whoever does not use it.

import { MAX_PAGE_SIZE } from "@/lib/pagination-contract";

/**
 * An API response that was not a 2xx. Carries the status and — where the
 * route speaks RFC 7807 — `title`/`detail`/`errors`, so that a page can tell
 * the user more than "Error".
 */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly url: string;
  readonly detail?: string;
  readonly fieldErrors?: Array<{ path: string; message: string }>;
  /**
   * [OP-497] Stable codes of the problem (see lib/api-errors.ts), which
   * `useApiErrorMessage()` translates; absent on non-ARCTOS responses.
   */
  readonly code?: string;
  readonly detailCode?: string;
  readonly detailParams?: Record<string, string | number>;

  constructor(
    url: string,
    status: number,
    detail?: string,
    fieldErrors?: Array<{ path: string; message: string }>,
    codes?: ProblemCodes,
  ) {
    super(`${status} for ${url}${detail ? ` — ${detail}` : ""}`.slice(0, 500));
    this.name = "ApiRequestError";
    this.url = url;
    this.status = status;
    this.detail = detail;
    this.fieldErrors = fieldErrors;
    this.code = codes?.code;
    this.detailCode = codes?.detailCode;
    this.detailParams = codes?.detailParams;
  }
}

/** [OP-497] The machine codes a problem body carries. */
interface ProblemCodes {
  code?: string;
  detailCode?: string;
  detailParams?: Record<string, string | number>;
}

function stringOrUndefined(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

function paramsOf(v: unknown): Record<string, string | number> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string | number> = {};
  for (const [k, value] of Object.entries(v as Record<string, unknown>)) {
    if (typeof value === "string" || typeof value === "number") out[k] = value;
  }
  return out;
}

/**
 * The paging budget of `fetchAllPages` is exhausted.
 *
 * A type of its own, because this is something other than a server error:
 * the response was fine every time, there are just more rows than this call
 * site wanted to collect. Thrown rather than truncated, because a truncated
 * list that looks like a complete one is the same defect OP-050 describes —
 * only with a different cause.
 */
export class PageBudgetExceededError extends Error {
  readonly url: string;
  readonly budget: number;
  constructor(url: string, budget: number) {
    super(
      `${url}: more than ${budget} pages of ${MAX_PAGE_SIZE} rows. ` +
        `This call site needs server-side filtering or a deliberately ` +
        `higher maxPages value — it must not show a truncated list.`,
    );
    this.name = "PageBudgetExceededError";
    this.url = url;
    this.budget = budget;
  }
}

async function readProblem(res: Response): Promise<{
  detail?: string;
  errors?: Array<{ path: string; message: string }>;
  codes?: ProblemCodes;
}> {
  try {
    const body = (await res.json()) as {
      detail?: string;
      title?: string;
      error?: string;
      errors?: Array<{ path: string; message: string }>;
      code?: unknown;
      detailCode?: unknown;
      detailParams?: unknown;
    };
    return {
      detail: body.detail ?? body.title ?? body.error,
      errors: Array.isArray(body.errors) ? body.errors : undefined,
      codes: {
        code: stringOrUndefined(body.code),
        detailCode: stringOrUndefined(body.detailCode),
        detailParams: paramsOf(body.detailParams),
      },
    };
  } catch {
    // No JSON (HTML error page, empty body). The status alone has to be
    // enough — it is still more than the empty list from before.
    return {};
  }
}

/**
 * `fetch` + JSON that throws on a non-2xx.
 *
 * Deliberately no `ok` flag in the return value: a flag can be ignored, an
 * exception cannot. The ignoring is exactly the finding of OP-050.
 */
export async function fetchJson<T>(
  input: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(input, init);
  if (!res.ok) {
    const { detail, errors, codes } = await readProblem(res);
    throw new ApiRequestError(input, res.status, detail, errors, codes);
  }
  return (await res.json()) as T;
}

/** Response shape of `paginatedResponse()` in `lib/api.ts`. */
interface PaginatedBody<T> {
  data?: T[];
  pagination?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
}

export interface FetchAllPagesOptions {
  /** Additional query parameters. `limit`/`page` are set here. */
  params?: URLSearchParams | Record<string, string>;
  /**
   * Maximum number of pages. 50 × 100 = 5,000 rows — none of today's call
   * sites wants to show more than that in a selection list. When the budget
   * is reached, the helper throws (see `PageBudgetExceededError`).
   */
  maxPages?: number;
  signal?: AbortSignal;
}

/**
 * Reads a list route completely, in pages of the allowed size.
 *
 * Why page instead of `limit=100` and done: `limit=100` against a tenant with
 * 140 users is the same defect on a small scale — the selection list shows
 * 100 names and thereby claims there are no more. The server allows exactly
 * 100 per request (`MAX_PAGE_SIZE`), so paging is the only honest way to
 * say "all".
 */
export async function fetchAllPages<T>(
  baseUrl: string,
  opts: FetchAllPagesOptions = {},
): Promise<T[]> {
  const maxPages = opts.maxPages ?? 50;
  const base = new URLSearchParams(opts.params ?? {});
  const collected: T[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams(base);
    params.set("limit", String(MAX_PAGE_SIZE));
    params.set("page", String(page));
    const url = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${params}`;

    const body = await fetchJson<PaginatedBody<T>>(url, {
      signal: opts.signal,
    });
    const rows = body.data ?? [];
    collected.push(...rows);

    const totalPages = body.pagination?.totalPages;
    if (typeof totalPages === "number" && page >= totalPages) return collected;
    // Routes without a `pagination` block (they exist): a short page is the
    // end. A full page without `totalPages` means keep paging.
    if (rows.length < MAX_PAGE_SIZE) return collected;
  }

  throw new PageBudgetExceededError(baseUrl, maxPages);
}

/**
 * [OP-472] A write (POST/PUT/PATCH/DELETE) with a JSON body that throws
 * `ApiRequestError` on any non-2xx, like `fetchJson`.
 */
export function sendJson<T = unknown>(
  url: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<T> {
  return fetchJson<T>(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// [OP-497] `apiErrorMessage` moved to lib/api-error-message.ts as the
// `useApiErrorMessage()` hook, which translates the problem codes.

/**
 * [OP-506] The `ApiRequestError` of a non-2xx response a page fetched
 * itself. Reads (and consumes) the body for the problem codes, so the page
 * can show `useApiErrorMessage()(err, fallback)` instead of the server's
 * English or German `error` text.
 */
export async function apiErrorFromResponse(
  res: Response,
  url: string = res.url,
): Promise<ApiRequestError> {
  const { detail, errors, codes } = await readProblem(res);
  return new ApiRequestError(url, res.status, detail, errors, codes);
}

/**
 * [OP-506] The same for a body the page has already parsed (`await
 * res.json()` before checking `res.ok`).
 */
export function apiErrorFromBody(
  status: number,
  body: unknown,
  url: string = "",
): ApiRequestError {
  const b = (body && typeof body === "object" ? body : {}) as Record<
    string,
    unknown
  >;
  return new ApiRequestError(
    url,
    status,
    stringOrUndefined(b.detail) ??
      stringOrUndefined(b.title) ??
      stringOrUndefined(b.error),
    Array.isArray(b.errors)
      ? (b.errors as Array<{ path: string; message: string }>)
      : undefined,
    {
      code: stringOrUndefined(b.code),
      detailCode: stringOrUndefined(b.detailCode),
      detailParams: paramsOf(b.detailParams),
    },
  );
}
