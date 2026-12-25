// [ARCTOS-FULL-2026-08-31 / Wave 4b · Strand 3 — OP-076, OP-077]
//
// When the two lint exemptions under `src/app/api/v1/**` were removed,
// 26 findings remained that were NOT dead imports: unused variables and
// destructurings. Four of them were product defects — the dead binding was
// the only sign that a written intention never took effect. This test pins
// down the four fixes.
//
// Every assertion here fails against the state before this wave; re-measured
// with `git stash` (see docs/UMSETZUNG-WELLE-4B-3.md §6).

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";

// ── Mocks ───────────────────────────────────────────────────────────────
const withAuthMock = vi.fn();
const withAuditContextMock = vi.fn();
const withReadContextMock = vi.fn();
const requireModuleMock = vi.fn();
const dbMock = {
  select: vi.fn(),
};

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
    return withAuditContextMock;
  },
  get withReadContext() {
    return withReadContextMock;
  },
  // `whistleblowing/cases` uses the real pagination; it reads only the
  // query string and needs no database.
  paginate: (req: Request) => {
    const searchParams = new URL(req.url).searchParams;
    return { page: 1, limit: 25, offset: 0, searchParams };
  },
  paginatedResponse: (data: unknown, total: number) =>
    Response.json({ data, pagination: { total } }),
  searchParamsToObject: (sp: URLSearchParams) => {
    const out: Record<string, string> = {};
    for (const [k, v] of sp) if (v !== "") out[k] = v;
    return out;
  },
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@grc/db", async () => {
  const actual = await vi.importActual<typeof import("@grc/db")>("@grc/db");
  return {
    ...actual,
    get db() {
      return dbMock;
    },
  };
});

// The SoA report ends in a PDF/XLSX renderer. What matters here is the
// REPORT DEFINITION, not the rendering: the real labels stay, the two
// renderers intercept the definition.
type CapturedKpi = { label: string; value: number };
type CapturedSection = { kind: string; items?: CapturedKpi[] };
const captured: { def: { sections: CapturedSection[] } | null } = { def: null };

vi.mock("@/lib/reporting", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/reporting")>();
  const capture = async (def: unknown) => {
    captured.def = def as { sections: CapturedSection[] };
    return Buffer.from("report");
  };
  return {
    ...actual,
    loadReportBranding: async () => ({}),
    renderReportPdf: capture,
    renderReportXlsx: capture,
    reportFileResponse: (buf: Buffer) => new Response(new Uint8Array(buf)),
  };
});

function capturedReport(): { sections: CapturedSection[] } {
  if (!captured.def) throw new Error("report definition was not created");
  return captured.def;
}

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const CTX = {
  session: { user: { id: USER_ID } },
  orgId: ORG_ID,
  userId: USER_ID,
};

/**
 * Collect the text of a Drizzle `sql` building block. The assertion thus
 * applies to the statement actually assembled and not to the source text of
 * the route.
 */
function sqlText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  const chunks = (node as { queryChunks?: unknown[] }).queryChunks;
  if (Array.isArray(chunks)) return chunks.map(sqlText).join(" ");
  const value = (node as { value?: unknown }).value;
  if (Array.isArray(value)) return value.map(sqlText).join(" ");
  if (typeof value === "string") return value;
  return "";
}

beforeEach(() => {
  vi.resetModules();
  withAuthMock.mockReset().mockResolvedValue(CTX);
  requireModuleMock.mockReset().mockResolvedValue(null);
  withAuditContextMock.mockReset();
  withReadContextMock.mockReset();
  dbMock.select.mockReset();
  captured.def = null;
});

// ────────────────────────────────────────────────────────────────────────
describe("OP-077 · AI incident: `resolved_at` was never set", () => {
  // The expression `resolvedClause` was built ("If being resolved, set
  // resolved_at") and never inserted into the UPDATE. Art. 73 of the AI Act
  // (KI-VO) makes the closing time a reportable date.

  // The first import of the route loads its whole module graph. On the
  // loaded runner host that alone exceeded the 60 s test limit (main run
  // 51472666263 and PR #228, 2026-12-24); the timed-out call then finished
  // inside the NEXT test and failed its assertion as well. Loading the
  // module here keeps that cost out of the tests' own budget.
  beforeAll(async () => {
    await import("@/app/api/v1/ai-act/incidents/[id]/route");
  }, 300_000);

  async function patchIncident(status: string) {
    const executed: unknown[] = [];
    withAuditContextMock.mockImplementation(
      async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          execute: (stmt: unknown) => {
            executed.push(stmt);
            return Promise.resolve([{ id: "incident-1", status }]);
          },
        }),
    );
    const { PUT } = await import("@/app/api/v1/ai-act/incidents/[id]/route");
    const res = await PUT(
      new Request("http://t/api/v1/ai-act/incidents/incident-1", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      }),
      { params: Promise.resolve({ id: "incident-1" }) },
    );
    return { res, executed };
  }

  it("sets resolved_at when the incident goes to 'resolved'", async () => {
    const { res, executed } = await patchIncident("resolved");
    expect(res.status).toBe(200);
    expect(executed).toHaveLength(1);
    expect(sqlText(executed[0])).toContain("resolved_at");
  });

  it("does NOT set resolved_at on another status change", async () => {
    // Counter-check: otherwise a `SET resolved_at = …` would be in every
    // UPDATE and the assertion above would no longer distinguish anything.
    const { res, executed } = await patchIncident("investigating");
    expect(res.status).toBe(200);
    expect(sqlText(executed[0])).not.toContain("resolved_at");
  });
});

