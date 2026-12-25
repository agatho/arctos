// [OP-516] POST /api/v1/dpms/breaches/:id/dpa-notify used to set the status
// "notifying_dpa" / "notifying_individuals" from any status — a closed breach
// went back to notifying. It now follows BREACH_STATUS_TRANSITIONS: a move
// the table does not allow is refused with 409 and a detailCode, a further
// notification in the same status is recorded without a status change.

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  makeMockDb,
  makeParams,
  makeRequest,
  type MockDb,
  chainable,
} from "./helpers/mock-context";

let mockDb: MockDb;
let withAuthMock: ReturnType<typeof vi.fn>;
let withAuditCtxMock: ReturnType<typeof vi.fn>;
let requireModuleMock: ReturnType<typeof vi.fn>;

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  dataBreach: { id: "x", orgId: "x", deletedAt: "x", status: "x" },
  dataBreachNotification: { id: "x", orgId: "x", dataBreachId: "x" },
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
  get withAuditContext() {
    return withAuditCtxMock;
  },
  // api-wrapper imports PaginationError; mock must export it for instanceof check.
  PaginationError: class PaginationError extends Error {},
}));

function breach(status: string) {
  return {
    id: "b-1",
    orgId: "o1",
    status,
    dpaNotifiedAt: null,
    individualsNotifiedAt: null,
  };
}

async function post(recipientType: string) {
  const { POST } =
    await import("../../app/api/v1/dpms/breaches/[id]/dpa-notify/route");
  return POST(
    makeRequest("http://localhost/api/v1/dpms/breaches/b-1/dpa-notify", {
      method: "POST",
      body: { recipientType },
    }),
    { params: makeParams({ id: "b-1" }) },
  );
}

describe("POST /api/v1/dpms/breaches/:id/dpa-notify", () => {
  beforeEach(() => {
    mockDb = makeMockDb();
    withAuthMock = vi.fn().mockResolvedValue({
      session: { user: { id: "u1" } },
      orgId: "o1",
      userId: "u1",
    });
    withAuditCtxMock = vi.fn(async (_ctx, fn: (tx: MockDb) => unknown) =>
      fn(mockDb),
    );
    requireModuleMock = vi.fn().mockResolvedValue(undefined);
  });

  it.each([
    ["closed", "dpa"],
    ["remediation", "dpa"],
    ["detected", "dpa"],
    ["assessing", "individual"],
    ["closed", "individual"],
  ])(
    "refuses a %s breach a %s notification with 409 and writes nothing",
    async (status, recipientType) => {
      mockDb.select.mockReturnValueOnce(chainable([breach(status)]));
      const res = await post(recipientType);
      expect(res.status).toBe(409);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.detailCode).toBe("breach_notification_status");
      expect(body.currentStatus).toBe(status);
      expect(mockDb.insert).not.toHaveBeenCalled();
      expect(mockDb.update).not.toHaveBeenCalled();
    },
  );

  it("records a DPA notification on an assessed breach and moves it on", async () => {
    mockDb.select.mockReturnValueOnce(chainable([breach("assessing")]));
    mockDb.insert.mockReturnValueOnce(chainable([{ id: "n-1" }]));
    const res = await post("dpa");
    expect(res.status).toBe(201);
    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    expect(mockDb.update).toHaveBeenCalledTimes(1);
  });

  it("records a further DPA notification while the breach is notifying the DPA", async () => {
    mockDb.select.mockReturnValueOnce(chainable([breach("notifying_dpa")]));
    mockDb.insert.mockReturnValueOnce(chainable([{ id: "n-2" }]));
    const res = await post("dpa");
    expect(res.status).toBe(201);
  });

  it("records a processor notification in any status without a status change", async () => {
    mockDb.select.mockReturnValueOnce(chainable([breach("remediation")]));
    mockDb.insert.mockReturnValueOnce(chainable([{ id: "n-3" }]));
    const res = await post("processor");
    expect(res.status).toBe(201);
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});
