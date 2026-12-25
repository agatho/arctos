// [OP-474] Attestation routes:
//   GET/POST /api/v1/policies/attestation/campaigns
//   GET/PUT/DELETE …/campaigns/:id, POST …/campaigns/:id/status
//   GET /api/v1/policies/attestation/my-responses, POST …/my-responses/:id
// [OP-487] Campaigns name controls instead of policies (those go through
// policy distributions), and a decline is followed up with a task.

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
    attestationCampaign: table(),
    attestationResponse: table(),
    control: table(),
    notification: table(),
    task: table(),
    user: table(),
    userOrganizationRole: table(),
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
    asc: noop,
    desc: noop,
    eq: noop,
    inArray: noop,
    isNull: noop,
    or: noop,
    sql: noop,
  };
});

const AUTH = { orgId: "org-1", userId: "user-1", session: { user: {} } };
const ID = "11111111-1111-4111-8111-111111111111";
const CTL = "22222222-2222-4222-8222-222222222222";
const RESP = "33333333-3333-4333-8333-333333333333";
const API = "http://localhost/api/v1/policies/attestation";
const CAMPAIGN = {
  id: ID,
  orgId: "org-1",
  name: "Annual attestation",
  description: "I reviewed the access rights of my team.",
  campaignType: "access_review",
  targetRole: "risk_manager",
  targetUsers: [],
  controlIds: [CTL],
  createdBy: "owner-1",
  dueDate: "2999-12-31",
  status: "draft",
};

const campaigns = () =>
  import("@/app/api/v1/policies/attestation/campaigns/route");
const campaign = () =>
  import("@/app/api/v1/policies/attestation/campaigns/[id]/route");
const campaignStatus = () =>
  import("@/app/api/v1/policies/attestation/campaigns/[id]/status/route");
const myResponses = () =>
  import("@/app/api/v1/policies/attestation/my-responses/route");
const myResponse = () =>
  import("@/app/api/v1/policies/attestation/my-responses/[id]/route");

beforeEach(() => {
  mockDb = makeMockDb();
  h.withAuth.mockReset().mockResolvedValue(AUTH);
  h.requireModule.mockReset().mockResolvedValue(null);
});

