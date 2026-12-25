// api-errors.ts
//
// RFC 7807 problem details for API error responses (see ADR-021).
//
// Drop-in alternative to `Response.json({ error: "..." }, { status: ... })`.
// Not mandatory -- existing routes stay unchanged until they are
// migrated. New routes should use this helper.
//
// Example:
//   import { problemResponse, ErrorTypes } from "@/lib/api-errors";
//   return problemResponse({
//     type: ErrorTypes.VALIDATION,
//     title: "Validation failed",
//     status: 422,
//     instance: req.url,
//     requestId: req.headers.get("x-request-id") ?? "",
//     errors: parsed.error.issues.map((i) => ({
//       path: i.path.join("."), message: i.message,
//     })),
//   });
//
// Content-Type is application/problem+json (RFC 7807) -- clients should
// handle it explicitly, not as generic application/json.

// [OP-497] LOCALISATION. Problem titles and details are English protocol
// text; a page must not show them to a reader as they are. Every problem
// body therefore carries stable machine codes the client translates:
//
//   code          the kind of problem, derived from `type` (`.../not-found`
//                 -> `not_found`) or the status (`http_418`). Set by
//                 `problemResponse` and by `normaliseErrorResponse`; a
//                 legacy body that already has its own `code` keeps it --
//                 existing codes never change.
//   detailCode    optional, the specific explanation (`db_unique`,
//                 `db_enum_value`, ...), with `detailParams`.
//
// The browser reads them in `ApiRequestError` (lib/api-client.ts) and
// renders them with `useApiErrorMessage()` (lib/api-error-message.ts) from
// the `apiErrors` section of common.json: `apiErrors.details.<detailCode>`
// first, then the server's `detail` text, then the page's own fallback,
// then `apiErrors.titles.<code>`. The English `title`/`detail` stay in the
// body for logs, API clients and the OpenAPI contract.

const ERROR_BASE = "https://arctos.charliehund.de/errors";

/**
 * [OP-497] The stable machine code of a problem type: the last segment of an
 * ARCTOS type URI in snake case, else `http_<status>`.
 */
export function problemCode(type: string, status: number): string {
  if (type.startsWith(`${ERROR_BASE}/`)) {
    const slug = type.slice(ERROR_BASE.length + 1);
    if (/^[a-z0-9-]+$/.test(slug)) return slug.replace(/-/g, "_");
  }
  return `http_${status}`;
}

export const ErrorTypes = {
  VALIDATION: `${ERROR_BASE}/validation`,
  UNAUTHORIZED: `${ERROR_BASE}/unauthorized`,
  FORBIDDEN: `${ERROR_BASE}/forbidden`,
  NOT_FOUND: `${ERROR_BASE}/not-found`,
  CONFLICT: `${ERROR_BASE}/conflict`,
  RATE_LIMITED: `${ERROR_BASE}/rate-limited`,
  INTERNAL: `${ERROR_BASE}/internal`,
  MODULE_DISABLED: `${ERROR_BASE}/module-disabled`,
  RLS_DENIED: `${ERROR_BASE}/rls-denied`,
  UNPROCESSABLE: `${ERROR_BASE}/unprocessable`,
  PRECONDITION_FAILED: `${ERROR_BASE}/precondition-failed`,
} as const;

export type ErrorType = (typeof ErrorTypes)[keyof typeof ErrorTypes];

export interface ProblemDetails {
  type: ErrorType | string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  requestId: string;
  errors?: Array<{ path: string; message: string }>;
  [extensionField: string]: unknown;
}

/**
 * Baut eine RFC-7807-konforme Response.
 */
export function problemResponse(p: ProblemDetails): Response {
  const body: ProblemDetails = { ...p };
  // [OP-497] The code the client translates; an explicit one is kept.
  if (typeof body.code !== "string") body.code = problemCode(p.type, p.status);
  return new Response(JSON.stringify(body), {
    status: p.status,
    headers: {
      "content-type": "application/problem+json; charset=utf-8",
      "x-request-id": p.requestId,
    },
  });
}

// ─── Convenience-Helfer pro Typ ──────────────────────────────────────

interface ShortOpts {
  requestId: string;
  instance?: string;
  detail?: string;
  /** [OP-497] Code of the specific explanation, translated by the client. */
  detailCode?: string;
  detailParams?: Record<string, string | number>;
}

