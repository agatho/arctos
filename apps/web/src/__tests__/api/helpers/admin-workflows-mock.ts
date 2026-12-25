// [OP-470] Mocks shared by the route tests of the platform administration
// workflows (approvals, review cycles, content requests, data links, data
// quality, messaging integrations, reminder rules, workflow entities).
//
// Every `db.select()` / `insert()` / `update()` / `delete()` resolves to the
// next entry of a queue, in call order, so a test states exactly which rows
// each query of the route sees. The record helpers of @grc/db are vi.fn()s.
//
// Use in a test file:
//   vi.mock("@grc/db", async () =>
//     (await import("./helpers/admin-workflows-mock")).dbModule());
//   vi.mock("drizzle-orm", async () =>
//     (await import("./helpers/admin-workflows-mock")).drizzleModule());
//   vi.mock("@/lib/api", async (importOriginal) =>
//     (await import("./helpers/admin-workflows-mock")).apiModule(
//       await importOriginal()));

import { vi } from "vitest";

export const ORG_ID = "11111111-1111-4111-8111-111111111111";
export const USER_ID = "22222222-2222-4222-8222-222222222222";
export const OTHER_USER = "33333333-3333-4333-8333-333333333333";
export const ID = "44444444-4444-4444-8444-444444444444";
export const ENTITY_ID = "55555555-5555-4555-8555-555555555555";

type Ctx = {
  session: { user: { id: string; email: string; name: string } };
  orgId: string;
  userId: string;
  roles: string[];
};

export function authCtx(roles: string[] = ["admin"], userId = USER_ID): Ctx {
  return {
    session: { user: { id: userId, email: "a@example.test", name: "Ada" } },
    orgId: ORG_ID,
    userId,
    roles,
  };
}

export const state = {
  selects: [] as unknown[][],
  writes: [] as unknown[][],
  executes: [] as unknown[][],
  calls: { insert: 0, update: 0, delete: 0, select: 0 },
  values: [] as unknown[],
  sets: [] as unknown[],
  auth: authCtx() as Ctx | Response,
};

export function reset(): void {
  state.selects = [];
  state.writes = [];
  state.executes = [];
  state.calls = { insert: 0, update: 0, delete: 0, select: 0 };
  state.values = [];
  state.sets = [];
  state.auth = authCtx();
  for (const fn of Object.values(dbFns)) fn.mockReset();
  dbFns.lookupWorkflowEntityLabels.mockResolvedValue(new Map());
  dbFns.workflowEntityExists.mockResolvedValue(true);
  dbFns.listWorkflowEntityRecords.mockResolvedValue([]);
  dbFns.readWorkflowEntityField.mockResolvedValue({ found: true, value: "1" });
  dbFns.evaluateDataQualityRule.mockResolvedValue({
    checked: 10,
    violations: 2,
    sample: [ENTITY_ID],
  });
  requireModuleMock.mockReset();
  requireModuleMock.mockResolvedValue(null);
}

function chain(value: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of [
    "from",
    "where",
    "orderBy",
    "limit",
    "offset",
    "leftJoin",
    "innerJoin",
    "groupBy",
    "returning",
    "onConflictDoNothing",
    "for",
  ]) {
    c[m] = vi.fn(() => c);
  }
  c.values = vi.fn((v: unknown) => {
    state.values.push(v);
    return c;
  });
  c.set = vi.fn((v: unknown) => {
    state.sets.push(v);
    return c;
  });
  c.then = (
    resolve: (v: unknown) => unknown,
    reject?: (e: unknown) => unknown,
  ) => Promise.resolve(value).then(resolve, reject);
  return c;
}

export const db = {
  select: vi.fn(() => {
    state.calls.select += 1;
    return chain(state.selects.shift() ?? []);
  }),
  insert: vi.fn(() => {
    state.calls.insert += 1;
    return chain(state.writes.shift() ?? []);
  }),
  update: vi.fn(() => {
    state.calls.update += 1;
    return chain(state.writes.shift() ?? []);
  }),
  delete: vi.fn(() => {
    state.calls.delete += 1;
    return chain(state.writes.shift() ?? []);
  }),
  execute: vi.fn(async () => state.executes.shift() ?? []),
  transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
};

export const dbFns = {
  lookupWorkflowEntityLabels: vi.fn(),
  workflowEntityExists: vi.fn(),
  listWorkflowEntityRecords: vi.fn(),
  readWorkflowEntityField: vi.fn(),
  evaluateDataQualityRule: vi.fn(),
};

export const requireModuleMock = vi.fn();

const column = new Proxy(
  {},
  {
    get: (_t, p) =>
      typeof p === "symbol" || p === "then" ? undefined : `col:${String(p)}`,
  },
);

export function dbModule(): Record<string, unknown> {
  return new Proxy(
    { db, ...dbFns },
    {
      get(target, prop) {
        if (prop === "__esModule") return true;
        // Not a thenable: vitest awaits the factory result.
        if (prop === "then") return undefined;
        if (typeof prop === "symbol") return undefined;
        if (prop in target) return (target as Record<string, unknown>)[prop];
        return column;
      },
      has: (_t, prop) => typeof prop === "string",
    },
  );
}

export function drizzleModule(): Record<string, unknown> {
  const noop = vi.fn(() => ({}));
  const sql = Object.assign(
    vi.fn(() => ({})),
    { raw: vi.fn(() => ({})), identifier: vi.fn(() => ({})) },
  );
  return new Proxy(
    { sql },
    {
      get(target, prop) {
        if (prop === "__esModule") return true;
        // Not a thenable: vitest awaits the factory result.
        if (prop === "then") return undefined;
        if (typeof prop === "symbol") return undefined;
        if (prop in target) return (target as Record<string, unknown>)[prop];
        return noop;
      },
      has: (_t, prop) => typeof prop === "string",
    },
  );
}

export function apiModule(original: unknown): Record<string, unknown> {
  return {
    ...(original as Record<string, unknown>),
    withAuth: vi.fn(async () => state.auth),
    withAuditContext: vi.fn(
      async (_ctx: unknown, fn: (tx: unknown) => unknown) => fn(db),
    ),
    withReadContext: vi.fn(
      async (_ctx: unknown, fn: (tx: unknown) => unknown) => fn(db),
    ),
  };
}

export function authModule(): Record<string, unknown> {
  const fallback = vi.fn();
  return new Proxy(
    { requireModule: requireModuleMock },
    {
      get(target, prop) {
        if (prop === "__esModule") return true;
        // Not a thenable: vitest awaits the factory result.
        if (prop === "then") return undefined;
        if (typeof prop === "symbol") return undefined;
        if (prop in target) return (target as Record<string, unknown>)[prop];
        return fallback;
      },
      has: (_t, prop) => typeof prop === "string",
    },
  );
}

/** Request helpers. */
export function req(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Request {
  return new Request(`http://localhost/api/v1${path}`, {
    method: init.method ?? "GET",
    headers:
      init.body === undefined ? {} : { "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

export function params<T extends Record<string, string>>(p: T) {
  return { params: Promise.resolve(p) };
}
