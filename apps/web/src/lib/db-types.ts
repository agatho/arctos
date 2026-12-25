/**
 * [ARCTOS-FULL-2026-08-31 / WP12 · S14-19] The drizzle transaction type.
 *
 * `withAuditContext`, `withReadContext` and the six `*-gates.ts` modules all
 * declared their transaction parameter as `tx: any`, which erased the type of
 * every query executed inside a mutation — the widest `any` surface in the
 * application layer after the session payload.
 *
 * Inferring it from `db.transaction` rather than importing a drizzle-internal
 * generic keeps it correct across drizzle upgrades and across changes to the
 * schema type parameter: there is exactly one definition and it is derived
 * from the object the callback actually receives.
 */
import { db } from "@grc/db";

export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * [ARCTOS-FULL-2026-08-31 / Remaining work]
 *
 * Read-only execution context. `DbTransaction` is the right type for anything
 * that writes inside `withAuditContext` / `withReadContext`. Pure read helpers,
 * however, are called from both places — sometimes with the transaction
 * object, sometimes with the request-scoped `db` proxy (which itself already
 * supplies the RLS-bound connection). For them, the set of methods they need
 * is the more honest contract than "exactly one of the two classes"; without
 * it the type forced either an `as unknown as` cast at every call site or an
 * `any` in the signature.
 */
export type DbReader = Pick<DbTransaction, "select" | "execute">;