// Group errors into the legacy `fieldErrors: {field: [msg]}` shape
// that several existing clients still parse. RFC 7807 lets us include
// arbitrary extension fields, so we keep `errors` (canonical) AND add
// `fieldErrors` (legacy ergonomic).
function groupFieldErrors(
  errors: Array<{ path: string; message: string }>,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const e of errors) {
    const key = e.path || "_";
    (out[key] ??= []).push(e.message);
  }
  return out;
}

export const problem = {
  validation(
    opts: ShortOpts & { errors: Array<{ path: string; message: string }> },
  ): Response {
    // #NIGHT-038/-044: every 422 now carries BOTH the RFC 7807 `errors`
    // array and the legacy `fieldErrors` object. UI code can pick
    // whichever is more convenient without us breaking either.
    return problemResponse({
      type: ErrorTypes.VALIDATION,
      title: "Validation failed",
      status: 422,
      fieldErrors: groupFieldErrors(opts.errors),
      ...opts,
    });
  },

  unauthorized(opts: ShortOpts): Response {
    return problemResponse({
      type: ErrorTypes.UNAUTHORIZED,
      title: "Unauthorized",
      status: 401,
      ...opts,
    });
  },

  forbidden(opts: ShortOpts): Response {
    return problemResponse({
      type: ErrorTypes.FORBIDDEN,
      title: "Forbidden",
      status: 403,
      ...opts,
    });
  },

  notFound(opts: ShortOpts): Response {
    return problemResponse({
      type: ErrorTypes.NOT_FOUND,
      title: "Resource not found",
      status: 404,
      ...opts,
    });
  },

  conflict(opts: ShortOpts): Response {
    return problemResponse({
      type: ErrorTypes.CONFLICT,
      title: "Conflict with current state",
      status: 409,
      ...opts,
    });
  },

  rateLimited(opts: ShortOpts & { retryAfterSeconds?: number }): Response {
    const r = problemResponse({
      type: ErrorTypes.RATE_LIMITED,
      title: "Too many requests",
      status: 429,
      ...opts,
    });
    if (opts.retryAfterSeconds) {
      r.headers.set("retry-after", String(opts.retryAfterSeconds));
    }
    return r;
  },

  internal(opts: ShortOpts & { errorId?: string }): Response {
    return problemResponse({
      type: ErrorTypes.INTERNAL,
      title: "Internal server error",
      status: 500,
      errorId: opts.errorId,
      ...opts,
    });
  },

  moduleDisabled(opts: ShortOpts & { moduleKey: string }): Response {
    const { moduleKey, ...rest } = opts;
    return problemResponse({
      type: ErrorTypes.MODULE_DISABLED,
      title: "Module not enabled for this organization",
      status: 404,
      moduleKey,
      ...rest,
    });
  },

  // 405 with the Allow header populated. The over-night QA (#NIGHT-009,
  // -017, -018, -037) flagged Next.js's default 405 as missing Allow,
  // which leaves clients guessing which methods the route accepts.
  methodNotAllowed(
    opts: ShortOpts & { allow: string[]; method?: string },
  ): Response {
    const allowHeader = opts.allow.join(", ");
    const r = problemResponse({
      type: `${ERROR_BASE}/method-not-allowed`,
      title: "Method Not Allowed",
      status: 405,
      detail:
        opts.detail ??
        `${opts.method ? `${opts.method} not supported. ` : ""}This endpoint accepts: ${allowHeader}`,
      requestId: opts.requestId,
      instance: opts.instance,
      allow: opts.allow,
    });
    r.headers.set("allow", allowHeader);
    return r;
  },
};

/**
 * Extract requestId from a Request. Falls back to a fresh
 * `crypto.randomUUID()` if no `x-request-id` header is set.
 *
 * Production middleware (middleware.ts) sets the header on every
 * request, so the fallback only activates in test, dev-without-
 * middleware, or edge-case routes mounted before the middleware
 * matcher (e.g. `/api/auth`). The fallback guarantees that every
 * problem+json response carries a non-empty correlation ID for
 * log-grep — Wave 23 acceptance tests assert `requestId` truthy on
 * every error response.
 */
