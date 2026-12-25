/**
 * Input coercion for Drizzle column types whose TypeScript representation
 * differs from the API representation.
 *
 * [ARCTOS-FULL-2026-08-31 / Remaining work]
 *
 * Two systematic deviations run through `apps/web/src/app/api/v1`
 * and produced around 30 type errors once `typescript.ignoreBuildErrors`
 * was removed (WP12):
 *
 *  1. **`numeric` columns.** Drizzle deliberately maps `numeric` to `string`,
 *     so that money and score values do not go through IEEE-754 rounding. The
 *     corresponding Zod schemas in `@grc/shared` declare the same fields
 *     as `z.number()`, because the HTTP API accepts numbers. Both
 *     decisions are right in themselves; what was missing was the conversion
 *     at the boundary.
 *
 *  2. **`timestamp` columns.** Drizzle expects `Date`; the API delivers
 *     ISO-8601 strings from the JSON body.
 *
 * Both helpers are pure boundary converters: they change no stored value,
 * they only make explicit the conversion that the driver so far performed
 * silently. `null` and `undefined` are passed through, so that optional
 * PATCH fields keep their "not set" semantics.
 */

/** `numeric` column: number from the JSON body → decimal string for Drizzle. */
export function toNumericInput(value: number | string): string;
export function toNumericInput(
  value: number | string | null | undefined,
): string | null | undefined;
export function toNumericInput(
  value: number | string | null | undefined,
): string | null | undefined {
  if (value === null || value === undefined) return value;
  return typeof value === "string" ? value : String(value);
}

/** `timestamp` column: ISO string from the JSON body → `Date` for Drizzle. */
export function toTimestampInput(value: string | Date): Date;
export function toTimestampInput(
  value: string | Date | null | undefined,
): Date | null | undefined;
export function toTimestampInput(
  value: string | Date | null | undefined,
): Date | null | undefined {
  if (value === null || value === undefined) return value;
  return value instanceof Date ? value : new Date(value);
}

/**
 * `integer`/`smallint` column: numeric string from the body → number.
 * Deliberately strict: an unparsable value becomes `undefined` instead of
 * carrying `NaN` into the database.
 */
export function toIntegerInput(
  value: number | string | null | undefined,
): number | null | undefined {
  if (value === null || value === undefined) return value;
  if (typeof value === "number") return value;
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? undefined : n;
}
