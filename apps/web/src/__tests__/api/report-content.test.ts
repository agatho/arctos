// [OP-474] Report content routes:
//   GET/POST /api/v1/reports/placeholders, GET/PUT/DELETE …/placeholders/:id
//   GET/POST /api/v1/reports/narrative-templates,
//   GET/PUT/DELETE …/narrative-templates/:id, POST …/:id/status,
//   POST …/:id/render, GET …/:id/instances,
//   GET/PATCH …/:id/instances/:instanceId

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
    contentPlaceholder: table(),
    narrativeTemplate: table(),
    narrativeInstance: table(),
    organization: table(),
    risk: table(),
    control: table(),
    finding: table(),
    securityIncident: table(),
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
    arrayContains: noop,
    asc: noop,
    count: noop,
    desc: noop,
    eq: noop,
    inArray: noop,
    isNull: noop,
    ne: noop,
    notInArray: noop,
    sql: noop,
  };
});

const AUTH = { orgId: "org-1", userId: "user-1", session: { user: {} } };
const ID = "11111111-1111-4111-8111-111111111111";
const INST = "22222222-2222-4222-8222-222222222222";
const API = "http://localhost/api/v1/reports";

const placeholders = () => import("@/app/api/v1/reports/placeholders/route");
const placeholder = () =>
  import("@/app/api/v1/reports/placeholders/[id]/route");
const templates = () =>
  import("@/app/api/v1/reports/narrative-templates/route");
const template = () =>
  import("@/app/api/v1/reports/narrative-templates/[id]/route");
const templateStatus = () =>
  import("@/app/api/v1/reports/narrative-templates/[id]/status/route");
const render = () =>
  import("@/app/api/v1/reports/narrative-templates/[id]/render/route");
const instances = () =>
  import("@/app/api/v1/reports/narrative-templates/[id]/instances/route");
const instance = () =>
  import("@/app/api/v1/reports/narrative-templates/[id]/instances/[instanceId]/route");

const PH = {
  id: ID,
  orgId: "org-1",
  token: "RISKS_OPEN",
  label: "Open risks",
  description: null,
  category: "risk",
  sourceType: "entity_count",
  sourceField: "risks_open",
  staticValue: null,
  formatPattern: null,
  isActive: true,
  createdAt: "2026-10-01T00:00:00.000Z",
};

beforeEach(() => {
  mockDb = makeMockDb();
  h.withAuth.mockReset().mockResolvedValue(AUTH);
  h.requireModule.mockReset().mockResolvedValue(null);
});