export function getRequestId(req: Request): string {
  return req.headers.get("x-request-id") ?? crypto.randomUUID();
}

// ─────────────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 / WP12 · S14-16] Legacy → RFC 7807 normalisation
// ─────────────────────────────────────────────────────────────────────────
//
// ADR-021 says "All API errors follow RFC 7807 … Content-Type:
// application/problem+json", and `docs/STATUS.md:226` lists "RFC-7807
// Error-Envelopes" among the completed wave topics. The measurement over all
// 1.355 routes under /api/v1:
//
//     application/problem+json …………………………………………………………………     9
//     { error: "…" } ……………………………………………………………………………………   970
//     { message: "…" } ………………………………………………………………………………    11
//     { errors: … } ……………………………………………………………………………………      6
//
// The helpers above existed and were imported by 8 routes. The contract was
// therefore met by well under 1 %, while being reported as done.
//
// Migrating 970 route bodies by hand is neither this package's file ownership
// nor a change anyone could review. What IS available is the chokepoint every
// wrapped route already passes through: `withErrorHandler` in
// `lib/api-wrapper.ts`. `normaliseErrorResponse` converts a legacy error body
// on the way out, so a route keeps `return Response.json({ error: "Not
// found" }, { status: 404 })` and the CLIENT receives
//
//     Content-Type: application/problem+json
//     { "type": ".../not-found", "title": "Not Found", "status": 404,
//       "detail": "Not found", "instance": "/api/v1/…", "requestId": "…" }
//
// That turns the wrapper from "correct shape for uncaught exceptions only"
// into "correct shape for every error the route emits", and it is why the
// contract now holds for every wrapped route instead of for nine of them.
// A route that already emits problem+json is passed through untouched.

const STATUS_TO_TYPE: Record<number, { type: string; title: string }> = {
  400: { type: `${ERROR_BASE}/validation`, title: "Bad Request" },
  401: { type: ErrorTypes.UNAUTHORIZED, title: "Unauthorized" },
  403: { type: ErrorTypes.FORBIDDEN, title: "Forbidden" },
  404: { type: ErrorTypes.NOT_FOUND, title: "Not Found" },
  405: {
    type: `${ERROR_BASE}/method-not-allowed`,
    title: "Method Not Allowed",
  },
  409: { type: ErrorTypes.CONFLICT, title: "Conflict" },
  412: { type: ErrorTypes.PRECONDITION_FAILED, title: "Precondition Failed" },
  415: {
    type: `${ERROR_BASE}/unsupported-media-type`,
    title: "Unsupported Media Type",
  },
  422: { type: ErrorTypes.UNPROCESSABLE, title: "Unprocessable Content" },
  429: { type: ErrorTypes.RATE_LIMITED, title: "Too Many Requests" },
  500: { type: ErrorTypes.INTERNAL, title: "Internal Server Error" },
  503: {
    type: `${ERROR_BASE}/service-unavailable`,
    title: "Service Unavailable",
  },
};

