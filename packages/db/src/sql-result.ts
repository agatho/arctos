/**
 * Normalisation of the return value of `db.execute()` / `tx.execute()`.
 *
 * [ARCTOS-FULL-2026-08-31 / Remaining work · root of the 40 `.rows` type errors]
 *
 * Background
 * ----------
 * The platform uses the `postgres-js` driver. Its Drizzle adapter returns
 * a `RowList<T[]>` from `execute()` — that is a REAL array of the rows,
 * enriched with `count` / `command` / `columns`. There is NO `.rows`
 * property there; only `node-postgres` (`pg`) knows that one, whose
 * `QueryResult` wraps the rows in `{ rows: [...] }`.
 *
 * In `apps/web/src/app/api/v1/**` both assumptions sit side by side:
 *
 *   const rows = Array.isArray(r) ? r : (r?.rows ?? []);   // defensive, works
 *   return res.rows[0];                                    // undefined!
 *   if (!candidates.rows?.length) return [];               // always true!
 *
 * The first form is only a type error. The second and third are
 * FUNCTIONAL defects: `.rows` is `undefined` at run time, so the affected
 * POST routes return `data: undefined` and the ERM sync routes constantly
 * report "0 synchronised" although candidates exist. This was masked
 * by `typescript.ignoreBuildErrors: true` (removed by WP12).
 *
 * Consequence
 * -----------
 * Instead of 40 individual fixes there is ONE helper here that accepts both
 * driver shapes and always returns an array. It is deliberately tolerant
 * of `pg` results, so that a later driver change does not break the
 * call sites again.
 */

/** What an `execute()` can return, depending on the driver. */
export type SqlExecuteResult<T = Record<string, unknown>> =
  readonly T[] | { rows?: readonly T[] | null } | null | undefined;

/**
 * Returns the rows of an `execute()` result as a real array —
 * regardless of whether the driver returns `RowList` (postgres-js) or
 * `QueryResult { rows }` (node-postgres).
 */
export function toRows<T = Record<string, unknown>>(
  result: SqlExecuteResult<T>,
): T[] {
  if (!result) return [];
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: readonly T[] | null }).rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/**
 * First row of an `execute()` result, or `undefined`.
 * Replaces the widespread — and, under postgres-js, broken — `res.rows[0]`.
 */
export function firstRow<T = Record<string, unknown>>(
  result: SqlExecuteResult<T>,
): T | undefined {
  return toRows<T>(result)[0];
}

/** Number of rows returned, independent of the driver. */
export function rowCount(result: SqlExecuteResult): number {
  return toRows(result).length;
}

/**
 * Take exactly one row from a query result.
 *
 * [ARCTOS-FULL-2026-08-31 / Wave 4b, strand 6 · OP-065]
 *
 * `noUncheckedIndexedAccess` turns `const [row] = await sql\`… RETURNING
 * id\`` into `row: T | undefined`. In the seed and operations scripts of this
 * package that is no formality: they create organisations, users,
 * catalogues and templates and carry the returned identifiers through the
 * whole run. If a row was missing, the seed so far CARRIED ON — with
 * `undefined` as the UUID in the next statement — and still reported
 * "12 templates created" at the end.
 *
 * This function turns that into an abort with a name, at the point where
 * it arises. It lives here and not copied eight times into the individual
 * scripts, so that there is ONE place where the decision "no
 * record ⇒ abort" is made.
 *
 * A `!` at the call sites would have achieved the opposite: the same
 * assumption, only without a check and without a message.
 */
export function requireRow<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`${what}: query returned no row`);
  }
  return row;
}
