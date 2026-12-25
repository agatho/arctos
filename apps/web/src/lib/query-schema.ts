// #S04-09 (ARCTOS-FULL-2026-08-31, Low/Info) — 276 handlers read query
// parameters without a dedicated schema.
//
// The audit correctly found no SQL injection there: every path uses Drizzle's
// parameterized `eq()` and `paginate()` hard-clamps limit/offset. The defect
// is validation consistency: a filter value is read as `string | null`, cast
// with `as SomeEnum`, and handed to the query builder. A value the enum does
// not contain reaches Postgres and comes back as `invalid input value for
// enum …` — a 500 where a 422 belongs, with the DB error text on the operator
// path and no useful message for the caller. Free-text `search` parameters
// were likewise unbounded in length.
//
// This module supplies the shared primitives so per-route query schemas are
// a three-line addition rather than a bespoke block each time.
//
// It lives in apps/web rather than @grc/shared on purpose: @grc/shared pins
// zod 3.x while apps/web resolves zod 4.x, and a v3 schema object embedded
// in a v4 `z.object()` breaks at runtime.

import { z } from "zod";
import { problem, getRequestId } from "@/lib/api-errors";

export interface QueryParseSuccess<T> {
  ok: true;
  data: T;
}

export interface QueryParseFailure {
  ok: false;
  message: string;
  details: unknown;
}

export type QueryParseResult<T> = QueryParseSuccess<T> | QueryParseFailure;

/**
 * Validate `URLSearchParams` against a Zod object schema.
 *
 * Repeated keys collapse to the last value, matching `searchParams.get()`.
 * Empty strings are dropped so `?status=` behaves like "not supplied"
 * rather than failing an enum — that is what the previous
 * `searchParams.get(...)` + truthiness check did.
 */
export function parseQueryParams<T extends z.ZodTypeAny>(
  schema: T,
  params: URLSearchParams,
): QueryParseResult<z.infer<T>> {
  const raw: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    if (value === "") continue;
    raw[key] = value;
  }

  const result = schema.safeParse(raw);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  return {
    ok: false,
    message: "Invalid query parameters",
    details: result.error.flatten(),
  };
}

/** Bounded free-text search term. */
export const searchQueryParam = z.string().trim().min(1).max(200).optional();

/** UUID filter. */
export const uuidQueryParam = z.string().guid().optional();

/** ISO date (YYYY-MM-DD) filter. */
export const dateQueryParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .optional();

/** ISO date-time filter. */
export const dateTimeQueryParam = z.string().datetime().optional();

/** `?flag=true` / `?flag=1` style boolean. */
export const booleanQueryParam = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1")
  .optional();

/**
 * Integer query parameter with hard bounds — the clamp is the point, so an
 * out-of-range value is refused rather than silently coerced.
 */
export function intQueryParam(
  min: number,
  max: number,
): z.ZodOptional<z.ZodNumber>;
export function intQueryParam(
  min: number,
  max: number,
  fallback: number,
): z.ZodDefault<z.ZodNumber>;
export function intQueryParam(min: number, max: number, fallback?: number) {
  const base = z.coerce.number().int().min(min).max(max);
  // `.default()` (not `.optional().default()`) so the output type is a plain
  // number when a fallback is given — callers should not have to re-check for
  // undefined on a parameter that always has a value.
  return fallback === undefined ? base.optional() : base.default(fallback);
}

/**
 * Comma-separated list of short codes, e.g. `?frameworks=iso27001,nis2`.
 */
export function csvListQueryParam(
  maxItems: number,
  itemPattern = /^[\w.-]{1,64}$/,
) {
  return z
    .string()
    .max(1024)
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .refine((list) => list.length <= maxItems, {
      message: `At most ${maxItems} values are allowed`,
    })
    .refine((list) => list.every((s) => itemPattern.test(s)), {
      message: "List contains an invalid value",
    })
    .optional();
}

// ─────────────────────────────────────────────────────────────────────────
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-116 / S04-09]
// ─────────────────────────────────────────────────────────────────────────
//
// The head of this file names as the defect "a filter value is read as
// `string | null`, cast with `as SomeEnum` and handed to the query builder".
// The enum part of that has been cleared since Wave 4b-3
// (`isEnumValue` against `column.enumValues`, five routes). The UUID part was
// not: re-measured on 2026-09-04 across all 1,372 route files, twelve query
// parameters in eight files flowed unchecked into a comparison against a
// `uuid` column.
//
//     select 1 from eam_keyword where id = 'not-a-uuid';
//     ERROR:  invalid input syntax for type uuid: "not-a-uuid"
//
// Since this wave `withErrorHandler` no longer turns that into a 500 but a
// 422 — but without saying WHICH parameter was meant, because Postgres does
// not know. This check says it before the query even starts.
//
// Deliberately a regex and not `z.string().uuid()`: the call sites are
// one-line checks in the middle of the handler, not a schema object, and a
// second zod object per parameter would be mere ceremony here.

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True if the value may be sent to Postgres as a `uuid`. */
export function isUuidParam(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * 422 in RFC 7807 form for a query parameter that ought to be a UUID.
 * The parameter's name is in `errors[0].path` — exactly the information that
 * a 22P02 passed up from the driver cannot provide.
 */
export function invalidUuidParam(req: Request, name: string): Response {
  return problem.validation({
    requestId: getRequestId(req),
    instance: req.url,
    detail: `The '${name}' parameter must be a UUID.`,
    errors: [{ path: name, message: "expected a valid uuid" }],
  });
}

// ─── Date parameters ─────────────────────────────────────────────────
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-116 / S04-09]
//
// The second unchecked flow the re-measurement of 2026-09-04 found, and the
// only one that `withErrorHandler` does NOT catch: a raw query parameter in
// `new Date(…)`, the result used as a comparison bound.
// `new Date("garbage")` does not throw, it yields `Invalid Date`; only the
// driver trips over it, and with a `RangeError`, not with an SQLSTATE.
// Measured on 2026-09-04 via the repository's `postgres` driver:
//
//     sql`… where created_at >= ${new Date("garbage")}`
//     → RangeError: Invalid time value   (no `code`)
//
// Without an SQLSTATE neither the 22-class nor the 23-class mapping in the
// wrapper applies: the call ends as a **500**. A typo in a date filter thus
// turns a list into a server error.
//
// Two routes in the same repository do it right and prove that the check is
// known: `calendar` and `compliance/calendar` reject a
// `Number.isNaN(d.getTime())` with 422. These helpers are the same check,
// named once.

/** Converts a query parameter into a `Date` — or into `null`. */
export function toDateParam(value: string): Date | null {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 422 in RFC 7807 form for a date parameter that cannot be parsed. */
export function invalidDateParam(req: Request, name: string): Response {
  return problem.validation({
    requestId: getRequestId(req),
    instance: req.url,
    detail: `The '${name}' parameter must be an ISO 8601 date or date-time.`,
    errors: [{ path: name, message: "expected an ISO 8601 date" }],
  });
}
