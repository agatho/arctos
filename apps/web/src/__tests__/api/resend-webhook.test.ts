import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";

// `updates` records every `db.execute(sql...)` call the route makes — these
// are now calls to the migration-0483 SECURITY DEFINER functions
// (`mail_webhook_settle_delivered/_bounced/_complained`), not
// `db.update(emailDelivery)`. See the route's file-header comment for why: a
// bare `db.update` under `grc_app`'s org-scoped RLS policy matches ZERO rows
// for a cross-tenant lookup by provider_message_id — the defect this test
// suite exists to catch (whole-branch review, Critical 1).
const updates: { fnName: string; params: unknown[] }[] = [];
const inserts: unknown[] = [];

// drizzle-orm's `sql` tag builds `queryChunks`: literal text arrives as a
// `StringChunk` (`{ value: string[] }`), each interpolated value arrives as a
// bare, unwrapped value at its position in the array. Reconstructing the
// literal text (and picking out the interpolated params alongside it) is
// enough to assert WHICH SECURITY DEFINER function the route called, and
// with what arguments, without needing a real database.
function isStringChunk(c: unknown): c is { value: string[] } {
  return (
    typeof c === "object" &&
    c !== null &&
    Array.isArray((c as { value?: unknown }).value)
  );
}

// The route is now wrapped in `withErrorHandler` (api-wrapper.ts), which
// imports `PaginationError` from `@/lib/api` — a module that, unmocked,
// calls `NextAuth(authConfig)` at import time and drags in `next-auth`,
// which fails to resolve `next/server` under Vitest. This route neither
// authenticates nor paginates (see file header — a provider can't log in),
// so a bare stub is enough to keep the import graph inert; every route test
// that touches `@/lib/api` transitively does the same (e.g.
// `auth-switch-org.test.ts`).
vi.mock("@/auth", () => ({ auth: vi.fn() }));

vi.mock("@grc/db", () => ({
  db: {
    execute: async (query: { queryChunks?: unknown[] }) => {
      const chunks = query.queryChunks ?? [];
      const text = chunks
        .map((c) => (isStringChunk(c) ? c.value.join("") : ""))
        .join("");
      const params = chunks.filter((c) => !isStringChunk(c));
      const fnMatch = /mail_webhook_settle_\w+/.exec(text);
      updates.push({ fnName: fnMatch?.[0] ?? "", params });
      return [];
    },
    insert: () => ({
      values: (v: unknown) => ({
        onConflictDoNothing: async () => {
          inserts.push(v);
        },
      }),
    }),
  },
  emailSuppression: {},
}));

// Deliberately low-entropy: base64 of 32 repeated `a` bytes, not a random
// key. Signature verification only needs *a* secret to HMAC against, not a
// realistic-looking one — and a fixture obviously fake at a glance can't be
// mistaken for a leaked credential by a scanner or a reviewer.
const SECRET = "whsec_YWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWE=";

function sign(id: string, timestamp: string, body: string, secret: string) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const sig = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64");
  return `v1,${sig}`;
}

function signedRequest(
  body: string,
  secret: string,
  overrideSig?: string,
  timestamp: string = String(Math.floor(Date.now() / 1000)),
) {
  const id = "msg_1";
  const signature = overrideSig ?? sign(id, timestamp, body, secret);
  return new Request("http://localhost/api/v1/webhooks/resend", {
    method: "POST",
    body,
    headers: {
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": signature,
    },
  });
}

