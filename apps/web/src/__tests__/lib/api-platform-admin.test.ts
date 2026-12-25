// [ARCTOS-FULL-2026-08-31 / Wave 4c · OP-069] The uncovered spots in
// `apps/web/src/lib/api.ts`.
//
// Why this file of all files: `api.ts` is imported by 1,329 files
// (measured via `from "@/lib/api"` in apps/web/src) — together with
// `api-wrapper.ts` it is the only code that practically EVERY one of the
// roughly 1,376 routes executes. A defect here is not a defect in one route but
// in all of them at once. Uncovered in it were exactly the parts whose promise
// is stated in a comment and whose compliance nobody had checked:
//
//   isPlatformAdmin        "Fail closed. A missing function (migration not yet
//                          applied) must deny, never grant — otherwise the fix
//                          would be weaker than the finding."
//   requirePlatformAdmin   the barrier before platform-wide changes; its
//                          justification states explicitly that the
//                          org-scoped role `admin` is NOT sufficient.
//   searchParamsToObject   #NIGHT-039: empty parameters are NOT a restriction.
//   paginatedResponse      the envelope in which every list response is delivered.
//   withReadContext        sets the two GUCs without which RLS filters out
//                          every row.
//
// Each test checks the promise, not the lines: every path comes with a
// statement that can become false.

import { describe, it, expect, beforeEach, vi } from "vitest";

const dbExecuteMock = vi.fn();
const dbTransactionMock = vi.fn();
const logErrorMock = vi.fn();

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@grc/auth/context", () => ({ getCurrentOrgId: vi.fn() }));
vi.mock("@grc/auth", () => ({
  requireRole: vi.fn(),
  requireModule: vi.fn(),
  isHinSchgIsolated: vi.fn(),
  isHinSchgAllowedPath: vi.fn(),
}));

vi.mock("@grc/db", () => ({
  db: {
    execute: (...args: unknown[]) => dbExecuteMock(...args),
    transaction: (...args: unknown[]) => dbTransactionMock(...args),
  },
}));

// `sql` as a marker object: the tests care about WHAT is set, not
// how drizzle serialises it.
vi.mock("drizzle-orm", () => ({
  sql: (strings: TemplateStringsArray, ...vals: unknown[]) => ({
    strings: [...strings.raw],
    vals,
  }),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) =>
      name.toLowerCase() === "x-request-id" ? "req-4c" : null,
  }),
}));

vi.mock("@/lib/logger", () => ({
  log: {
    error: (...args: unknown[]) => logErrorMock(...args),
    warn: vi.fn(),
    info: vi.fn(),
    withContext: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }),
  },
}));

