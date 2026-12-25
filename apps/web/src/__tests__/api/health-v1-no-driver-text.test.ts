// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079, class OP-174]
//
// On failure, `GET /api/v1/health` wrote
//
//     error: err instanceof Error ? err.message.slice(0, 200) : "unknown"
//
// directly beneath a header comment that promises: "No business data is exposed.
// Payload kept minimal to prevent info leaks to unauthenticated callers."
// The endpoint is on the allowlist in `middleware.ts`, so it is reachable
// unauthenticated, and the text that ended up there came from the database
// driver: role name, host, port, database name.
//
// The sister endpoint `/api/health` has always done the same thing right
// (`catch { dbOk = false; }`) — the proof that the message is not needed
// for the purpose of a probe.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeMockDb, type MockDb } from "./helpers/mock-context";

let mockDb: MockDb;

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
}));

vi.mock("drizzle-orm", () => ({
  sql: (strings: TemplateStringsArray) => strings.raw.join(""),
}));

vi.mock("@/lib/logger", () => {
  const noop = vi.fn();
  return {
    log: {
      withContext: () => ({ error: noop, warn: noop, info: noop }),
      error: noop,
      warn: noop,
      info: noop,
    },
  };
});

describe("[OP-079] GET /api/v1/health reveals no driver text", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
  });

  it("returns 200 healthy when the database answers", async () => {
    mockDb.execute.mockResolvedValue([{ "?column?": 1 }]);
    const { GET } = await import("../../app/api/v1/health/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("healthy");
  });

  it("returns 503 degraded — without role, host, port or database name", async () => {
    // Two real messages from this repository's `postgres` driver.
    mockDb.execute.mockRejectedValue(
      new Error(
        'password authentication failed for user "grc_app" (connect ECONNREFUSED 127.0.0.1:5432, database "grc_v4c")',
      ),
    );
    const { GET } = await import("../../app/api/v1/health/route");
    const res = await GET();
    expect(res.status).toBe(503);
    const raw = await res.text();
    expect(raw).not.toContain("grc_app");
    expect(raw).not.toContain("127.0.0.1");
    expect(raw).not.toContain("grc_v4c");
    expect(raw).not.toContain("password authentication failed");
    const body = JSON.parse(raw) as { status: string; reason: string };
    expect(body.status).toBe("degraded");
    // A monitor needs a machine-readable reason, not prose.
    expect(body.reason).toBe("database_unreachable");
  });
});