describe("attestation campaigns", () => {
  it("lists campaigns with progress and the overdue display status", async () => {
    mockDb.select
      .mockReturnValueOnce(
        chainable([{ ...CAMPAIGN, status: "active", dueDate: "2020-01-01" }]),
      )
      .mockReturnValueOnce(chainable([{ total: 1 }]))
      .mockReturnValueOnce(
        chainable([{ campaignId: ID, total: 4, confirmed: 3 }]),
      );
    const { GET } = await campaigns();
    const res = await GET(makeRequest(`${API}/campaigns`));
    expect(res.status).toBe(200);
    expect((await res.json()).data[0]).toMatchObject({
      deadline: "2020-01-01",
      targetGroup: "risk_manager",
      total: 4,
      confirmed: 3,
      status: "overdue",
      storedStatus: "active",
    });
    expect(h.requireModule).toHaveBeenCalledWith("dms", "org-1", "GET");
  });

  it("answers 404 when the DMS module is disabled", async () => {
    h.requireModule.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await campaigns();
    expect((await GET(makeRequest(`${API}/campaigns`))).status).toBe(404);
  });

  it("creates a draft for controls of the organisation", async () => {
    mockDb.select.mockReturnValueOnce(chainable([{ id: CTL }]));
    mockDb.insert.mockReturnValueOnce(chainable([CAMPAIGN]));
    const { POST } = await campaigns();
    const res = await POST(
      makeRequest(`${API}/campaigns`, {
        method: "POST",
        body: {
          name: "Annual attestation",
          description: "I reviewed the access rights of my team.",
          campaignType: "access_review",
          targetRole: "risk_manager",
          controlIds: [CTL],
          dueDate: "2999-12-31",
        },
      }),
    );
    expect(res.status).toBe(201);
    expect(h.withAuth).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "dpo",
      "compliance_officer",
    );
  });

  it("refuses a control that is not one of the organisation", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const { POST } = await campaigns();
    const res = await POST(
      makeRequest(`${API}/campaigns`, {
        method: "POST",
        body: {
          name: "x",
          description: "statement",
          campaignType: "access_review",
          targetRole: "auditor",
          controlIds: [CTL],
          dueDate: "2999-12-31",
        },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("no longer accepts policy campaigns or policy ids", async () => {
    const { POST } = await campaigns();
    for (const body of [
      {
        name: "x",
        description: "statement",
        campaignType: "policy",
        targetRole: "auditor",
        dueDate: "2999-12-31",
      },
      {
        name: "x",
        description: "statement",
        campaignType: "training",
        targetRole: "auditor",
        policyIds: [CTL],
        dueDate: "2999-12-31",
      },
    ]) {
      const res = await POST(
        makeRequest(`${API}/campaigns`, { method: "POST", body }),
      );
      expect(res.status).toBe(422);
    }
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("asks for the statement to confirm", async () => {
    const { POST } = await campaigns();
    const res = await POST(
      makeRequest(`${API}/campaigns`, {
        method: "POST",
        body: {
          name: "x",
          campaignType: "training",
          targetRole: "auditor",
          dueDate: "2999-12-31",
        },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("rejects a campaign without targets with 422", async () => {
    const { POST } = await campaigns();
    const res = await POST(
      makeRequest(`${API}/campaigns`, {
        method: "POST",
        body: { name: "x", dueDate: "2999-12-31" },
      }),
    );
    expect(res.status).toBe(422);
  });

  it("passes a 403 from the role gate through", async () => {
    h.withAuth.mockResolvedValue(new Response(null, { status: 403 }));
    const { POST } = await campaigns();
    const res = await POST(
      makeRequest(`${API}/campaigns`, { method: "POST", body: {} }),
    );
    expect(res.status).toBe(403);
  });

  it("returns a campaign with its responses and controls, and 404 for an unknown one", async () => {
    const { GET } = await campaign();
    mockDb.select
      .mockReturnValueOnce(chainable([{ ...CAMPAIGN, status: "active" }]))
      .mockReturnValueOnce(
        chainable([
          { id: RESP, response: "acknowledged" },
          { id: "r2", response: "pending" },
        ]),
      )
      .mockReturnValueOnce(chainable([{ id: CTL, title: "Access review" }]));
    const res = await GET(makeRequest(`${API}/campaigns/${ID}`), {
      params: makeParams({ id: ID }),
    });
    expect((await res.json()).data).toMatchObject({
      total: 2,
      confirmed: 1,
      controlCount: 1,
      controls: [{ id: CTL, title: "Access review" }],
    });

    mockDb.select.mockReturnValueOnce(chainable([]));
    const missing = await GET(makeRequest(`${API}/campaigns/${ID}`), {
      params: makeParams({ id: ID }),
    });
    expect(missing.status).toBe(404);
  });

  it("edits and deletes drafts only", async () => {
    const { PUT, DELETE } = await campaign();
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...CAMPAIGN, status: "active" }]),
    );
    const edit = await PUT(
      makeRequest(`${API}/campaigns/${ID}`, {
        method: "PUT",
        body: { name: "New" },
      }),
      { params: makeParams({ id: ID }) },
    );
    expect(edit.status).toBe(409);
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...CAMPAIGN, status: "active" }]),
    );
    const del = await DELETE(
      makeRequest(`${API}/campaigns/${ID}`, { method: "DELETE" }),
      { params: makeParams({ id: ID }) },
    );
    expect(del.status).toBe(409);
  });
});

describe("campaign launch and close", () => {
  const post = async (status: string) => {
    const { POST } = await campaignStatus();
    return POST(
      makeRequest(`${API}/campaigns/${ID}/status`, {
        method: "POST",
        body: { status },
      }),
      { params: makeParams({ id: ID }) },
    );
  };

  it("creates one response per user and notifies each user", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([CAMPAIGN]))
      .mockReturnValueOnce(
        chainable([{ userId: "u1" }, { userId: "u2" }, { userId: "u1" }]),
      );
    mockDb.update.mockReturnValueOnce(
      chainable([{ ...CAMPAIGN, status: "active" }]),
    );
    const responses = chainable([]);
    const notes = chainable([]);
    mockDb.insert.mockReturnValueOnce(responses).mockReturnValueOnce(notes);

    const res = await post("active");
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      recipientCount: 2,
      total: 2,
      storedStatus: "active",
    });
    const rows = (responses.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(rows).toEqual([
      { campaignId: ID, userId: "u1", response: "pending" },
      { campaignId: ID, userId: "u2", response: "pending" },
    ]);
    const mails = (notes.values as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(mails).toHaveLength(2);
    expect(mails[0].templateData).toMatchObject({
      bodyKey: "policy_attestation_requested",
      bodyParams: { campaignName: "Annual attestation", dueDate: "2999-12-31" },
    });
  });

  it("does not launch a campaign that reaches nobody", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([CAMPAIGN]))
      .mockReturnValueOnce(chainable([]));
    const res = await post("active");
    expect(res.status).toBe(422);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("does not launch a campaign past its due date", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...CAMPAIGN, dueDate: "2020-01-01" }]),
    );
    const res = await post("active");
    expect(res.status).toBe(422);
  });

  it("expires open requests when an active campaign closes", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...CAMPAIGN, status: "active" }]),
    );
    const expire = chainable([]);
    mockDb.update
      .mockReturnValueOnce(expire)
      .mockReturnValueOnce(chainable([{ ...CAMPAIGN, status: "completed" }]));
    const res = await post("completed");
    expect(res.status).toBe(200);
    expect((expire.set as ReturnType<typeof vi.fn>).mock.calls[0][0]).toEqual({
      response: "expired",
    });
  });

  it("refuses to complete a draft and 404s an unknown campaign", async () => {
    mockDb.select.mockReturnValueOnce(chainable([CAMPAIGN]));
    expect((await post("completed")).status).toBe(409);
    mockDb.select.mockReturnValueOnce(chainable([]));
    expect((await post("active")).status).toBe(404);
  });
});