// ─────────────────────────────────────────────────────────────────────────
// [OP-506] Stable codes for the ad-hoc texts of ~970 routes
// ─────────────────────────────────────────────────────────────────────────
//
// Most routes answer `{ error: "Invalid JSON" }`, `{ error: "Invalid
// transition from 'draft' to 'closed'" }` or `{ error: "Owner not found in
// this organization" }` — English protocol text, partly German. The client
// no longer shows any of it (lib/api-error-message.ts). What a reader can act
// on is the KIND of problem, and that recurs in a few dozen phrasings. This
// table maps them to the codes of `apiErrors.details`; a route that sets its
// own `detailCode` (or uses `apiError` from lib/route-responses.ts) is never
// reclassified. A text no rule matches gets no detail code, and the client
// says the page's fallback or the title of the status. Order matters: the
// first matching rule wins.
const LEGACY_ERROR_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /^invalid json( body)?$|malformed json|body must be (valid )?json/i,
    "json_invalid",
  ],
  [
    /invalid (status )?transition|cannot transition|transition .* (is )?not allowed/i,
    "invalid_transition",
  ],
  [/preview mode/i, "module_read_only"],
  [/malware/i, "upload_malware"],
  [/scan (is )?unavailable/i, "upload_scan_unavailable"],
  [/too large|exceeds the maximum (file )?size/i, "file_too_large"],
  [
    /file type not allowed|unsupported (file|media) type|invalid format\. supported/i,
    "file_type_not_allowed",
  ],
  [
    /^no file (provided|attached|uploaded)|file is required|missing file/i,
    "file_missing",
  ],
  [
    /invalid or expired token|link is invalid, expired|token (has )?expired|invalid token/i,
    "link_invalid",
  ],
  [
    /concurrent|has been modified by another|chain head moved/i,
    "concurrent_change",
  ],
  [
    /max(imum)? 100 items|at most 100 (items|entries)|bulk .* max 100/i,
    "bulk_limit",
  ],
  [/already exists|duplicate/i, "already_exists"],
  [
    /\balready (been )?(accepted|approved|submitted|signed|closed|completed|acknowledged|decided|processed|finali[sz]ed|published|archived|revoked|cancell?ed|resolved|launched|activated|started|tombstoned|used|created|answered|rejected|confirmed|sent|released|imported|locked)\b/i,
    "already_processed",
  ],
  [/\bnot (yet )?submitted\b/i, "not_submitted"],
  [/read-only|is completed$|is locked|is closed$|only draft/i, "record_locked"],
  [
    /not found in this organi[sz]ation|must belong to the same organi[sz]ation|organi[sz]ation mismatch/i,
    "related_not_in_org",
  ],
  [
    /must (not )?(be|lie) (before|after|in the future|in the past)|end .* before .* start/i,
    "date_range_invalid",
  ],
  [/^not implemented$/i, "not_implemented"],
  [
    /^(validation failed|invalid (query|parameters?|input|request|path parameter|body|year|id|entity ?id|uuid|filter|date|page|limit)\b.*|bad request)$/i,
    "request_invalid",
  ],
  [
    /\b(is )?required$|^missing required|^missing (query )?param/i,
    "field_required",
  ],
];

/**
 * [OP-506] The stable detail code of an ad-hoc error text, or `null`.
 */
export function classifyLegacyError(text: string): string | null {
  for (const [pattern, code] of LEGACY_ERROR_RULES) {
    if (pattern.test(text)) return code;
  }
  return null;
}

/** [OP-506] Every code `classifyLegacyError` can return (catalogue gate). */
export const LEGACY_ERROR_CODES: readonly string[] = [
  ...new Set(LEGACY_ERROR_RULES.map(([, code]) => code)),
];

/** The three legacy error shapes the audit counted, plus arbitrary extras. */
interface LegacyErrorBody {
  error?: unknown;
  message?: unknown;
  errors?: unknown;
  [k: string]: unknown;
}

/**
 * Rewrites a legacy JSON error response as RFC 7807.
 *
 * Untouched, and deliberately so:
 *  - any response with status < 400 (a 2xx `{ error: null }` is data, not an
 *    error, and rewriting it would change a success payload);
 *  - a response that is already `application/problem+json`;
 *  - a non-JSON response (a streamed file download, a CSV export, an HTML
 *    error page from an upstream) — reading its body to inspect it would
 *    consume the stream.
 *
 * Every field of the original body is preserved as an RFC 7807 extension
 * member, so a client that parses `json.error` today keeps working. That is
 * what makes this safe to apply to 143 existing routes at once: the change is
 * strictly additive on the body and only the Content-Type becomes more
 * specific.
 */
