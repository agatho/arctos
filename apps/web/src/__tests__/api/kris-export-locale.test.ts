// [OP-497] GET /api/v1/kris/export writes the CSV for a reader: headers,
// alert status, trend and the measurement date in the language of `lang`.
// It used to write camelCase field names, raw enum codes and ISO timestamps.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@grc/db", () => {
  const table = new Proxy({}, { get: () => "col" });
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "from", "leftJoin", "where", "orderBy", "limit"]) {
    chain[m] = () => chain;
  }
  (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve([
      {
        name: "Open critical vulnerabilities",
        linkedRiskName: "Ransomware",
        unit: "count",
        currentValue: "7",
        alertStatus: "yellow",
        trend: "worsening",
        thresholdGreen: "3",
        thresholdYellow: "10",
        thresholdRed: "20",
        lastMeasuredAt: new Date("2026-05-15T12:00:00Z"),
      },
    ]);
  return {
    db: chain,
    kri: table,
    risk: table,
    user: table,
    organization: table,
  };
});

vi.mock("@grc/auth", () => ({ requireModule: async () => undefined }));

vi.mock("@/lib/api", () => ({
  withAuth: async () => ({
    orgId: "22222222-2222-2222-2222-222222222222",
    userId: "33333333-3333-3333-3333-333333333333",
  }),
}));

vi.mock("drizzle-orm", () => ({
  eq: () => ({}),
  and: () => ({}),
  isNull: () => ({}),
  desc: () => ({}),
}));

async function csvFor(lang: "de" | "en"): Promise<string[]> {
  const { GET } = await import("@/app/api/v1/kris/export/route");
  const res = await GET(
    new Request(`http://localhost/api/v1/kris/export?lang=${lang}`),
  );
  expect(res.status).toBe(200);
  return (await res.text()).split("\n");
}

describe("OP-497 KRI export language", () => {
  beforeEach(() => vi.clearAllMocks());

  it("writes German headers, labels and dates for lang=de", async () => {
    const [header, row] = await csvFor("de");
    expect(header).toContain("Aktueller Wert");
    expect(header).toContain("Ampel");
    expect(row).toContain("Gelb");
    expect(row).toContain("Verschlechternd");
    expect(row).toContain("15.05.2026");
  });

  it("writes English headers, labels and dates for lang=en", async () => {
    const [header, row] = await csvFor("en");
    expect(header).toContain("Current value");
    expect(header).toContain("Alert status");
    expect(row).toContain("Yellow");
    expect(row).toContain("Worsening");
    expect(row).toContain("05/15/2026");
    expect(row).not.toContain("yellow");
  });
});
