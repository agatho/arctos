// [OP-506] POST /api/v1/risk-quantification/export wrote every board PDF in
// German unless the body said otherwise. It now follows the output-language
// rule: `language` in the body, then `lang`, then the user's stored language,
// then the organisation's, then German.

import { describe, it, expect, vi, beforeEach } from "vitest";

const results: unknown[][] = [];

vi.mock("@grc/db", () => {
  const table = new Proxy({}, { get: () => "col" });
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "from", "where", "limit"]) {
    chain[m] = () => chain;
  }
  (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve(results.shift() ?? []);
  return {
    db: chain,
    riskExecutiveSummary: table,
    user: table,
    organization: table,
  };
});

vi.mock("@grc/auth", () => ({ requireModule: async () => null }));

vi.mock("@/lib/api", () => ({
  withAuth: async () => ({
    orgId: "22222222-2222-2222-2222-222222222222",
    userId: "33333333-3333-3333-3333-333333333333",
  }),
}));

vi.mock("drizzle-orm", () => ({ eq: () => ({}), and: () => ({}) }));

const rendered: Array<{ sections: Array<{ kind: string; text?: string }> }> =
  [];
vi.mock("@grc/reporting", () => ({
  renderReportDocumentPdf: async (doc: {
    sections: Array<{ kind: string; text?: string }>;
  }) => {
    rendered.push(doc);
    return Buffer.from("%PDF-1.4 test");
  },
}));

const SUMMARY = {
  id: "44444444-4444-4444-8444-444444444444",
  title: "Board Q3",
  periodLabel: "Q3 2026",
  executiveSummary: "Stable",
  topRisks: [],
  recommendations: [],
  keyMetrics: {},
};

async function exportWith(body: Record<string, unknown>, query = "") {
  const { POST } =
    await import("@/app/api/v1/risk-quantification/export/route");
  const res = await POST(
    new Request(`http://localhost/api/v1/risk-quantification/export${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ summaryId: SUMMARY.id, format: "pdf", ...body }),
    }),
  );
  expect(res.status).toBe(200);
  return rendered.at(-1)!.sections;
}

const heading = (s: Array<{ kind: string; text?: string }>) =>
  s.filter((x) => x.kind === "heading").map((x) => x.text);

describe("OP-506 board export language", () => {
  beforeEach(() => {
    results.length = 0;
    rendered.length = 0;
  });

  it("uses the language of the body", async () => {
    results.push([SUMMARY]);
    expect(heading(await exportWith({ language: "en" }))).toContain(
      "Executive summary",
    );
  });

  it("uses lang of the request without a body language", async () => {
    results.push([SUMMARY]);
    expect(heading(await exportWith({}, "?lang=en"))).toContain(
      "Executive summary",
    );
  });

  it("falls back to the user's stored language, not to German", async () => {
    results.push([SUMMARY], [{ language: "en" }]);
    expect(heading(await exportWith({}))).toContain("Executive summary");
  });

  it("is German when nothing is stored", async () => {
    results.push([SUMMARY], [], []);
    expect(heading(await exportWith({}))).toContain("Zusammenfassung");
  });
});