export async function normaliseErrorResponse(
  res: Response,
  opts: { instance?: string; requestId: string },
): Promise<Response> {
  if (res.status < 400) return res;
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/problem+json")) return res;
  if (!contentType.includes("application/json")) return res;

  let body: LegacyErrorBody;
  try {
    body = (await res.clone().json()) as LegacyErrorBody;
  } catch {
    // Malformed JSON — leave it alone rather than swallow the original.
    return res;
  }
  if (body === null || typeof body !== "object" || Array.isArray(body))
    return res;
  // Already problem-shaped (a route that built one by hand): don't double-wrap.
  if (typeof body.type === "string" && typeof body.title === "string")
    return res;

  const mapped = STATUS_TO_TYPE[res.status] ?? {
    type: `${ERROR_BASE}/http-${res.status}`,
    title: `HTTP ${res.status}`,
  };
  const detail =
    typeof body.error === "string"
      ? body.error
      : typeof body.message === "string"
        ? body.message
        : typeof body.detail === "string"
          ? body.detail
          : undefined;

  const problem: ProblemDetails = {
    type: mapped.type,
    title: mapped.title,
    status: res.status,
    ...(detail ? { detail } : {}),
    ...(opts.instance ? { instance: opts.instance } : {}),
    requestId: opts.requestId,
  };

  // Carry every original member across as an RFC 7807 extension member — that
  // is what keeps a client reading `json.error` working. Written through the
  // index signature rather than spread into the literal: the legacy body's
  // `errors` is `unknown`, and `ProblemDetails.errors` declares the zod-shaped
  // `{path, message}[]`. Spreading would either fail the typecheck (it did) or
  // require a cast that claims a shape nobody verified. A key already set
  // above is never overwritten, so a route cannot smuggle its own `status` or
  // `type` past the normalisation.
  for (const [key, value] of Object.entries(body)) {
    if (key in problem) continue;
    problem[key] = value;
  }
  // [OP-497] A route's own `code` (copied above) is never replaced.
  if (!("code" in problem)) {
    problem.code = problemCode(mapped.type, res.status);
  }
  // [OP-506] An ad-hoc text gets the stable code of its kind, so the client
  // can say it in the reader's language instead of showing the text.
  if (typeof problem.detailCode !== "string" && detail) {
    const derived = classifyLegacyError(detail);
    if (derived) problem.detailCode = derived;
  }

  // Carry over every header the route set (Allow, Retry-After, Location, …);
  // only the content type changes.
  const headers = new Headers(res.headers);
  headers.set("content-type", "application/problem+json; charset=utf-8");
  if (!headers.has("x-request-id")) headers.set("x-request-id", opts.requestId);
  return new Response(JSON.stringify(problem), { status: res.status, headers });
}

// ─────────────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079] Driver text belongs in the
// log, not in the response
// ─────────────────────────────────────────────────────────────────────────
//
// Since WAVE11, `api-wrapper.ts` has stated on its 500 path:
//
//     full message + stack are logged for operators … but NEVER returned in
//     the response body … error messages can leak schema names, table names,
//     query fragments
//
// Three branches above it, the very same file did the opposite: the
// branches for SQLSTATE classes 23 (constraint) and 22 (input format)
// set `detail: e.detail ?? e.message` and put the same text once more
// into `errors[0].message`. Re-measured on 2026-09-04 against the
// running database (`grc_v4c`, 617 tables), via the repository's
// `postgres` driver:
//
//   23505 message  duplicate key value violates unique constraint "user_email_unique"
//   23505 detail   Key (email)=(ciso@arctos.dev) already exists.
//   23503 message  insert or update on table "work_item" violates foreign key
//                  constraint "work_item_org_id_organization_id_fk"
//   23503 detail   Key (org_id)=(00000000-…-0001) is not present in table "organization".
//   23502 message  null value in column "email" of relation "user" violates
//                  not-null constraint
//   23502 detail   Failing row contains (313defd8-…, null, null, …, local, …).
//   22P02 message  invalid input value for enum risk_status: "bogus"
//
// The third row is the most serious: `Failing row contains (…)` is the
// COMPLETE row, column by column. On `user` this list contains
// `password_hash`; 30 further tables have a NOT NULL column with
// `hash`, `secret` or `token` in its name (`api_key.key_hash`,
// `invitation.token`, `dd_session.access_token`, `scim_token.token_hash`,
// `developer_app.client_secret_hash` …). The second is a cross-tenant
// oracle: `user_email_unique` is a GLOBAL uniqueness constraint, so its
// `detail` names the email address of a person from a FOREIGN
// organisation.
//
// This function separates the useful from the revealing. What the caller
// needs is the affected COLUMN and the kind of violation — not the value,
// not the constraint name, not the relation name. The full text stays
// unchanged in the log, correlated via the same `requestId`.

/** Column list from `Key (a, b)=(…)` — without the values. */
function columnsFromKeyDetail(detail: string | undefined): string[] {
  if (!detail) return [];
  const m = /^Key \(([^)]*)\)=/.exec(detail);
  if (!m?.[1]) return [];
  return m[1]
    .split(",")
    .map((c) => c.trim())
    .filter((c) => /^[a-z_][a-z0-9_]*$/i.test(c));
}