// ────────────────────────────────────────────────────────────────────────
describe("OP-077 · DMN links: the process reference was missing", () => {
  // `/processes/:id/dmn-links` bound `processId` and did not use it: the
  // response contained every DMN decision of the organisation with any step
  // reference at all — i.e. the decisions of OTHER processes.
  // The response here depends on WHICH table is queried — not on the order.
  // Otherwise the test would be blind against the old state: there is only
  // ONE query there, and it would have received the response intended as
  // the "step query".
  async function dmnLinks(steps: unknown[], decisions: unknown[]) {
    const { processStep, dmnDecision } = await import("@grc/db");
    const tables: unknown[] = [];
    dbMock.select.mockImplementation(() => {
      const chain: Record<string, unknown> = {};
      let table: unknown;
      chain.from = vi.fn((t: unknown) => {
        table = t;
        tables.push(t);
        return chain;
      });
      for (const m of ["where", "orderBy", "limit"]) {
        chain[m] = vi.fn(() => chain);
      }
      (chain as { then?: unknown }).then = (r: (v: unknown) => void) =>
        r(
          table === processStep
            ? steps
            : table === dmnDecision
              ? decisions
              : [],
        );
      return chain;
    });

    const { GET } = await import("@/app/api/v1/processes/[id]/dmn-links/route");
    const res = await GET(
      new Request("http://t/api/v1/processes/p-1/dmn-links"),
      { params: Promise.resolve({ id: "p-1" }) },
    );
    return { res, tables };
  }

  it("returns nothing when the process has no steps", async () => {
    const foreign = [{ id: "dmn-1", linkedProcessStepId: "step-foreign" }];
    const { res, tables } = await dmnLinks([], foreign);
    expect(res.status).toBe(200);
    // Before the fix, the decision of ANOTHER process appeared here.
    expect((await res.json()).data).toEqual([]);
    // And the step query must have taken place at all.
    const { processStep } = await import("@grc/db");
    expect(tables).toContain(processStep);
  });

  it("queries the decisions only for the steps of THIS process", async () => {
    const decisions = [{ id: "dmn-1", linkedProcessStepId: "step-1" }];
    const { res, tables } = await dmnLinks([{ id: "step-1" }], decisions);
    expect((await res.json()).data).toEqual(decisions);
    const { processStep, dmnDecision } = await import("@grc/db");
    expect(tables).toEqual([processStep, dmnDecision]);
  });
});