import {
  isPlatformAdmin,
  requirePlatformAdmin,
  searchParamsToObject,
  paginatedResponse,
  withReadContext,
} from "@/lib/api";
import type { ApiContext } from "@/lib/api";

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// isPlatformAdmin — the answer comes from auth_is_platform_admin(), and when
// in doubt it is NO.
// ---------------------------------------------------------------------------
describe("isPlatformAdmin", () => {
  it("says yes only when is_admin === true", async () => {
    dbExecuteMock.mockResolvedValueOnce([{ is_admin: true }]);
    await expect(isPlatformAdmin("u1")).resolves.toBe(true);
  });

  it("says no when is_admin === false", async () => {
    dbExecuteMock.mockResolvedValueOnce([{ is_admin: false }]);
    await expect(isPlatformAdmin("u1")).resolves.toBe(false);
  });

  it("says no on an empty result — no row means no admin", async () => {
    dbExecuteMock.mockResolvedValueOnce([]);
    await expect(isPlatformAdmin("u1")).resolves.toBe(false);
  });

  it("also reads the driver's {rows: […]} shape", async () => {
    // Depending on the driver path, `db.execute` returns an array OR an object
    // with `rows`. The function handles both; without this case the
    // second path would be an unsupported claim.
    dbExecuteMock.mockResolvedValueOnce({ rows: [{ is_admin: true }] });
    await expect(isPlatformAdmin("u1")).resolves.toBe(true);
  });

  it("says no for a truthy value that is not exactly true", async () => {
    // Postgres can return `t`/`1` when a driver does not type the value. The
    // function deliberately compares with `=== true`; that is the stricter and
    // therefore correct direction, and exactly that is pinned here.
    dbExecuteMock.mockResolvedValueOnce([{ is_admin: "t" }]);
    await expect(isPlatformAdmin("u1")).resolves.toBe(false);
  });

  it("says no when the query fails (fail closed)", async () => {
    // The documented core point: an unapplied migration or a
    // broken database must never GRANT platform rights.
    dbExecuteMock.mockRejectedValueOnce(
      new Error("function auth_is_platform_admin(uuid) does not exist"),
    );
    await expect(isPlatformAdmin("u1")).resolves.toBe(false);
    expect(logErrorMock).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// requirePlatformAdmin — the barrier itself.
// ---------------------------------------------------------------------------
describe("requirePlatformAdmin", () => {
  const ctx = { userId: "u1", orgId: "o1" } as ApiContext;

  it("lets a platform admin through (null = no rejection)", async () => {
    dbExecuteMock.mockResolvedValueOnce([{ is_admin: true }]);
    await expect(requirePlatformAdmin(ctx)).resolves.toBeNull();
  });

  it("otherwise rejects with 403 and problem+json", async () => {
    dbExecuteMock.mockResolvedValueOnce([{ is_admin: false }]);
    const res = await requirePlatformAdmin(ctx);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(403);
    expect(res!.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    const body = await res!.json();
    expect(body.type).toBe(
      "https://arctos.charliehund.de/errors/platform-admin-required",
    );
    expect(body.status).toBe(403);
    expect(body.requestId).toBe("req-4c");
  });

  it("also rejects when the check itself fails", async () => {
    dbExecuteMock.mockRejectedValueOnce(new Error("db down"));
    const res = await requirePlatformAdmin(ctx);
    expect(res?.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// searchParamsToObject — #NIGHT-039.
// ---------------------------------------------------------------------------
describe("searchParamsToObject", () => {
  it("drops empty values — `&search=` is not a restriction", () => {
    const p = new URLSearchParams("search=&status=open&owner=");
    expect(searchParamsToObject(p)).toEqual({ status: "open" });
  });

  it("keeps values that consist only of spaces", () => {
    // Deliberate: `" "` is not `""`. Whoever sends a space has expressed
    // something; the downstream Zod schema decides on it, not
    // this helper.
    expect(searchParamsToObject(new URLSearchParams("q=%20"))).toEqual({
      q: " ",
    });
  });

  it("takes the last value when a parameter repeats", () => {
    expect(searchParamsToObject(new URLSearchParams("s=a&s=b"))).toEqual({
      s: "b",
    });
  });

  it("returns an empty object for empty parameters, not undefined", () => {
    expect(searchParamsToObject(new URLSearchParams(""))).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// paginatedResponse — the envelope of every list response.
// ---------------------------------------------------------------------------
describe("paginatedResponse", () => {
  it("returns data and the complete pagination block", async () => {
    const res = paginatedResponse([{ id: 1 }], 42, 2, 20);
    const body = await res.json();
    expect(body.data).toEqual([{ id: 1 }]);
    expect(body.pagination).toEqual({
      page: 2,
      limit: 20,
      total: 42,
      totalPages: 3,
    });
  });

  it("rounds totalPages up — a remainder is another page", () => {
    // Rounding down here would mean: the last records are not reachable via
    // the page navigation.
    return paginatedResponse([], 21, 1, 20)
      .json()
      .then((b) => expect(b.pagination.totalPages).toBe(2));
  });

  it("reports 0 pages for 0 rows", async () => {
    const body = await paginatedResponse([], 0, 1, 20).json();
    expect(body.pagination.totalPages).toBe(0);
    expect(body.data).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// withReadContext — without the two GUCs, RLS filters out every row.
// ---------------------------------------------------------------------------
describe("withReadContext", () => {
  it("sets org and user context IN the transaction before reading", async () => {
    const calls: unknown[] = [];
    const tx = {
      execute: vi.fn(async (arg: unknown) => {
        calls.push(arg);
      }),
    };
    dbTransactionMock.mockImplementation(
      async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
    );

    const seen: unknown[] = [];
    const result = await withReadContext(
      { orgId: "org-1", userId: "user-1" } as ApiContext,
      async () => {
        // At the time the body runs, BOTH set_config calls must already have
        // run — otherwise the body reads without context.
        seen.push(...calls);
        return "result";
      },
    );

    expect(result).toBe("result");
    expect(seen).toHaveLength(2);
    const flat = JSON.stringify(seen);
    expect(flat).toContain("app.current_org_id");
    expect(flat).toContain("app.current_user_id");
    expect(flat).toContain("org-1");
    expect(flat).toContain("user-1");
  });

  it("passes the body's error through instead of swallowing it", async () => {
    dbTransactionMock.mockImplementation(
      async (fn: (t: unknown) => Promise<unknown>) =>
        fn({ execute: vi.fn(async () => {}) }),
    );
    await expect(
      withReadContext({ orgId: "o", userId: "u" } as ApiContext, async () => {
        throw new Error("read error");
      }),
    ).rejects.toThrow("read error");
  });
});
