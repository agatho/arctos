/**
 * `GET|PUT /api/v1/processes/:id/diagram-overlay/preference`
 *
 * [ARCTOS-FULL-2026-08-31 · OP-003] The endpoint that finally writes
 * `user_diagram_preference` (migration 0452). What is checked is the route,
 * not the storage: that it sits behind `withAuth` and the module guard, that
 * it does not serve a foreign process, that it accepts `null` as a valid
 * choice (switching off IS a choice) and that it rejects an unknown view
 * instead of writing it into the column.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-016] Plus the framework of view F8
 * (migration 0475).
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest, makeParams } from "./helpers/mock-context";

const executeMock = vi.fn();
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();

vi.mock("@grc/db", () => ({
  db: {
    get execute() {
      return executeMock;
    },
  },
  toRows: (result: unknown) => (Array.isArray(result) ? result : []),
}));

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
}));

vi.mock("drizzle-orm", () => ({
  sql: Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => ({
      strings: [...strings],
      values,
    }),
    { raw: (text: string) => ({ raw: text }) },
  ),
}));

const AUTH_CTX = {
  session: { user: { id: "user-1" } },
  orgId: "org-1",
  userId: "user-1",
};

const PROCESS_ID = "11111111-1111-4111-8111-111111111111";
const URL = `http://localhost/api/v1/processes/${PROCESS_ID}/diagram-overlay/preference`;

function queue(results: unknown[][]): void {
  let call = 0;
  executeMock.mockImplementation(() => {
    const value = results[call] ?? [];
    call += 1;
    return Promise.resolve(value);
  });
}

async function get() {
  const { GET } =
    await import("@/app/api/v1/processes/[id]/diagram-overlay/preference/route");
  return (await GET(makeRequest(URL), {
    params: makeParams({ id: PROCESS_ID }),
  })) as Response;
}

async function put(body: unknown) {
  const { PUT } =
    await import("@/app/api/v1/processes/[id]/diagram-overlay/preference/route");
  return (await PUT(makeRequest(URL, { method: "PUT", body }), {
    params: makeParams({ id: PROCESS_ID }),
  })) as Response;
}

/** The SQL values of the n-th `db.execute` call. */
function valuesOf(call: number): unknown[] {
  const arg = executeMock.mock.calls[call]?.[0] as
    { values?: unknown[] } | undefined;
  return arg?.values ?? [];
}

describe("diagram-overlay/preference", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    withAuthMock.mockResolvedValue(AUTH_CTX);
    requireModuleMock.mockResolvedValue(null);
    executeMock.mockResolvedValue([]);
  });

  it("passes the withAuth response through unchanged", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 401 }));
    expect((await get()).status).toBe(401);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("puts the module guard before every query", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await get()).status).toBe(404);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("answers 404 when the process does not belong to the organisation", async () => {
    queue([[]]);
    const res = await get();
    expect(res.status).toBe(404);
    // Exactly the existence check — no preference of a foreign tenant.
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it("returns `null` when nothing has ever been chosen", async () => {
    queue([[{ id: PROCESS_ID }], []]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { activeView: string | null; frameworkCode: string | null };
    };
    expect(body.data).toEqual({ activeView: null, frameworkCode: null });
    // User-dependent: never into a shared cache.
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("returns the saved choice", async () => {
    queue([
      [{ id: PROCESS_ID }],
      [{ activeView: "privacy", frameworkCode: "iso-27001" }],
    ]);
    const body = (await (await get()).json()) as {
      data: { activeView: string; frameworkCode: string };
    };
    expect(body.data).toEqual({
      activeView: "privacy",
      frameworkCode: "iso-27001",
    });
  });

  it("reads only the row of the calling user", async () => {
    // The policy `user_diagram_preference_org_read` allows org-wide reads;
    // a query without `user_id` would therefore be handed some foreign row,
    // and the user would see a colleague's view choice.
    queue([[{ id: PROCESS_ID }], []]);
    await get();
    expect(valuesOf(1)).toEqual(["org-1", "user-1", "default"]);
  });

  it("rejects an unknown view with 422", async () => {
    queue([[{ id: PROCESS_ID }]]);
    const res = await put({ activeView: "hellsehen" });
    expect(res.status).toBe(422);
    // Nothing written: only the existence check ran.
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it("saves switching off — it is a choice", async () => {
    queue([[{ id: PROCESS_ID }], []]);
    const res = await put({ activeView: null });
    expect(res.status).toBe(200);
    expect(valuesOf(1)).toEqual(["org-1", "user-1", "default", null, null]);
  });

  it("saves view and framework together", async () => {
    queue([[{ id: PROCESS_ID }], []]);
    const res = await put({
      activeView: "compliance",
      frameworkCode: "iso-27001",
    });
    expect(res.status).toBe(200);
    expect(valuesOf(1)).toEqual([
      "org-1",
      "user-1",
      "default",
      "compliance",
      "iso-27001",
    ]);
  });

  it("writes to its own row, not to someone else's", async () => {
    queue([[{ id: PROCESS_ID }], []]);
    await put({ activeView: "compliance" });
    // `user_id` is among the values of the upsert; without it the route
    // would write some arbitrary row against the unique index (org, user, scope).
    expect(valuesOf(1)[1]).toBe("user-1");
  });
});
