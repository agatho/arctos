// [OP-474] ESEF filing routes:
//   GET/POST /api/v1/financial-reporting/esef-filings
//   GET/PUT/DELETE …/esef-filings/:id
//   POST …/esef-filings/:id/validate
//   POST …/esef-filings/:id/status

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  chainable,
  makeMockDb,
  makeParams,
  makeRequest,
  type MockDb,
} from "./helpers/mock-context";

let mockDb: MockDb;
const h = vi.hoisted(() => ({
  withAuth: vi.fn(),
  requireModule: vi.fn(),
}));

vi.mock("@grc/db", () => {
  const table = () => new Proxy({}, { get: (_t, p) => String(p) });
  return {
    get db() {
      return mockDb;
    },
    esefFiling: table(),
    xbrlTaggingInstance: table(),
  };
});
vi.mock("@grc/auth", () => ({ requireModule: h.requireModule }));
vi.mock("@/lib/api", () => ({
  // withErrorHandler checks thrown errors against this class.
  PaginationError: class PaginationError extends Error {},
  withAuth: h.withAuth,
  withAuditContext: async (_ctx: unknown, fn: (tx: MockDb) => unknown) =>
    fn(mockDb),
  paginate: (req: Request) => ({
    page: 1,
    limit: 20,
    offset: 0,
    searchParams: new URL(req.url).searchParams,
  }),
}));
vi.mock("drizzle-orm", () => {
  const noop = () => ({});
  return {
    and: noop,
    eq: noop,
    ne: noop,
    desc: noop,
    sql: noop,
    inArray: noop,
    isNull: noop,
    like: noop,
    or: noop,
  };
});

const AUTH = { orgId: "org-1", userId: "user-1", session: { user: {} } };
const ID = "11111111-1111-4111-8111-111111111111";
const BASE = "http://localhost/api/v1/financial-reporting/esef-filings";
const LEI = "984500ARCTOSDEMO0104";
const XHTML =
  '<html xmlns:ix="http://www.xbrl.org/2013/inlineXBRL"><body><ix:header></ix:header><ix:nonFraction name="ifrs-full:Revenue">1</ix:nonFraction></body></html>';
const FILING = {
  id: ID,
  orgId: "org-1",
  fiscalYear: 2025,
  filingType: "annual",
  leiCode: LEI,
  taxonomyVersion: "ESEF 2024",
  xhtmlContent: XHTML,
  validationStatus: "not_validated",
  validationErrors: [],
  filedAt: null,
  filedTo: null,
  status: "draft",
};

const list = () =>
  import("@/app/api/v1/financial-reporting/esef-filings/route");
const item = () =>
  import("@/app/api/v1/financial-reporting/esef-filings/[id]/route");
const validate = () =>
  import("@/app/api/v1/financial-reporting/esef-filings/[id]/validate/route");
const status = () =>
  import("@/app/api/v1/financial-reporting/esef-filings/[id]/status/route");

beforeEach(() => {
  mockDb = makeMockDb();
  h.withAuth.mockReset().mockResolvedValue(AUTH);
  h.requireModule.mockReset().mockResolvedValue(null);
});

describe("ESEF filings — list and create", () => {
  it("lists filings in the page's shape", async () => {
    const { xhtmlContent: _x, ...row } = FILING;
    mockDb.select
      .mockReturnValueOnce(
        chainable([
          {
            ...row,
            validationStatus: "errors",
            validationErrors: [
              { severity: "error" },
              { severity: "warning" },
              { severity: "error" },
            ],
          },
        ]),
      )
      .mockReturnValueOnce(chainable([{ total: 1 }]));
    const { GET } = await list();
    const res = await GET(makeRequest(BASE));
    expect(res.status).toBe(200);
    expect((await res.json()).data[0]).toMatchObject({
      lei: LEI,
      taxonomy: "ESEF 2024",
      errorCount: 2,
      warningCount: 1,
    });
  });

  it("answers 404 when the module is disabled", async () => {
    h.requireModule.mockResolvedValue(new Response(null, { status: 404 }));
    const { POST } = await list();
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: { fiscalYear: 2025 } }),
    );
    expect(res.status).toBe(404);
  });

  it("rejects an invalid LEI with 422", async () => {
    const { POST } = await list();
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { fiscalYear: 2025, leiCode: "984500ARCTOSDEMO0199" },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("refuses a second filing of the same year and type", async () => {
    mockDb.select.mockReturnValueOnce(chainable([{ id: ID }]));
    const { POST } = await list();
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: { fiscalYear: 2025 } }),
    );
    expect(res.status).toBe(409);
  });

  it("creates a draft without returning the XHTML body", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    mockDb.insert.mockReturnValueOnce(chainable([FILING]));
    const { POST } = await list();
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { fiscalYear: 2025, leiCode: LEI, xhtmlContent: XHTML },
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()).data;
    expect(body.status).toBe("draft");
    expect(body.xhtmlContent).toBeUndefined();
  });
});

