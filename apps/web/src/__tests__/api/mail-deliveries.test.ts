// Tests for the mail delivery admin API (OP-281):
//   GET  /api/v1/notifications/deliveries
//   POST /api/v1/notifications/deliveries/:id/retry
//   POST /api/v1/notifications/deliveries/:id/cancel

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  makeMockDb,
  type MockDb,
  chainable,
  makeRequest,
  makeParams,
} from "./helpers/mock-context";

let mockDb: MockDb;
const withAuthMock = vi.fn();

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  emailDelivery: {
    id: "id",
    orgId: "org_id",
    status: "status",
    priority: "priority",
    templateKey: "template_key",
    createdAt: "created_at",
    toAddress: "to_address",
    attemptCount: "attempt_count",
    nextAttemptAt: "next_attempt_at",
    providerMessageId: "provider_message_id",
    failureReason: "failure_reason",
    deliveredAt: "delivered_at",
    bouncedAt: "bounced_at",
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  paginate: (req: Request) => ({
    page: 1,
    limit: 50,
    offset: 0,
    searchParams: new URL(req.url).searchParams,
  }),
  paginatedResponse: (
    data: unknown,
    total: number,
    page: number,
    limit: number,
  ) =>
    Response.json({ data, pagination: { page, limit, total, totalPages: 1 } }),
  // api-wrapper imports PaginationError; mock must export it for instanceof check.
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("drizzle-orm", () => ({
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  and: (...a: unknown[]) => ({ op: "and", a }),
  desc: (a: unknown) => ({ op: "desc", a }),
  gte: (...a: unknown[]) => ({ op: "gte", a }),
  lte: (...a: unknown[]) => ({ op: "lte", a }),
  count: () => ({ op: "count" }),
}));

const ADMIN_CTX = {
  session: { user: { id: "user-1", email: "admin@example.com" } },
  orgId: "org-1",
  userId: "user-1",
};

const DELIVERY_ID = "d290f1ee-6c54-4b01-90e6-d701748f0851";

describe("GET /api/v1/notifications/deliveries", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    withAuthMock.mockReset();
  });

  it("returns 401 without a session", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const { GET } =
      await import("../../app/api/v1/notifications/deliveries/route");
    const res = await GET(
      makeRequest("http://localhost/api/v1/notifications/deliveries"),
    );
    expect(res.status).toBe(401);
    expect(withAuthMock).toHaveBeenCalledWith("admin");
  });

  it("returns 403 for a non-admin role", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    const { GET } =
      await import("../../app/api/v1/notifications/deliveries/route");
    const res = await GET(
      makeRequest("http://localhost/api/v1/notifications/deliveries"),
    );
    expect(res.status).toBe(403);
  });

  it("accepts ?status=failed&priority=10", async () => {
    withAuthMock.mockResolvedValue(ADMIN_CTX);
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: DELIVERY_ID, status: "failed" }]))
      .mockReturnValueOnce(chainable([{ value: 1 }]));
    const { GET } =
      await import("../../app/api/v1/notifications/deliveries/route");
    const res = await GET(
      makeRequest(
        "http://localhost/api/v1/notifications/deliveries?status=failed&priority=10",
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([{ id: DELIVERY_ID, status: "failed" }]);
  });

  it("rejects ?status=nonsense with 400 (Zod)", async () => {
    withAuthMock.mockResolvedValue(ADMIN_CTX);
    const { GET } =
      await import("../../app/api/v1/notifications/deliveries/route");
    const res = await GET(
      makeRequest(
        "http://localhost/api/v1/notifications/deliveries?status=nonsense",
      ),
    );
    expect(res.status).toBe(400);
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/notifications/deliveries/:id/retry", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    withAuthMock.mockReset();
  });

  it("returns 401 without a session", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const { POST } =
      await import("../../app/api/v1/notifications/deliveries/[id]/retry/route");
    const res = await POST(
      makeRequest(
        `http://localhost/api/v1/notifications/deliveries/${DELIVERY_ID}/retry`,
        { method: "POST" },
      ),
      { params: makeParams({ id: DELIVERY_ID }) },
    );
    expect(res.status).toBe(401);
  });

  it("sets status back to queued, leaves attemptCount unchanged, clears failureReason", async () => {
    withAuthMock.mockResolvedValue(ADMIN_CTX);
    const updateChain = chainable([
      {
        id: DELIVERY_ID,
        status: "queued",
        attemptCount: 3,
        failureReason: null,
      },
    ]);
    mockDb.update.mockReturnValueOnce(updateChain);
    const { POST } =
      await import("../../app/api/v1/notifications/deliveries/[id]/retry/route");
    const res = await POST(
      makeRequest(
        `http://localhost/api/v1/notifications/deliveries/${DELIVERY_ID}/retry`,
        { method: "POST" },
      ),
      { params: makeParams({ id: DELIVERY_ID }) },
    );
    expect(res.status).toBe(200);

    // Inspect the exact patch the route sent to the DB.
    const setArgs = (updateChain.set as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as Record<string, unknown>;
    expect(setArgs.status).toBe("queued");
    expect(setArgs.failureReason).toBeNull();
    // attemptCount is deliberately NOT part of the patch — the history stays honest.
    expect(setArgs).not.toHaveProperty("attemptCount");

    const body = await res.json();
    expect(body.data.attemptCount).toBe(3);
  });
});

describe("POST /api/v1/notifications/deliveries/:id/cancel", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    withAuthMock.mockReset();
  });

  it("returns 401 without a session", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const { POST } =
      await import("../../app/api/v1/notifications/deliveries/[id]/cancel/route");
    const res = await POST(
      makeRequest(
        `http://localhost/api/v1/notifications/deliveries/${DELIVERY_ID}/cancel`,
        { method: "POST" },
      ),
      { params: makeParams({ id: DELIVERY_ID }) },
    );
    expect(res.status).toBe(401);
  });

  it("sets status: failed with failureReason: cancelled_by_admin", async () => {
    withAuthMock.mockResolvedValue(ADMIN_CTX);
    const updateChain = chainable([
      {
        id: DELIVERY_ID,
        status: "failed",
        failureReason: "cancelled_by_admin",
      },
    ]);
    mockDb.update.mockReturnValueOnce(updateChain);
    const { POST } =
      await import("../../app/api/v1/notifications/deliveries/[id]/cancel/route");
    const res = await POST(
      makeRequest(
        `http://localhost/api/v1/notifications/deliveries/${DELIVERY_ID}/cancel`,
        { method: "POST" },
      ),
      { params: makeParams({ id: DELIVERY_ID }) },
    );
    expect(res.status).toBe(200);

    const setArgs = (updateChain.set as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as Record<string, unknown>;
    expect(setArgs.status).toBe("failed");
    expect(setArgs.failureReason).toBe("cancelled_by_admin");

    const body = await res.json();
    expect(body.data.status).toBe("failed");
    expect(body.data.failureReason).toBe("cancelled_by_admin");
  });
});
