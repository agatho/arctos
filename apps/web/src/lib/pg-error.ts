// [OP-467] The Postgres error behind a failed query, wherever it sits.
//
// drizzle-orm 0.45 wraps every failed query in its own Error ("Failed query:
// <sql>") and keeps the driver's PostgresError as `cause`; only a query run
// on the raw postgres.js client throws the PostgresError itself. Code that
// read `err.code` therefore saw `undefined` for every Drizzle query: the API
// error handler answered 500 instead of 422 for a unique or foreign-key
// violation and instead of 400 for "not-a-uuid"::uuid, and the sign-off
// routes did not recognise a duplicate signature (23505).

interface PgErrorFields {
  code?: string;
  detail?: string;
  message?: string;
  routine?: string;
  schema?: string;
  table?: string;
}

/**
 * The object carrying the SQLSTATE: the error itself when it has a string
 * `code`, otherwise its `cause` when that has one, otherwise the error
 * unchanged (so callers can still read `message`).
 */
export function pgErrorOf(err: unknown): PgErrorFields {
  const top = (err ?? {}) as PgErrorFields & { cause?: unknown };
  if (typeof top.code === "string") return top;
  const cause = top.cause as PgErrorFields | undefined;
  if (cause && typeof cause === "object" && typeof cause.code === "string") {
    return cause;
  }
  return top;
}