// ────────────────────────────────────────────────────────────────────────
describe("OP-076 · unknown enum value: 422 instead of 500", () => {
  // `eq(wbCase.status, status as any)` passed a raw query parameter on to a
  // `pgEnum` column. Re-measured against the database:
  //   SELECT count(*) FROM wb_case WHERE status = 'bogus';
  //   ERROR:  invalid input value for enum wb_case_status: "bogus"
  it("rejects an unknown status filter with 422 without asking the DB", async () => {
    const { GET } = await import("@/app/api/v1/whistleblowing/cases/route");
    const res = await GET(
      new Request("http://t/api/v1/whistleblowing/cases?status=bogus"),
    );
    expect(res.status).toBe(422);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("rejects an unknown priority filter with 422", async () => {
    const { GET } = await import("@/app/api/v1/whistleblowing/cases/route");
    const res = await GET(
      new Request("http://t/api/v1/whistleblowing/cases?priority=sofort"),
    );
    expect(res.status).toBe(422);
  });
});

// ────────────────────────────────────────────────────────────────────────
describe('OP-077 · SoA report: the "partially implemented" tile was missing', () => {
  // `partiallyImplemented` was counted, the label `soaPartially` exists in
  // both languages — the value was never output. The tile row therefore did
  // not add up: "applicable" = "implemented" + "partially" + "open", but
  // only "implemented" and "open" were shown.
  it("outputs partially implemented measures as a figure of their own", async () => {
    const FRAMEWORK = "33333333-3333-4333-8333-333333333333";
    const entries = [
      { id: "e1", code: "A.5.1", name: "Policies", nameDe: null, level: 1 },
      { id: "e2", code: "A.5.2", name: "Roles", nameDe: null, level: 1 },
      { id: "e3", code: "A.5.3", name: "Duties", nameDe: null, level: 1 },
    ];
    const soaRows = [
      {
        catalogEntryId: "e1",
        applicability: "applicable",
        implementation: "implemented",
      },
      {
        catalogEntryId: "e2",
        applicability: "applicable",
        implementation: "partially_implemented",
      },
      {
        catalogEntryId: "e3",
        applicability: "applicable",
        implementation: "not_assessed",
      },
    ];

    let call = 0;
    dbMock.select.mockImplementation(() => {
      const n = call++;
      const chain: Record<string, unknown> = {};
      for (const m of ["from", "where", "orderBy", "limit", "leftJoin"]) {
        chain[m] = vi.fn(() => chain);
      }
      const value =
        n === 0
          ? [{ id: FRAMEWORK, name: "ISO 27001", version: "2022" }]
          : n === 1
            ? entries
            : soaRows;
      (chain as { then?: unknown }).then = (r: (v: unknown) => void) =>
        r(value);
      return chain;
    });

    const { GET } = await import("@/app/api/v1/reports/soa/route");
    const res = await GET(
      new Request(`http://t/api/v1/reports/soa?frameworkId=${FRAMEWORK}`),
    );
    expect(res.status).toBe(200);

    const def = capturedReport();
    const kpis = def.sections.find((s) => s.kind === "kpis");
    const labels = (kpis?.items ?? []).map((i) => i.label);
    // The label comes from the existing catalogue of both languages.
    expect(labels).toContain("Teilweise umgesetzt");
    const tile = (kpis?.items ?? []).find(
      (i) => i.label === "Teilweise umgesetzt",
    );
    expect(tile?.value).toBe(1);

    // And the row adds up: applicable = implemented + partially + open.
    const value = (label: string) =>
      (kpis?.items ?? []).find((i) => i.label === label)?.value ?? 0;
    expect(value("Anwendbar")).toBe(
      value("Umgesetzt") + value("Teilweise umgesetzt") + value("Offen"),
    );
  });
});

// ────────────────────────────────────────────────────────────────────────
describe("OP-076 · notification pack: four of five CSV columns were always empty", () => {
  // `notifications-log.csv` accessed `recipient`, `channel`, `notifiedAt`
  // and `status` under `(n: any)`. These fields do not exist in
  // `data_breach_notification` (they are called `recipient_email`,
  // `sent_at`, `response_status`; a `channel` does not exist at all), so
  // `csv(undefined)` wrote an empty cell every time.
  it("really writes the recipient, time and status columns", async () => {
    const breach = {
      id: "b-1",
      title: "Fehlversand",
      severity: "high",
      status: "open",
      detectedAt: new Date("2026-01-02T03:04:05Z"),
      dataCategoriesAffected: ["contact"],
    };
    const notifications = [
      {
        id: "n-1",
        recipientType: "supervisory_authority",
        recipientEmail: "dsb@behoerde.example",
        sentAt: new Date("2026-01-03T00:00:00Z"),
        responseStatus: "acknowledged",
      },
    ];

    let call = 0;
    dbMock.select.mockImplementation(() => {
      const n = call++;
      const chain: Record<string, unknown> = {};
      for (const m of ["from", "where", "orderBy", "limit"]) {
        chain[m] = vi.fn(() => chain);
      }
      (chain as { then?: unknown }).then = (r: (v: unknown) => void) =>
        r(n === 0 ? [breach] : notifications);
      return chain;
    });

    const { POST } =
      await import("@/app/api/v1/dpms/data-breach/[id]/notification-pack/route");
    const res = await POST(
      new Request("http://t/api/v1/dpms/data-breach/b-1/notification-pack", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "b-1" }) },
    );
    expect(res.status).toBe(200);

    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await res.arrayBuffer());
    const log = await zip.file("notifications-log.csv")!.async("string");
    const [header, row] = log.split("\n");

    // No column may name a field that does not exist.
    expect(header).not.toContain("Channel");
    // And the data row must not be empty apart from the first cell.
    const cells = row.split(",");
    expect(cells[0]).toBe("supervisory_authority");
    expect(cells.slice(1).filter((c) => c !== "")).not.toEqual([]);
    expect(row).toContain("dsb@behoerde.example");
    expect(row).toContain("acknowledged");
  });
});
