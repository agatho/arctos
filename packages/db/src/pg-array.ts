// [OP-176 · OP-463] A list of values as ONE Postgres array in a raw query.
//
// Drizzle does not bind a JavaScript array in a `sql` template as an array
// parameter but as a parameter LIST. Measured against Postgres 16 with
// drizzle-orm 0.45:
//
//   sql`'admin' = ANY(${["admin"]})`            → ANY(($1))      malformed array literal
//   sql`'admin' = ANY(${["admin", "auditor"]})` → ANY(($1, $2))  ANY/ALL requires an array
//   sql`'admin' = ANY(${[]})`                   → ANY(())        syntax error
//
// TypeScript cannot see this; the statement fails at run time on every call.
// `pgArray` builds `ARRAY[$1, $2]::<type>`: every value stays its own
// parameter and the array is formed in SQL; an empty list becomes the typed
// empty array.
//
// `cast` goes through `sql.raw` and is therefore NOT parameterised. It must
// be a type constant written in the source (`"text[]"`, `"uuid[]"`,
// `"finding_status[]"`), never a value from a request.

import { sql, type SQL } from "drizzle-orm";

export function pgArray(values: readonly string[], cast: string): SQL {
  return sql`ARRAY[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::${sql.raw(cast)}`;
}