describe("POST /api/v1/webhooks/resend", () => {
  beforeEach(() => {
    updates.length = 0;
    inserts.length = 0;
    process.env.RESEND_WEBHOOK_SECRET = SECRET;
    vi.resetModules();
  });

  it("rejects an unsigned request with 401 and touches nothing", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const res = await POST(
      new Request("http://localhost/api/v1/webhooks/resend", {
        method: "POST",
        body: JSON.stringify({
          type: "email.delivered",
          data: { email_id: "x" },
        }),
      }),
    );
    expect(res.status).toBe(401);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it("rejects an invalid signature with 401 and touches nothing", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "x" },
    });
    const res = await POST(
      signedRequest(body, SECRET, "v1,not-the-right-signature"),
    );
    expect(res.status).toBe(401);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });

  // A correctly signed but stale request is a replay. The signature alone
  // does not protect against this — only the timestamp does.
  it("rejects a correctly signed but stale (replayed) request with 401 and touches nothing", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "x" },
    });
    const staleTimestamp = "1700000000"; // years old relative to any real run
    const res = await POST(
      signedRequest(body, SECRET, undefined, staleTimestamp),
    );
    expect(res.status).toBe(401);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it("rejects when no secret is configured, rather than accepting anything", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const res = await POST(
      new Request("http://localhost/api/v1/webhooks/resend", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(res.status).toBe(503);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it("rejects malformed JSON with 400 once a valid signature is present", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = "{not json";
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(400);
  });

  it("rejects a payload that fails Zod validation with 400", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({ data: {} }); // missing required `type`
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(400);
  });

  it("stamps delivered_at on email.delivered", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({
      type: "email.delivered",
      data: { email_id: "msg-abc" },
    });
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(200);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      fnName: "mail_webhook_settle_delivered",
      params: ["msg-abc"],
    });
    expect(inserts).toEqual([]);
  });

  it("suppresses the address on a hard bounce", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({
      type: "email.bounced",
      data: {
        email_id: "msg-abc",
        to: ["dead@example.com"],
        bounce: { type: "hard" },
      },
    });
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(200);
    expect(updates[0]).toMatchObject({
      fnName: "mail_webhook_settle_bounced",
      params: ["msg-abc", "hard"],
    });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({
      address: "dead@example.com",
      reason: "hard_bounce",
    });
  });

  it("does NOT suppress the address on a soft bounce", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({
      type: "email.bounced",
      data: {
        email_id: "msg-abc",
        to: ["temporarily-full@example.com"],
        bounce: { type: "soft" },
      },
    });
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(200);
    expect(updates[0]).toMatchObject({
      fnName: "mail_webhook_settle_bounced",
      params: ["msg-abc", "soft"],
    });
    expect(inserts).toEqual([]);
  });

  it("suppresses the address on a complaint", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({
      type: "email.complained",
      data: { email_id: "msg-abc", to: "annoyed@example.com" },
    });
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(200);
    expect(updates[0]).toMatchObject({
      fnName: "mail_webhook_settle_complained",
      params: ["msg-abc"],
    });
    expect(inserts[0]).toMatchObject({
      address: "annoyed@example.com",
      reason: "complaint",
    });
  });

  it("acknowledges an unhandled event type without touching the ledger", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({
      type: "email.delivery_delayed",
      data: { email_id: "msg-abc" },
    });
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(200);
    expect(updates).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it("acknowledges an event with no email_id without touching the ledger", async () => {
    const { POST } = await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({ type: "email.delivered", data: {} });
    const res = await POST(signedRequest(body, SECRET));
    expect(res.status).toBe(200);
    expect(updates).toEqual([]);
  });
});

