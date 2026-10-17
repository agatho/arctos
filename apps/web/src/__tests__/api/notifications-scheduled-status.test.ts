// GET /api/v1/notifications/scheduled — status derivation.
//
// [Whole-branch review, Important 4] `status=pending`/`status=sent` used to
// be derived from `notification.email_sent_at`, a column nothing writes any
// more (this branch's ledger, `email_delivery`, replaced it). That made
// `status=sent` PERMANENTLY EMPTY and `status=pending` PERMANENTLY FULL.
//
// These tests read the actual generated SQL text (drizzle-orm's real `sql`
// tag, not a mock of it) to prove the filter now queries `email_delivery`
// and no longer references `email_sent_at` at all.

import { describe, it, expect, vi, beforeEach } from "vitest";

const withAuthMock = vi.fn();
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

// drizzle-orm does NOT flatten a `sql` fragment interpolated into another
// `sql` template (e.g. `sql\`WHERE x = 1 ${condition}\`` where `condition`
// is itself a `sql\`...\`` value) — the nested SQL object sits as its own
// entry in `queryChunks`. Reconstructing the full literal text therefore
// requires recursing into any chunk that itself carries `queryChunks`, not
// just the top-level `StringChunk`s.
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
      const text = textOf(query);
      executedTexts.push(text);
      if (text.includes("count(*)")) return [{ total: 0 }];
      return [];
    },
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
}));

const ADMIN_CTX = {
  session: { user: { id: "user-1", email: "admin@example.com" } },
  orgId: "org-1",
  userId: "user-1",
};

describe("GET /api/v1/notifications/scheduled — status derivation (Important 4)", () => {
  beforeEach(() => {
    executedTexts.length = 0;
    withAuthMock.mockReset();
    withAuthMock.mockResolvedValue(ADMIN_CTX);
  });

  it("derives status=pending from the email_delivery ledger, not email_sent_at", async () => {
    const { GET } =
      await import("../../app/api/v1/notifications/scheduled/route");
    const res = await GET(
      new Request(
        "http://localhost/api/v1/notifications/scheduled?status=pending",
      ),
    );
    expect(res.status).toBe(200);
    const itemsQuery = executedTexts[0]!;
    expect(itemsQuery).toContain("email_delivery");
    expect(itemsQuery).toMatch(/NOT EXISTS/);
    expect(itemsQuery).not.toContain("email_sent_at");
  });

  it("derives status=sent from the email_delivery ledger, not email_sent_at", async () => {
    const { GET } =
      await import("../../app/api/v1/notifications/scheduled/route");
    const res = await GET(
      new Request(
        "http://localhost/api/v1/notifications/scheduled?status=sent",
      ),
    );
    expect(res.status).toBe(200);
    const itemsQuery = executedTexts[0]!;
    expect(itemsQuery).toContain("email_delivery");
    expect(itemsQuery).toContain("EXISTS");
    expect(itemsQuery).not.toContain("NOT EXISTS");
    expect(itemsQuery).not.toContain("email_sent_at");
  });

  it("without a status filter, queries no email_sent_at either", async () => {
    const { GET } =
      await import("../../app/api/v1/notifications/scheduled/route");
    const res = await GET(
      new Request("http://localhost/api/v1/notifications/scheduled"),
    );
    expect(res.status).toBe(200);
    expect(executedTexts[0]).not.toContain("email_sent_at");
  });
});
