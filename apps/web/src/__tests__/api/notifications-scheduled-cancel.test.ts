// DELETE /api/v1/notifications/scheduled/:id — cancellation gate.
//
// [Whole-branch review, Important 4] Cancellation used to be gated on
// `email_sent_at IS NULL`, a column nothing writes any more — so the gate
// ALWAYS let a cancellation through, even for a notification whose mail had
// genuinely already gone out. An operator "cancelling" it saw success and
// believed they had stopped a mail that was already in the recipient's
// inbox. The ledger (`email_delivery.status = 'sent'`) is the only thing
// that still knows.

import { describe, it, expect, vi, beforeEach } from "vitest";

const withAuthMock = vi.fn();
const withAuditContextMock = vi.fn();
let existingRow: Record<string, unknown> | undefined;
let updateReturnsRow: Record<string, unknown> | undefined;
const executedTexts: string[] = [];

function isStringChunk(c: unknown): c is { value: string[] } {
  return (
    typeof c === "object" &&
    c !== null &&
    Array.isArray((c as { value?: unknown }).value)
  );
}

function hasQueryChunks(c: unknown): c is { queryChunks: unknown[] } {
  return (
    typeof c === "object" &&
    c !== null &&
    Array.isArray((c as { queryChunks?: unknown }).queryChunks)
  );
}

function textOf(query: { queryChunks?: unknown[] }): string {
  const chunks = query.queryChunks ?? [];
  return chunks
    .map((c) => {
      if (isStringChunk(c)) return c.value.join("");
      if (hasQueryChunks(c)) return textOf(c);
      return "";
    })
    .join("");
}

vi.mock("@grc/db", () => ({
  db: {
    execute: async (query: { queryChunks?: unknown[] }) => {
      executedTexts.push(textOf(query));
      return existingRow ? [existingRow] : [];
    },
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  get withAuditContext() {
    return withAuditContextMock;
  },
}));

const ADMIN_CTX = {
  session: { user: { id: "user-1", email: "admin@example.com" } },
  orgId: "org-1",
  userId: "user-1",
};

function makeParams(id: string) {
  return Promise.resolve({ id });
}

describe("DELETE /api/v1/notifications/scheduled/:id — cancellation gate (Important 4)", () => {
  beforeEach(() => {
    executedTexts.length = 0;
    withAuthMock.mockReset();
    withAuthMock.mockResolvedValue(ADMIN_CTX);
    withAuditContextMock.mockReset();
    existingRow = undefined;
    updateReturnsRow = undefined;
    withAuditContextMock.mockImplementation(
      async (_ctx: unknown, fn: (tx: unknown) => unknown) => {
        const tx = {
          execute: async (query: { queryChunks?: unknown[] }) => {
            executedTexts.push(textOf(query));
            return updateReturnsRow ? [updateReturnsRow] : [];
          },
        };
        return fn(tx);
      },
    );
  });

  it("refuses to cancel a notification whose ledger entry already reached status=sent", async () => {
    existingRow = {
      id: "notif-1",
      scheduled_for: new Date().toISOString(),
      already_sent: true,
    };
    const { DELETE } =
      await import("../../app/api/v1/notifications/scheduled/[id]/route");
    const res = await DELETE(new Request("http://localhost/x"), {
      params: makeParams("notif-1"),
    });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toMatch(/already been sent/);
    // Must not even attempt the UPDATE once already-sent is established.
    expect(withAuditContextMock).not.toHaveBeenCalled();
  });

  it("cancels a notification with no sent ledger entry", async () => {
    existingRow = {
      id: "notif-2",
      scheduled_for: new Date().toISOString(),
      already_sent: false,
    };
    updateReturnsRow = { id: "notif-2" };
    const { DELETE } =
      await import("../../app/api/v1/notifications/scheduled/[id]/route");
    const res = await DELETE(new Request("http://localhost/x"), {
      params: makeParams("notif-2"),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({ id: "notif-2", cancelled: true });
  });

  it("the existence check and the UPDATE both query the ledger, not email_sent_at", async () => {
    existingRow = {
      id: "notif-3",
      scheduled_for: new Date().toISOString(),
      already_sent: false,
    };
    updateReturnsRow = { id: "notif-3" };
    const { DELETE } =
      await import("../../app/api/v1/notifications/scheduled/[id]/route");
    await DELETE(new Request("http://localhost/x"), {
      params: makeParams("notif-3"),
    });
    expect(executedTexts.length).toBeGreaterThanOrEqual(2);
    for (const text of executedTexts) {
      expect(text).not.toContain("email_sent_at");
    }
    expect(executedTexts.some((t) => t.includes("email_delivery"))).toBe(true);
    const updateText = executedTexts.find((t) => t.includes("UPDATE"))!;
    expect(updateText).toContain("email_delivery");
    expect(updateText).toMatch(/NOT EXISTS/);
  });

  it("404s if the UPDATE's guard rejects a row that became sent between the check and the write", async () => {
    // Simulates the race the atomic UPDATE...WHERE NOT EXISTS guard exists
    // to close: the pre-check saw already_sent=false, but the UPDATE itself
    // returns no row (e.g. the ledger settled to 'sent' in between).
    existingRow = {
      id: "notif-4",
      scheduled_for: new Date().toISOString(),
      already_sent: false,
    };
    updateReturnsRow = undefined;
    const { DELETE } =
      await import("../../app/api/v1/notifications/scheduled/[id]/route");
    const res = await DELETE(new Request("http://localhost/x"), {
      params: makeParams("notif-4"),
    });
    expect(res.status).toBe(404);
  });
});