describe("my attestation requests", () => {
  it("lists the caller's requests, open ones first, with their controls", async () => {
    mockDb.select
      .mockReturnValueOnce(
        chainable([
          { id: "a", response: "acknowledged", controlIds: [] },
          { id: "b", response: "pending", controlIds: [CTL] },
        ]),
      )
      .mockReturnValueOnce(chainable([{ id: CTL, title: "Access review" }]));
    const { GET } = await myResponses();
    const res = await GET(makeRequest(`${API}/my-responses`));
    const data = (await res.json()).data as Array<{
      id: string;
      controls: unknown[];
      controlIds?: unknown;
    }>;
    expect(data.map((r) => r.id)).toEqual(["b", "a"]);
    expect(data[0]).toMatchObject({
      controls: [{ id: CTL, title: "Access review" }],
    });
    expect(data[0]!.controlIds).toBeUndefined();
  });

  const answer = async (body: unknown) => {
    const { POST } = await myResponse();
    return POST(
      makeRequest(`${API}/my-responses/${RESP}`, { method: "POST", body }),
      { params: makeParams({ id: RESP }) },
    );
  };
  const OWN = {
    id: RESP,
    userId: "user-1",
    response: "pending",
    campaignId: ID,
    campaignName: "Annual attestation",
    campaignStatus: "active",
    campaignOwner: "owner-1",
    dueDate: "2999-12-31",
  };

  it("records an attestation and completes the campaign with the last answer", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([OWN]))
      .mockReturnValueOnce(chainable([])); // nothing pending any more
    mockDb.update
      .mockReturnValueOnce(chainable([{ id: RESP, response: "acknowledged" }]))
      .mockReturnValueOnce(chainable([{ id: ID }]));
    const res = await answer({ response: "acknowledged" });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      response: "acknowledged",
      campaignCompleted: true,
    });
  });

  it("treats someone else's request as absent", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...OWN, userId: "user-9" }]),
    );
    expect((await answer({ response: "acknowledged" })).status).toBe(404);
  });

  it("refuses a second answer and an answer on a closed campaign", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...OWN, response: "acknowledged" }]),
    );
    expect((await answer({ response: "acknowledged" })).status).toBe(409);
    mockDb.select.mockReturnValueOnce(
      chainable([{ ...OWN, campaignStatus: "completed" }]),
    );
    expect((await answer({ response: "acknowledged" })).status).toBe(409);
  });

  it("asks for a reason when declining", async () => {
    expect((await answer({ response: "declined" })).status).toBe(422);
  });

  it("follows a decline up with a task and a notification for the owner", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([OWN]))
      .mockReturnValueOnce(chainable([{ name: "Jonas", email: "j@x.test" }]))
      .mockReturnValueOnce(chainable([{ id: "still-open" }]));
    mockDb.update.mockReturnValueOnce(
      chainable([
        { id: RESP, response: "declined", comment: "Two accounts unclear" },
      ]),
    );
    const taskInsert = chainable([{ id: "task-1" }]);
    const noteInsert = chainable([]);
    mockDb.insert
      .mockReturnValueOnce(taskInsert)
      .mockReturnValueOnce(noteInsert);
    const res = await answer({
      response: "declined",
      comment: "Two accounts unclear",
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      followUpTaskId: "task-1",
      campaignCompleted: false,
    });
    const taskRow = (taskInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(taskRow).toMatchObject({
      assigneeId: "owner-1",
      description: "Two accounts unclear",
      sourceEntityType: "attestation_campaign",
      sourceEntityId: ID,
      tags: ["attestation-declined"],
    });
    const note = (noteInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(note).toMatchObject({
      userId: "owner-1",
      templateData: {
        bodyKey: "attestation_declined",
        bodyParams: { userName: "Jonas", comment: "Two accounts unclear" },
      },
    });
  });

  it("creates no follow-up for a confirmation", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([OWN]))
      .mockReturnValueOnce(chainable([{ id: "still-open" }]));
    mockDb.update.mockReturnValueOnce(
      chainable([{ id: RESP, response: "acknowledged", comment: null }]),
    );
    const res = await answer({ response: "acknowledged" });
    expect(res.status).toBe(200);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});
