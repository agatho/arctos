// [OP-474] XBRL routes:
//   GET/POST /api/v1/xbrl/taxonomies, GET/PUT/DELETE …/taxonomies/:id,
//   POST …/taxonomies/:id/tags (platform administrators only)
//   GET /api/v1/xbrl/tags
//   GET/POST /api/v1/xbrl/tagging-instances, GET/PUT/DELETE …/:id,
//   POST …/:id/status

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
  requirePlatformAdmin: vi.fn(),
}));

vi.mock("@grc/db", () => {
  const table = () => new Proxy({}, { get: (_t, p) => String(p) });
  return {
    get db() {
      return mockDb;
    },
    xbrlTaxonomy: table(),
    xbrlTag: table(),
    xbrlTaggingInstance: table(),
    esefFiling: table(),
    document: table(),
  };
});
vi.mock("@grc/auth", () => ({ requireModule: h.requireModule }));
vi.mock("@/lib/api", () => ({
  // withErrorHandler checks thrown errors against this class.
  PaginationError: class PaginationError extends Error {},
  withAuth: h.withAuth,
  requirePlatformAdmin: h.requirePlatformAdmin,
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
    asc: noop,
    count: noop,
    desc: noop,
    eq: noop,
    ilike: noop,
    inArray: noop,
    or: noop,
    sql: noop,
  };
});

const AUTH = { orgId: "org-1", userId: "user-1", session: { user: {} } };
const TAX = "11111111-1111-4111-8111-111111111111";
const TAG = "22222222-2222-4222-8222-222222222222";
const FACT = "33333333-3333-4333-8333-333333333333";
const API = "http://localhost/api/v1/xbrl";

const taxonomies = () => import("@/app/api/v1/xbrl/taxonomies/route");
const taxonomy = () => import("@/app/api/v1/xbrl/taxonomies/[id]/route");
const tagImport = () => import("@/app/api/v1/xbrl/taxonomies/[id]/tags/route");
const tags = () => import("@/app/api/v1/xbrl/tags/route");
const facts = () => import("@/app/api/v1/xbrl/tagging-instances/route");
const fact = () => import("@/app/api/v1/xbrl/tagging-instances/[id]/route");
const factStatus = () =>
  import("@/app/api/v1/xbrl/tagging-instances/[id]/status/route");

beforeEach(() => {
  mockDb = makeMockDb();
  h.withAuth.mockReset().mockResolvedValue(AUTH);
  h.requireModule.mockReset().mockResolvedValue(null);
  h.requirePlatformAdmin.mockReset().mockResolvedValue(null);
});

