import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/schema/platform";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

/**
 * Create a database client for testing.
 * Uses the superuser connection (can bypass RLS).
 *
 * `max: 1` keeps every query on the same connection so that
 * `set_config(..., is_local=false)` session settings (current_org_id,
 * current_user_id, etc.) are observed by subsequent queries.
 */
export function createTestDb() {
  const client = postgres(DATABASE_URL, { max: 1 });
  const db = drizzle(client, { schema });
  return { db, client };
}

/**
 * Create a database client as a non-superuser (for RLS tests).
 * Requires the grc_app role to exist (created by seed or CI).
 *
 * Pool size 1: setRlsContext() must stick for subsequent queries.
 */
export function createAppDb(url?: string) {
  const appUrl =
    url ??
    DATABASE_URL.replace(/\/\/[^@]+@/, "//grc_app:grc_app_dev_password@");
  const client = postgres(appUrl, { max: 1 });
  const db = drizzle(client, { schema });
  return { db, client };
}

/**
 * Set RLS session variables for the current connection.
 */
export async function setRlsContext(
  client: postgres.Sql,
  orgId: string,
  userId: string,
  email = "test@arctos.dev",
  name = "Test User",
) {
  await client`SELECT set_config('app.current_org_id', ${orgId}, false)`;
  await client`SELECT set_config('app.current_user_id', ${userId}, false)`;
  await client`SELECT set_config('app.current_user_email', ${email}, false)`;
  await client`SELECT set_config('app.current_user_name', ${name}, false)`;
}

/**
 * Clear RLS session variables.
 */
export async function clearRlsContext(client: postgres.Sql) {
  await client`SELECT set_config('app.current_org_id', '', false)`;
  await client`SELECT set_config('app.current_user_id', '', false)`;
}

export { schema };

/**
 * [ARCTOS-FULL-2026-08-31 / Wave 4b, Strand 6 · OP-065]
 * Take exactly one row from a query result.
 *
 * Why this helper exists: `noUncheckedIndexedAccess` turns
 * `const [org] = await sql\`… RETURNING id\`` into `org: Row | undefined`, and
 * in these suites that is no formality. The fixtures of these tests create
 * organisations, users and records and carry their identifiers through the
 * whole run. If a row fails to appear — because a migration is missing, a
 * condition does not apply or an RLS policy silently discards the INSERT —
 * the test has so far carried ON and failed somewhere later with a
 * `Cannot read properties of undefined`, or, worse, it makes an assertion
 * about `undefined` and is green.
 *
 * `requireRow` turns that into a named failure, at the point where it
 * arises. A `!` would have achieved exactly the opposite.
 */
export function requireRow<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`${what}: query returned no row`);
  }
  return row;
}

/**
 * [OP-065] Like {@link requireRow}, but for an arbitrary index — for
 * assertions of the form `rows[2].status`.
 */
export function requireAt<T>(rows: readonly T[], i: number, what: string): T {
  const row = rows[i];
  if (row === undefined) {
    throw new Error(
      `${what}: element ${i} missing (only ${rows.length} rows present)`,
    );
  }
  return row;
}