// Whole-branch review, Critical 1: the mocked-`@grc/db` suite above passed
// even when the route issued a bare `db.update(emailDelivery).where(eq(
// emailDelivery.providerMessageId, ...))` — a statement that, under the real
// `grc_app` role and migration 0481's FORCE'd `email_delivery_org_isolation`
// policy, matches ZERO rows for every event (no `app.current_org_id` can
// equal every tenant's org at once), so `delivered_at`/`bounced_at`/
// `complained_at` were never written in production. Nothing here executed
// real SQL, so it never failed loudly — it silently updated nothing.
//
// These checks read the actual shipped source (route + migration) instead of
// relying on the mock, so a regression back to a bare cross-tenant
// `db.update` — or a migration that stops granting the functions it needs —
// fails even if a future mock happened to accept it.
describe("cross-tenant write path (whole-branch review, Critical 1)", () => {
  const routeSrc = readFileSync(
    join(
      __dirname,
      "..",
      "..",
      "app",
      "api",
      "v1",
      "webhooks",
      "resend",
      "route.ts",
    ),
    "utf-8",
  );

  it("never issues a bare db.update(emailDelivery, ...) — RLS would silently drop every row", () => {
    expect(routeSrc).not.toMatch(/db\s*\.\s*update\s*\(\s*emailDelivery/);
  });

  it("settles email_delivery through the migration-0483 SECURITY DEFINER functions", () => {
    for (const fn of [
      "mail_webhook_settle_delivered",
      "mail_webhook_settle_bounced",
      "mail_webhook_settle_complained",
    ]) {
      expect(routeSrc).toContain(fn);
    }
  });

  it("migration 0483 grants exactly what the route needs, to grc_app, and nothing wider", () => {
    const migrationSql = readFileSync(
      join(
        __dirname,
        "..",
        "..",
        "..",
        "..",
        "..",
        "packages",
        "db",
        "drizzle",
        "0483_op283_webhook_grants.sql",
      ),
      "utf-8",
    );
    // The suppression insert (§CRITICAL-1b): grant + policy, not just one.
    expect(migrationSql).toMatch(
      /GRANT INSERT ON public\.email_suppression TO grc_app/,
    );
    expect(migrationSql).toMatch(
      /CREATE POLICY email_suppression_insert\s+ON email_suppression FOR INSERT/,
    );
    // The three settlers (§CRITICAL-1a): SECURITY DEFINER, narrow EXECUTE.
    for (const fn of [
      "mail_webhook_settle_delivered",
      "mail_webhook_settle_bounced",
      "mail_webhook_settle_complained",
    ]) {
      expect(migrationSql).toContain(`public.${fn}`);
    }
    expect(migrationSql).toMatch(/SECURITY DEFINER/);
    expect(migrationSql).toMatch(/REVOKE ALL ON FUNCTION %s FROM PUBLIC/);
    // It must not touch email_delivery_org_isolation itself — see report.
    expect(migrationSql).not.toMatch(
      /DROP POLICY.*email_delivery_org_isolation/,
    );
    expect(migrationSql).not.toMatch(
      /CREATE POLICY.*email_delivery_org_isolation/,
    );
  });
});

describe("verifySignature", () => {
  it("does not throw on a signature of a different length than expected", async () => {
    const { verifySignature } =
      await import("../../app/api/v1/webhooks/resend/route");
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": "1700000000",
      "svix-signature": "v1,short",
    });
    expect(() => verifySignature("{}", headers, SECRET)).not.toThrow();
    expect(verifySignature("{}", headers, SECRET)).toBe(false);
  });

  it("accepts a correctly signed, fresh body", async () => {
    const { verifySignature } =
      await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({ type: "email.delivered", data: {} });
    const timestampSeconds = 1700000000;
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": String(timestampSeconds),
      "svix-signature": sign("msg_1", String(timestampSeconds), body, SECRET),
    });
    // `now` pinned next to the signed timestamp — the point of this test is
    // signature acceptance, not freshness, so it must not depend on wall time.
    expect(
      verifySignature(body, headers, SECRET, timestampSeconds * 1000),
    ).toBe(true);
  });

  it("rejects when required signature headers are missing", async () => {
    const { verifySignature } =
      await import("../../app/api/v1/webhooks/resend/route");
    expect(verifySignature("{}", new Headers(), SECRET)).toBe(false);
  });

  it("rejects a correctly signed body whose timestamp is too old", async () => {
    const { verifySignature } =
      await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({ type: "email.delivered", data: {} });
    const timestampSeconds = 1700000000;
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": String(timestampSeconds),
      "svix-signature": sign("msg_1", String(timestampSeconds), body, SECRET),
    });
    const sixMinutesLaterMs = timestampSeconds * 1000 + 6 * 60 * 1000;
    expect(verifySignature(body, headers, SECRET, sixMinutesLaterMs)).toBe(
      false,
    );
  });

  it("rejects a correctly signed body whose timestamp is too far in the future", async () => {
    const { verifySignature } =
      await import("../../app/api/v1/webhooks/resend/route");
    const body = JSON.stringify({ type: "email.delivered", data: {} });
    const timestampSeconds = 1700000000;
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": String(timestampSeconds),
      "svix-signature": sign("msg_1", String(timestampSeconds), body, SECRET),
    });
    const sixMinutesEarlierMs = timestampSeconds * 1000 - 6 * 60 * 1000;
    expect(verifySignature(body, headers, SECRET, sixMinutesEarlierMs)).toBe(
      false,
    );
  });
});

describe("isFreshTimestamp", () => {
  it("accepts a timestamp within the 5 minute tolerance", async () => {
    const { isFreshTimestamp } =
      await import("../../app/api/v1/webhooks/resend/route");
    const nowMs = 1700000000_000;
    expect(isFreshTimestamp("1700000000", nowMs)).toBe(true);
    expect(isFreshTimestamp(String(1700000000 - 299), nowMs)).toBe(true);
    expect(isFreshTimestamp(String(1700000000 + 299), nowMs)).toBe(true);
  });

  it("rejects a timestamp outside the 5 minute tolerance in either direction", async () => {
    const { isFreshTimestamp } =
      await import("../../app/api/v1/webhooks/resend/route");
    const nowMs = 1700000000_000;
    expect(isFreshTimestamp(String(1700000000 - 301), nowMs)).toBe(false);
    expect(isFreshTimestamp(String(1700000000 + 301), nowMs)).toBe(false);
  });

  it("rejects a non-numeric timestamp instead of throwing", async () => {
    const { isFreshTimestamp } =
      await import("../../app/api/v1/webhooks/resend/route");
    expect(() => isFreshTimestamp("not-a-number")).not.toThrow();
    expect(isFreshTimestamp("not-a-number")).toBe(false);
  });
});
