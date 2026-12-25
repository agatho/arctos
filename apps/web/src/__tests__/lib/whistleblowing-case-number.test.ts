// The whistleblowing intake numbered a case "cases of this organisation this
// year, plus one", read before the transaction, against a constraint unique
// across all organisations. A second organisation's first report, two
// reports arriving together, or a removed case each produced a number that
// was taken -- and the report was lost. These tests pin the replacement:
// highest number in use plus one, read inside the inserting transaction,
// behind a per-organisation lock.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const executed: string[] = [];
const inserted: Array<Record<string, unknown>> = [];
let lastInUse = 0;
let inTransaction = false;

function sqlText(stmt: unknown): string {
  const chunks = (stmt as { queryChunks?: unknown[] }).queryChunks ?? [];
  return chunks
    .map((c) => {
      if (typeof c === "string") return c;
      const v = (c as { value?: unknown }).value;
      if (Array.isArray(v)) return v.join("");
      return `«${String(c)}»`;
    })
    .join("");
}

vi.mock("@grc/db", () => {
  const tx = {
    execute: (stmt: unknown) => {
      expect(inTransaction).toBe(true);
      executed.push(sqlText(stmt));
      return Promise.resolve([{ last: lastInUse }]);
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        inserted.push(v);
        return {
          returning: () => Promise.resolve([{ id: "report-1" }]),
          then: (r: (x: unknown) => void) => r(undefined),
        };
      },
    }),
  };
  return {
    wbReport: { $inferInsert: {} },
    wbCase: {},
    wbAnonymousMailbox: {},
    withOrgReadContext: (_org: string, fn: (db: unknown) => Promise<unknown>) =>
      fn({
        transaction: async (inner: (t: unknown) => Promise<unknown>) => {
          inTransaction = true;
          try {
            return await inner(tx);
          } finally {
            inTransaction = false;
          }
        },
      }),
  };
});
vi.mock("@grc/auth/anonymous-token", () => ({ resolveOrgByCode: vi.fn() }));
vi.mock("@/lib/logger", () => ({ log: { error: vi.fn(), info: vi.fn() } }));

const ORG = "ccc4cc1c-4b09-499c-8420-ebd8da655cd7";
const input = {
  category: "fraud",
  description: "x".repeat(60),
  language: "de",
};

async function record() {
  const { recordWhistleblowingReport } =
    await import("@/lib/whistleblowing-intake");
  return recordWhistleblowingReport(ORG, input as never, "telephone");
}

describe("whistleblowing case number", () => {
  const keyBefore = process.env.WB_ENCRYPTION_KEY;
  beforeEach(() => {
    process.env.WB_ENCRYPTION_KEY = "0f".repeat(32);
    executed.length = 0;
    inserted.length = 0;
    lastInUse = 0;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-03-04T10:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    if (keyBefore === undefined) delete process.env.WB_ENCRYPTION_KEY;
    else process.env.WB_ENCRYPTION_KEY = keyBefore;
  });

  it("starts each organisation's year at 001", async () => {
    const r = await record();
    expect(r.ok && r.caseNumber).toBe("WB-2027-001");
  });

  it("continues after the highest number in use, not after the count", async () => {
    lastInUse = 7;
    const r = await record();
    expect(r.ok && r.caseNumber).toBe("WB-2027-008");
    const caseRow = inserted.find((v) => "caseNumber" in v);
    expect(caseRow?.caseNumber).toBe("WB-2027-008");
  });

  it("goes past 999 without truncating", async () => {
    lastInUse = 999;
    const r = await record();
    expect(r.ok && r.caseNumber).toBe("WB-2027-1000");
  });

  it("takes the organisation's lock first and reads inside the transaction", async () => {
    await record();
    expect(executed).toHaveLength(2);
    expect(executed[0]).toContain("pg_advisory_xact_lock");
    expect(executed[1]).toContain("MAX(");
    expect(executed[1]).toContain("org_id =");
    // Not the old count over created_at.
    expect(executed.join("\n")).not.toMatch(/COUNT\(\*\)/i);
  });
});