describe("ESEF filings — detail, edit, delete", () => {
  it("answers 404 for an unknown filing", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const { GET } = await item();
    const res = await GET(makeRequest(`${BASE}/${ID}`), {
      params: makeParams({ id: ID }),
    });
    expect(res.status).toBe(404);
  });

  it("resets the validation when a draft changes", async () => {
    mockDb.select.mockReturnValueOnce(chainable([FILING]));
    const updated = chainable([{ ...FILING, taxonomyVersion: "ESEF 2025" }]);
    mockDb.update.mockReturnValueOnce(updated);
    const { PUT } = await item();
    const res = await PUT(
      makeRequest(`${BASE}/${ID}`, {
        method: "PUT",
        body: { taxonomyVersion: "ESEF 2025" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(200);
    const set = (updated.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set).toMatchObject({ validationStatus: "not_validated" });
  });

  it("refuses to edit a filing in review", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...FILING, status: "in_review" }]),
    );
    const { PUT } = await item();
    const res = await PUT(
      makeRequest(`${BASE}/${ID}`, {
        method: "PUT",
        body: { fiscalYear: 2024 },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(409);
  });

  it("refuses to delete a filed report", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...FILING, status: "filed" }]),
    );
    const { DELETE } = await item();
    const res = await DELETE(
      makeRequest(`${BASE}/${ID}`, { method: "DELETE" }),
      {
        params: makeParams({ id: ID }),
      },
    );
    expect(res.status).toBe(409);
  });
});

describe("ESEF filings — validation and status", () => {
  it("validates a complete draft with facts behind it", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([FILING]))
      .mockReturnValueOnce(chainable([{ facts: 3 }]));
    const updated = chainable([{ ...FILING, validationStatus: "validated" }]);
    mockDb.update.mockReturnValueOnce(updated);
    const { POST } = await validate();
    const res = await POST(
      makeRequest(`${BASE}/${ID}/validate`, { method: "POST" }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.issues).toEqual([]);
    expect(
      (updated.set as ReturnType<typeof vi.fn>).mock.calls[0][0],
    ).toMatchObject({
      validationStatus: "validated",
    });
  });

  it("records errors for a document with a script and no LEI", async () => {
    mockDb.select
      .mockReturnValueOnce(
        chainable([
          {
            ...FILING,
            leiCode: null,
            xhtmlContent: `${XHTML}<script></script>`,
          },
        ]),
      )
      .mockReturnValueOnce(chainable([{ facts: 0 }]));
    const updated = chainable([{ ...FILING, validationStatus: "errors" }]);
    mockDb.update.mockReturnValueOnce(updated);
    const { POST } = await validate();
    const res = await POST(
      makeRequest(`${BASE}/${ID}/validate`, { method: "POST" }),
      { params: makeParams({ id: ID }) },
    );
    const codes = (await res.json()).data.issues.map(
      (i: { code: string }) => i.code,
    );
    expect(codes).toEqual(
      expect.arrayContaining([
        "ESEF.LEI.MISSING",
        "ESEF.DOCUMENT.EXECUTABLE",
        "ESEF.TAGGING.NONE_VALIDATED",
      ]),
    );
  });

  it("does not validate a filing in review", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...FILING, status: "in_review" }]),
    );
    const { POST } = await validate();
    const res = await POST(
      makeRequest(`${BASE}/${ID}/validate`, { method: "POST" }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(409);
  });

  const transition = async (body: unknown, row: unknown) => {
    mockDb.select.mockReturnValueOnce(chainable(row ? [row] : []));
    mockDb.update.mockReturnValueOnce(
      chainable([{ ...FILING, ...(body as object) }]),
    );
    const { POST } = await status();
    return POST(makeRequest(`${BASE}/${ID}/status`, { method: "POST", body }), {
      params: makeParams({ id: ID }),
    });
  };

  it("needs a passed validation for review", async () => {
    const res = await transition({ status: "in_review" }, FILING);
    expect(res.status).toBe(409);
  });

  it("sends a validated draft to review", async () => {
    const res = await transition(
      { status: "in_review" },
      { ...FILING, validationStatus: "warnings" },
    );
    expect(res.status).toBe(200);
  });

  it("files from review with the mechanism named", async () => {
    const missing = await transition(
      { status: "filed" },
      { ...FILING, status: "in_review" },
    );
    expect(missing.status).toBe(422);
    const res = await transition(
      { status: "filed", filedTo: "Company register" },
      { ...FILING, status: "in_review" },
    );
    expect(res.status).toBe(200);
  });

  it("refuses to file a draft directly and 404s an unknown filing", async () => {
    const skip = await transition({ status: "filed", filedTo: "X" }, FILING);
    expect(skip.status).toBe(409);
    const unknown = await transition({ status: "in_review" }, null);
    expect(unknown.status).toBe(404);
  });
});