describe("placeholders", () => {
  it("lists placeholders with their resolved value", async () => {
    mockDb.select
      .mockReturnValueOnce(
        chainable([
          PH,
          {
            ...PH,
            id: "p2",
            token: "BOARD",
            sourceType: "static",
            sourceField: null,
            staticValue: "Board",
          },
          {
            ...PH,
            id: "p3",
            token: "OLD",
            isActive: false,
            sourceType: "static",
            sourceField: null,
            staticValue: "x",
          },
        ]),
      )
      .mockReturnValueOnce(chainable([{ value: 7 }])); // risks_open count
    const { GET } = await placeholders();
    const res = await GET(makeRequest(`${API}/placeholders?category=risk`));
    expect(res.status).toBe(200);
    const rows = (await res.json()).data;
    expect(
      rows.map((r: { currentValue: string; status: string }) => [
        r.currentValue,
        r.status,
      ]),
    ).toEqual([
      ["7", "active"],
      ["Board", "active"],
      ["x", "inactive"],
    ]);
    expect(rows[0].source).toBe("entity_count:risks_open");
  });

  it("rejects an unknown category filter with 422", async () => {
    const { GET } = await placeholders();
    expect(
      (await GET(makeRequest(`${API}/placeholders?category=x`))).status,
    ).toBe(422);
  });

  it("answers 404 when the reporting module is disabled", async () => {
    h.requireModule.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await placeholders();
    expect((await GET(makeRequest(`${API}/placeholders`))).status).toBe(404);
  });

  it("creates a placeholder and refuses an incomplete source", async () => {
    const { POST } = await placeholders();
    const incomplete = await POST(
      makeRequest(`${API}/placeholders`, {
        method: "POST",
        body: { token: "BOARD", label: "Board", sourceType: "static" },
      }),
    );
    expect(incomplete.status).toBe(422);

    mockDb.select.mockReturnValueOnce(chainable([]));
    mockDb.insert.mockReturnValueOnce(
      chainable([
        {
          ...PH,
          token: "TODAY",
          sourceType: "current_date",
          sourceField: null,
          formatPattern: "yyyy",
        },
      ]),
    );
    const ok = await POST(
      makeRequest(`${API}/placeholders`, {
        method: "POST",
        body: {
          token: "TODAY",
          label: "Year",
          sourceType: "current_date",
          formatPattern: "yyyy",
        },
      }),
    );
    expect(ok.status).toBe(201);
    expect((await ok.json()).data.currentValue).toMatch(/^\d{4}$/);
  });

  it("refuses a duplicate token", async () => {
    mockDb.select.mockReturnValueOnce(chainable([{ id: "other" }]));
    const { POST } = await placeholders();
    const res = await POST(
      makeRequest(`${API}/placeholders`, {
        method: "POST",
        body: {
          token: "RISKS_OPEN",
          label: "x",
          sourceType: "entity_count",
          sourceField: "risks_open",
        },
      }),
    );
    expect(res.status).toBe(409);
  });

  it("404s an unknown placeholder", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const { GET } = await placeholder();
    const res = await GET(makeRequest(`${API}/placeholders/${ID}`), {
      params: makeParams({ id: ID }),
    });
    expect(res.status).toBe(404);
  });

  it("does not retire a token a published template uses", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([PH]))
      .mockReturnValueOnce(chainable([{ id: "t1", name: "Summary" }]));
    const { PUT } = await placeholder();
    const res = await PUT(
      makeRequest(`${API}/placeholders/${ID}`, {
        method: "PUT",
        body: { isActive: false },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(409);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("refuses an update that leaves the source unresolvable", async () => {
    mockDb.select.mockReturnValueOnce(chainable([PH]));
    const { PUT } = await placeholder();
    const res = await PUT(
      makeRequest(`${API}/placeholders/${ID}`, {
        method: "PUT",
        body: { sourceField: "salaries" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(422);
  });

  it("deletes an unused placeholder", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([PH]))
      .mockReturnValueOnce(chainable([]));
    const { DELETE } = await placeholder();
    const res = await DELETE(
      makeRequest(`${API}/placeholders/${ID}`, { method: "DELETE" }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(200);
  });
});

const TPL = {
  id: ID,
  orgId: "org-1",
  name: "Summary",
  description: null,
  category: "executive_summary",
  language: "de",
  contentBlocks: [
    { kind: "text", value: "Open risks: " },
    { kind: "placeholder", value: "RISKS_OPEN" },
  ],
  placeholders: ["RISKS_OPEN"],
  version: 1,
  status: "draft",
  isActive: true,
  updatedAt: "2026-10-01T00:00:00.000Z",
};

describe("narrative templates", () => {
  it("lists templates with preview and tokens", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([TPL]))
      .mockReturnValueOnce(chainable([{ total: 1 }]));
    const { GET } = await templates();
    const res = await GET(makeRequest(`${API}/narrative-templates`));
    expect((await res.json()).data[0]).toMatchObject({
      contentPreview: "Open risks: {{RISKS_OPEN}}",
      placeholderTokens: ["RISKS_OPEN"],
      placeholderCount: 1,
    });
  });

  it("parses the text into blocks on create", async () => {
    const inserted = chainable([TPL]);
    mockDb.insert.mockReturnValueOnce(inserted);
    const { POST } = await templates();
    const res = await POST(
      makeRequest(`${API}/narrative-templates`, {
        method: "POST",
        body: { name: "Summary", content: "Open risks: {{RISKS_OPEN}}" },
      }),
    );
    expect(res.status).toBe(201);
    const values = (inserted.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(values.placeholders).toEqual(["RISKS_OPEN"]);
    expect(values.status).toBe("draft");
  });

  it("rejects an unknown category with 422", async () => {
    const { POST } = await templates();
    const res = await POST(
      makeRequest(`${API}/narrative-templates`, {
        method: "POST",
        body: { name: "X", category: "poetry" },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("404s an unknown template and edits only drafts", async () => {
    const { GET, PUT } = await template();
    mockDb.select.mockReturnValueOnce(chainable([]));
    const missing = await GET(makeRequest(`${API}/narrative-templates/${ID}`), {
      params: makeParams({ id: ID }),
    });
    expect(missing.status).toBe(404);
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...TPL, status: "published" }]),
    );
    const edit = await PUT(
      makeRequest(`${API}/narrative-templates/${ID}`, {
        method: "PUT",
        body: { name: "New" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(edit.status).toBe(409);
  });

  it("refuses to delete a template with renderings", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([TPL]))
      .mockReturnValueOnce(chainable([{ value: 2 }]));
    const { DELETE } = await template();
    const res = await DELETE(
      makeRequest(`${API}/narrative-templates/${ID}`, { method: "DELETE" }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(409);
  });

  it("publishes only when every token has an active placeholder", async () => {
    const { POST } = await templateStatus();
    mockDb.select
      .mockReturnValueOnce(chainable([TPL]))
      .mockReturnValueOnce(chainable([]));
    const unknown = await POST(
      makeRequest(`${API}/narrative-templates/${ID}/status`, {
        method: "POST",
        body: { status: "published" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(unknown.status).toBe(422);
    expect((await unknown.json()).unknownTokens).toEqual(["RISKS_OPEN"]);

    mockDb.select
      .mockReturnValueOnce(chainable([TPL]))
      .mockReturnValueOnce(chainable([{ token: "RISKS_OPEN" }]));
    mockDb.update.mockReturnValueOnce(
      chainable([{ ...TPL, status: "published" }]),
    );
    const ok = await POST(
      makeRequest(`${API}/narrative-templates/${ID}/status`, {
        method: "POST",
        body: { status: "published" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(ok.status).toBe(200);
  });

  it("opens the next version when a published template is revised", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...TPL, status: "published", version: 3 }]),
    );
    const updated = chainable([{ ...TPL, version: 4 }]);
    mockDb.update.mockReturnValueOnce(updated);
    const { POST } = await templateStatus();
    const res = await POST(
      makeRequest(`${API}/narrative-templates/${ID}/status`, {
        method: "POST",
        body: { status: "draft" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(200);
    expect(
      (updated.set as ReturnType<typeof vi.fn>).mock.calls[0][0],
    ).toMatchObject({
      version: 4,
    });
  });

  it("refuses to archive a draft", async () => {
    mockDb.select.mockReturnValueOnce(chainable([TPL]));
    const { POST } = await templateStatus();
    const res = await POST(
      makeRequest(`${API}/narrative-templates/${ID}/status`, {
        method: "POST",
        body: { status: "archived" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(409);
  });

  it("renders a published template with the current values", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ ...TPL, status: "published" }]))
      .mockReturnValueOnce(chainable([PH]))
      .mockReturnValueOnce(chainable([{ value: 5 }]));
    const inserted = chainable([{ id: INST, status: "rendered" }]);
    mockDb.insert.mockReturnValueOnce(inserted);
    const { POST } = await render();
    const res = await POST(
      makeRequest(`${API}/narrative-templates/${ID}/render`, {
        method: "POST",
        body: {},
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(201);
    const values = (inserted.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(values.renderedContent).toBe("Open risks: 5");
    expect(values.dataSnapshot).toMatchObject({
      templateVersion: 1,
      values: { RISKS_OPEN: "5" },
    });
  });

  it("does not render a draft", async () => {
    mockDb.select.mockReturnValueOnce(chainable([TPL]));
    const { POST } = await render();
    const res = await POST(
      makeRequest(`${API}/narrative-templates/${ID}/render`, {
        method: "POST",
        body: {},
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(409);
  });

  it("refuses to render when a placeholder has no value", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ ...TPL, status: "published" }]))
      .mockReturnValueOnce(chainable([]));
    const { POST } = await render();
    const res = await POST(
      makeRequest(`${API}/narrative-templates/${ID}/render`, {
        method: "POST",
        body: {},
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(res.status).toBe(422);
    expect((await res.json()).missing).toEqual(["RISKS_OPEN"]);
  });

  it("lists renderings and approves a rendered text", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([TPL]))
      .mockReturnValueOnce(chainable([{ id: INST }]))
      .mockReturnValueOnce(chainable([{ total: 1 }]));
    const { GET } = await instances();
    const list = await GET(
      makeRequest(`${API}/narrative-templates/${ID}/instances`),
      {
        params: makeParams({ id: ID }),
      },
    );
    expect((await list.json()).data).toHaveLength(1);

    const { PATCH } = await instance();
    mockDb.select.mockReturnValueOnce(
      chainable([{ id: INST, status: "rendered" }]),
    );
    mockDb.update.mockReturnValueOnce(
      chainable([{ id: INST, status: "approved" }]),
    );
    const ok = await PATCH(
      makeRequest(`${API}/narrative-templates/${ID}/instances/${INST}`, {
        method: "PATCH",
        body: { status: "approved" },
      }),
      { params: makeParams({ id: ID, instanceId: INST }) },
    );
    expect(ok.status).toBe(200);

    mockDb.select.mockReturnValueOnce(
      chainable([{ id: INST, status: "rendered" }]),
    );
    const skip = await PATCH(
      makeRequest(`${API}/narrative-templates/${ID}/instances/${INST}`, {
        method: "PATCH",
        body: { status: "published" },
      }),
      { params: makeParams({ id: ID, instanceId: INST }) },
    );
    expect(skip.status).toBe(409);
  });
});
