// notify-org-context.test.ts — [ARCTOS-FULL-2026-08-31 · OP-169]
//
// The finding: `insertNotification` wrote without an organisation context.
// Under the policy `notification_org_isolation`
// (`org_id = current_setting('app.current_org_id')`) this INSERT is not
// allowed; measured as
// `new row violates row-level security policy for table "notification"`,
// as soon as the connection runs via the production-like role `grc_app`.
// 41 of the 44 cron jobs set no context — until now they only wrote
// successfully because the worker role carries BYPASSRLS.
//
// WHY THIS TEST RUNS WITHOUT A DATABASE: the database test
// `job-runtime.db.test.ts` covers the same case — but only if the
// environment sets `APP_DATABASE_URL`. That is exactly how the finding
// slipped past before. A gate that only fires under an unstated condition
// is not a gate. This test therefore holds the assertion unconditionally:
// it checks from the call pattern THAT the context is set, and needs
// neither a role nor a server for that.

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Recording of the database calls ───────────────────────────────────
type Recorded = { kind: "execute"; text: string } | { kind: "insert" };

const recorded: Recorded[] = [];
let transactionOpened = 0;

function makeInsertChain() {
  return {
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            recorded.push({ kind: "insert" });
            return [{ id: "written" }];
          },
        }),
      }),
    }),
  };
}

const tx = {
  ...makeInsertChain(),
  execute: async (q: unknown) => {
    // Drizzle's `sql` template carries the fragments in `queryChunks`; for
    // the assertion the serialised form is enough.
    recorded.push({ kind: "execute", text: JSON.stringify(q) });
    return [];
  },
};

const db = {
  ...makeInsertChain(),
  transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
    transactionOpened++;
    return fn(tx);
  },
};

vi.mock("@grc/db", () => ({
  db,
  notification: {
    orgId: { name: "org_id" },
    dedupeKey: { name: "dedupe_key" },
    id: { name: "id" },
  },
}));

vi.mock("@grc/email", () => ({
  isEmailTemplateKey: () => true,
}));

vi.mock("../../src/lib/job-runtime", () => ({
  reportJobError: () => {},
}));

const ORG = "22222222-2222-4222-8222-222222222222";
const USER = "11111111-1111-4111-8111-111111111111";

async function insertNotification() {
  return (await import("../../src/lib/notify")).insertNotification;
}

beforeEach(() => {
  recorded.length = 0;
  transactionOpened = 0;
});

describe("insertNotification sets the organisation context (OP-169)", () => {
  it("opens a transaction and sets app.current_org_id before the INSERT", async () => {
    const insert = await insertNotification();

    const written = await insert(
      {
        userId: USER,
        orgId: ORG,
        type: "deadline_approaching",
        title: "Kontextprobe",
        channel: "in_app",
      } as never,
      { job: "test" },
    );

    expect(written).toBe(true);
    expect(transactionOpened).toBe(1);

    // The order is the assertion: first the context, then the write.
    expect(recorded.map((r) => r.kind)).toEqual(["execute", "insert"]);

    const setContext = recorded[0];
    expect(setContext.kind).toBe("execute");
    if (setContext.kind !== "execute") throw new Error("unexpected");
    expect(setContext.text).toContain("app.current_org_id");
    expect(setContext.text).toContain(ORG);
  });

  it("leaves a passed-in transaction untouched — there the caller holds the context", async () => {
    const insert = await insertNotification();

    const callerTx = makeInsertChain();

    const written = await insert(
      {
        userId: USER,
        orgId: ORG,
        type: "escalation",
        title: "Kontextprobe mit eigener Transaktion",
        channel: "in_app",
      } as never,
      { job: "test", tx: callerTx as never },
    );

    expect(written).toBe(true);
    // No transaction frame of its own, no set_config: a `SET LOCAL` from
    // here would overwrite the caller's context for the rest of THEIR
    // transaction.
    expect(transactionOpened).toBe(0);
    // It does write — just on the caller's transaction and without a
    // `set_config` from here.
    expect(recorded.map((r) => r.kind)).toEqual(["insert"]);
  });

  it("without org_id no context is guessed", async () => {
    const insert = await insertNotification();

    await insert(
      {
        userId: USER,
        type: "escalation",
        title: "Ohne Organisation",
        channel: "in_app",
      } as never,
      { job: "test" },
    );

    expect(transactionOpened).toBe(0);
    expect(recorded.filter((r) => r.kind === "execute")).toEqual([]);
  });
});