describe("XBRL taxonomies", () => {
  it("lists taxonomies with the organisation's tagging KPIs", async () => {
    mockDb.select
      .mockReturnValueOnce(
        chainable([
          {
            id: TAX,
            name: "ESEF",
            version: "2024",
            taxonomyType: "esef",
            isActive: true,
            elementCount: 12,
          },
        ]),
      )
      .mockReturnValueOnce(chainable([{ value: 10 }]))
      .mockReturnValueOnce(
        chainable([
          { tagId: TAG, taxonomyId: TAX, status: "validated" },
          { tagId: "t2", taxonomyId: TAX, status: "rejected" },
        ]),
      );
    const { GET } = await taxonomies();
    const res = await GET(makeRequest(`${API}/taxonomies`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({ standard: "esef", elementCount: 12 });
    expect(body.kpis).toEqual({
      taxonomiesLoaded: 1,
      tagsAssigned: 2,
      openTags: 8,
      validationStatus: "failed",
    });
  });

  it("answers 404 when the module is disabled", async () => {
    h.requireModule.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await taxonomies();
    expect((await GET(makeRequest(`${API}/taxonomies`))).status).toBe(404);
  });

  it("requires a platform administrator to create a taxonomy", async () => {
    h.requirePlatformAdmin.mockResolvedValue(
      new Response(null, { status: 403 }),
    );
    const { POST } = await taxonomies();
    const res = await POST(
      makeRequest(`${API}/taxonomies`, {
        method: "POST",
        body: { name: "ESEF", version: "2025", taxonomyType: "esef" },
      }),
    );
    expect(res.status).toBe(403);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("creates a taxonomy and rejects a duplicate or invalid one", async () => {
    const { POST } = await taxonomies();
    const bad = await POST(
      makeRequest(`${API}/taxonomies`, {
        method: "POST",
        body: { name: "ESEF", version: "2025", taxonomyType: "xbrl-gl" },
      }),
    );
    expect(bad.status).toBe(422);

    mockDb.select.mockReturnValueOnce(chainable([{ id: TAX }]));
    const dup = await POST(
      makeRequest(`${API}/taxonomies`, {
        method: "POST",
        body: { name: "ESEF", version: "2024", taxonomyType: "esef" },
      }),
    );
    expect(dup.status).toBe(409);

    mockDb.select.mockReturnValueOnce(chainable([]));
    mockDb.insert.mockReturnValueOnce(
      chainable([
        { id: TAX, name: "ESEF", version: "2025", taxonomyType: "esef" },
      ]),
    );
    const ok = await POST(
      makeRequest(`${API}/taxonomies`, {
        method: "POST",
        body: { name: "ESEF", version: "2025", taxonomyType: "esef" },
      }),
    );
    expect(ok.status).toBe(201);
  });

  it("404s an unknown taxonomy and refuses to delete one in use", async () => {
    const { GET, DELETE } = await taxonomy();
    mockDb.select.mockReturnValueOnce(chainable([]));
    const missing = await GET(makeRequest(`${API}/taxonomies/${TAX}`), {
      params: makeParams({ id: TAX }),
    });
    expect(missing.status).toBe(404);

    mockDb.select
      .mockReturnValueOnce(chainable([{ id: TAX }]))
      .mockReturnValueOnce(chainable([{ id: FACT }]));
    const used = await DELETE(
      makeRequest(`${API}/taxonomies/${TAX}`, { method: "DELETE" }),
      { params: makeParams({ id: TAX }) },
    );
    expect(used.status).toBe(409);
  });

  it("imports tags in batches and skips known element names", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: TAX }]))
      .mockReturnValueOnce(chainable([{ elementName: "ifrs-full:Assets" }]));
    const inserted = chainable([{ id: TAG, elementName: "ifrs-full:Revenue" }]);
    mockDb.insert.mockReturnValueOnce(inserted);
    const { POST } = await tagImport();
    const res = await POST(
      makeRequest(`${API}/taxonomies/${TAX}/tags`, {
        method: "POST",
        body: {
          tags: [
            { elementName: "ifrs-full:Assets" },
            { elementName: "ifrs-full:Revenue", periodType: "duration" },
          ],
        },
      }),
      { params: makeParams({ id: TAX }) },
    );
    expect(res.status).toBe(201);
    expect((await res.json()).data).toMatchObject({ imported: 1, skipped: 1 });
    const values = (inserted.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(values).toHaveLength(1);
  });

  it("caps a tag import at 100 elements", async () => {
    const { POST } = await tagImport();
    const res = await POST(
      makeRequest(`${API}/taxonomies/${TAX}/tags`, {
        method: "POST",
        body: {
          tags: Array.from({ length: 101 }, (_, i) => ({
            elementName: `e${i}`,
          })),
        },
      }),
      { params: makeParams({ id: TAX }) },
    );
    expect(res.status).toBe(422);
  });
});

describe("XBRL tags", () => {
  it("derives the per-element status from the organisation's facts", async () => {
    mockDb.select
      .mockReturnValueOnce(
        chainable([
          { id: TAG, elementName: "ifrs-full:Revenue" },
          { id: "t2", elementName: "ifrs-full:Assets" },
        ]),
      )
      .mockReturnValueOnce(chainable([{ total: 2 }]))
      .mockReturnValueOnce(chainable([{ tagId: TAG, status: "draft" }]));
    const { GET } = await tags();
    const res = await GET(makeRequest(`${API}/tags?taxonomyId=${TAX}`));
    const body = await res.json();
    expect(body.data.map((t: { status: string }) => t.status)).toEqual([
      "assigned",
      "open",
    ]);
  });

  it("rejects a malformed taxonomy filter with 422", async () => {
    const { GET } = await tags();
    expect((await GET(makeRequest(`${API}/tags?taxonomyId=abc`))).status).toBe(
      422,
    );
  });
});