/** Column name from `null value in column "x" of relation "y"`. */
function columnFromNotNullMessage(message: string | undefined): string[] {
  if (!message) return [];
  const m = /null value in column "([^"]+)"/.exec(message);
  return m?.[1] ? [m[1]] : [];
}

// Not exported: the return type of `sanitiseDbError` is named nowhere, and
// an export without an import is exactly what the dead-exports ratchet
// counts.
interface SanitisedDbError {
  detail: string;
  /** [OP-497] Stable code of `detail`, translated by the client. */
  detailCode: string;
  detailParams?: Record<string, string>;
  errors: Array<{ path: string; message: string }>;
}

/**
 * Builds the details for a 422 from a Postgres error, without passing on
 * values, relation or constraint names.
 *
 * `code` is the SQLSTATE, `message`/`detail` are the fields of the
 * `postgres` driver. If nothing is recognisable, it stays with a stable
 * statement — better unspecific than revealing.
 */
export function sanitiseDbError(e: {
  code?: string;
  message?: string;
  detail?: string;
}): SanitisedDbError {
  const cols =
    columnsFromKeyDetail(e.detail).length > 0
      ? columnsFromKeyDetail(e.detail)
      : columnFromNotNullMessage(e.message);

  const asErrors = (msg: string) =>
    cols.length > 0
      ? cols.map((path) => ({ path, message: msg }))
      : [{ path: "", message: msg }];

  switch (e.code) {
    case "23505":
      return {
        detail:
          "A record with these values already exists. Change the conflicting field and retry.",
        detailCode: "db_unique",
        errors: asErrors("must be unique"),
      };
    case "23503":
      return {
        detail:
          "A referenced record does not exist or is not visible to this organization.",
        detailCode: "db_foreign_key",
        errors: asErrors("references a record that does not exist"),
      };
    case "23502":
      return {
        detail: "A required field was empty.",
        detailCode: "db_not_null",
        errors: asErrors("is required"),
      };
    case "23514":
      return {
        detail: "A field value is outside the range this resource allows.",
        detailCode: "db_check",
        errors: asErrors("violates a value constraint"),
      };
    case "23P01":
      return {
        detail: "This record overlaps an existing one.",
        detailCode: "db_exclusion",
        errors: asErrors("conflicts with an existing record"),
      };
    case "22P02": {
      // Two forms, both without the value. The TYPE NAME stays: it is the
      // only actionable piece of information the caller can draw from a
      // 22P02, and `uuid` / `risk_status` are vocabulary that is visible in
      // every success response of the same route anyway.
      const enumType = /invalid input value for enum ([a-z0-9_]+):/i.exec(
        e.message ?? "",
      )?.[1];
      if (enumType) {
        return {
          detail: `A field was set to a value the enumeration '${enumType}' does not contain.`,
          detailCode: "db_enum_value",
          detailParams: { type: enumType },
          errors: [{ path: "", message: `not a valid ${enumType} value` }],
        };
      }
      const pgType = /invalid input syntax for type ([a-z0-9_ ]+):/i.exec(
        e.message ?? "",
      )?.[1];
      return {
        detail: pgType
          ? `A field was set to a value that is not a valid ${pgType.trim()}.`
          : "A field was set to a value of the wrong format.",
        detailCode: pgType ? "db_type_format" : "db_format",
        ...(pgType ? { detailParams: { type: pgType.trim() } } : {}),
        errors: [
          {
            path: "",
            message: pgType
              ? `expected a valid ${pgType.trim()}`
              : "wrong format",
          },
        ],
      };
    }
    case "22001":
      return {
        detail: "A field value is longer than the column allows.",
        detailCode: "db_too_long",
        errors: asErrors("is too long"),
      };
    case "22008":
      return {
        detail: "A date or timestamp field is out of range.",
        detailCode: "db_date_range",
        errors: asErrors("is not a valid date"),
      };
    case "22023":
      return {
        detail: "A parameter value is not valid for this operation.",
        detailCode: "db_invalid_parameter",
        errors: asErrors("is not a valid parameter value"),
      };
    default:
      return {
        detail: "The request could not be processed with these values.",
        detailCode: "db_invalid_value",
        errors: [{ path: "", message: "invalid value" }],
      };
  }
}
