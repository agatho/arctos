// pagination-contract.ts — the one number that server and browser both abide by.
//
// [ARCTOS-FULL-2026-08-31 · OP-050]
//
// Why a file of its own and not `lib/api.ts`: `lib/api.ts` pulls in `@/auth`,
// `@grc/db` and `next/headers`. Anyone importing `MAX_PAGE_SIZE` from there
// drags half the server tree into a client bundle — so until now nobody did,
// and the limit stood in the browser as a numeric literal (`limit=200`,
// `limit=500`) next to a server rule that has long forbidden it. Two copies
// of a number that can drift apart are the defect; a leaf module
// without imports is the fix.
//
// The rule itself comes from #NIGHT-059: `paginate()` rejects `limit > 100`
// with 422 instead of silently capping. That is right — a client that requests
// 200 rows and gets 100 takes the 100 for everything. The price is that every
// call with too large a number comes back empty; see `api-client.ts`.

/** Largest page size the server accepts. Larger ⇒ 422. */
export const MAX_PAGE_SIZE = 100;

/** Page size when the caller does not specify one. */
export const DEFAULT_PAGE_SIZE = 20;