describe("XBRL tagging instances", () => {
  const TAG_ROW = {
    id: TAG,
    taxonomyId: TAX,
    isAbstract: false,
    taxonomyActive: true,
  };

  it("tags a value as a draft fact", async () => {
    mockDb.select.mockReturnValueOnce(chainable([TAG_ROW]));
    mockDb.insert.mockReturnValueOnce(
      chainable([{ id: FACT, status: "draft" }]),
    );
    const { POST } = await facts();
    const res = await POST(
      makeRequest(`${API}/tagging-instances`, {
        method: "POST",
        body: {
          tagId: TAG,
          taggedValue: "100",
          contextPeriod: "2025-12-31",
          unit: "EUR",
        },
      }),
    );
    expect(res.status).toBe(201);
  });

  it("refuses an abstract element and an unknown one", async () => {
    const { POST } = await facts();
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...TAG_ROW, isAbstract: true }]),
    );
    const abstract = await POST(
      makeRequest(`${API}/tagging-instances`, {
        method: "POST",
        body: { tagId: TAG, taggedValue: "1", contextPeriod: "2025-12-31" },
      }),
    );
    expect(abstract.status).toBe(422);
    mockDb.select.mockReturnValueOnce(chainable([]));
    const unknown = await POST(
      makeRequest(`${API}/tagging-instances`, {
        method: "POST",
        body: { tagId: TAG, taggedValue: "1", contextPeriod: "2025-12-31" },
      }),
    );
    expect(unknown.status).toBe(404);
  });

  it("rejects a body without a context period", async () => {
    const { POST } = await facts();
    const res = await POST(
      makeRequest(`${API}/tagging-instances`, {
        method: "POST",
        body: { tagId: TAG, taggedValue: "1" },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("lists facts and 404s an unknown one", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: FACT }]))
      .mockReturnValueOnce(chainable([{ total: 1 }]));
    const { GET } = await facts();
    expect((await GET(makeRequest(`${API}/tagging-instances`))).status).toBe(
      200,
    );

    mockDb.select.mockReturnValueOnce(chainable([]));
    const { GET: GET_ONE } = await fact();
    const res = await GET_ONE(makeRequest(`${API}/tagging-instances/${FACT}`), {
      params: makeParams({ id: FACT }),
    });
    expect(res.status).toBe(404);
  });

  const instance = (status: string, extra: object = {}) => ({
    instance: {
      id: FACT,
      status,
      taggedValue: "48250000",
      contextPeriod: "2025-01-01/2025-12-31",
      unit: "EUR",
      ...extra,
    },
    tag: { dataType: "monetary", periodType: "duration", isAbstract: false },
  });

  it("validates a fact that fits its element", async () => {
    mockDb.select.mockReturnValueOnce(chainable([instance("draft")]));
    mockDb.update.mockReturnValueOnce(
      chainable([{ id: FACT, status: "validated" }]),
    );
    const { POST } = await factStatus();
    const res = await POST(
      makeRequest(`${API}/tagging-instances/${FACT}/status`, {
        method: "POST",
        body: { status: "validated" },
      }),
      { params: makeParams({ id: FACT }) },
    );
    expect(res.status).toBe(200);
  });

  it("refuses to validate a fact that does not fit", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([
        instance("draft", { taggedValue: "n/a", contextPeriod: "2025" }),
      ]),
    );
    const { POST } = await factStatus();
    const res = await POST(
      makeRequest(`${API}/tagging-instances/${FACT}/status`, {
        method: "POST",
        body: { status: "validated" },
      }),
      { params: makeParams({ id: FACT }) },
    );
    expect(res.status).toBe(422);
    expect((await res.json()).problems.length).toBe(2);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("keeps a final fact final", async () => {
    mockDb.select.mockReturnValueOnce(chainable([instance("final")]));
    const { POST } = await factStatus();
    const res = await POST(
      makeRequest(`${API}/tagging-instances/${FACT}/status`, {
        method: "POST",
        body: { status: "draft" },
      }),
      { params: makeParams({ id: FACT }) },
    );
    expect(res.status).toBe(409);
  });

  it("edits only drafts and deletes no validated fact", async () => {
    const { PUT, DELETE } = await fact();
    mockDb.select.mockReturnValueOnce(chainable([instance("validated")]));
    const edit = await PUT(
      makeRequest(`${API}/tagging-instances/${FACT}`, {
        method: "PUT",
        body: { taggedValue: "1" },
      }),
      { params: makeParams({ id: FACT }) },
    );
    expect(edit.status).toBe(409);
    mockDb.select.mockReturnValueOnce(chainable([instance("validated")]));
    const del = await DELETE(
      makeRequest(`${API}/tagging-instances/${FACT}`, { method: "DELETE" }),
      { params: makeParams({ id: FACT }) },
    );
    expect(del.status).toBe(409);
  });
});
