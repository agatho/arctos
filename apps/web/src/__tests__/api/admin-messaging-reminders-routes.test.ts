// [OP-470] Messaging integrations, reminder rules and the workflow-entity
// registry — route contract. The webhook URL is a credential: it is sealed
// before it is stored and only a mask ever leaves the server; the test
// action performs exactly one delivery to the stored URL and records the
// outcome.

import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { randomBytes } from "crypto";
import {
  dbFns,
  ID,
  ORG_ID,
  params,
  req,
  requireModuleMock,
  reset,
  state,
  USER_ID,
} from "./helpers/admin-workflows-mock";

const deliverMock = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@grc/db", async () =>
  (await import("./helpers/admin-workflows-mock")).dbModule(),
);
vi.mock("@grc/auth", async () =>
  (await import("./helpers/admin-workflows-mock")).authModule(),
);
vi.mock("drizzle-orm", async () =>
  (await import("./helpers/admin-workflows-mock")).drizzleModule(),
);
vi.mock("@/lib/api", async (importOriginal) =>
  (await import("./helpers/admin-workflows-mock")).apiModule(
    await importOriginal(),
  ),
);
vi.mock("@grc/shared/lib/messaging-delivery", () => ({
  deliverMessagingMessage: deliverMock,
}));

const NOW = new Date("2026-10-01T10:00:00Z");
const SLACK_URL =
  "https://hooks.slack.com/services/T000/B000/abcdefghijklmnopqrstWXYZ";

beforeAll(() => {
  process.env.SECRET_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

beforeEach(() => {
  vi.clearAllMocks();
  reset();
  deliverMock.mockReset();
});

async function sealed(url: string): Promise<string> {
  const { sealSecret } = await import("@grc/shared");
  return sealSecret(url) as string;
}

async function integration(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    orgId: ORG_ID,
    provider: "slack",
    name: "GRC alerts",
    webhookUrl: await sealed(SLACK_URL),
    channelId: "#grc",
    isActive: true,
    lastSentAt: null,
    errorCount: 0,
    createdAt: NOW,
    createdBy: USER_ID,
    eventTypes: ["reminder.triggered"],
    ...overrides,
  };
}

describe("/api/v1/messaging/integrations", () => {
  it("lists integrations with the webhook URL masked", async () => {
    state.selects = [[await integration()], [{ value: 1 }]];
    const { GET } = await import("@/app/api/v1/messaging/integrations/route");
    const res = await GET(req("/messaging/integrations"), undefined as never);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("abcdefghijklmnop");
    const [dto] = JSON.parse(text).data;
    expect(dto).toMatchObject({
      provider: "slack",
      channel: "#grc",
      webhookUrlMasked: "https://hooks.slack.com/…WXYZ",
    });
    expect(dto).not.toHaveProperty("webhookUrl");
  });

  it("refuses a Slack integration with a non-Slack URL", async () => {
    const { POST } = await import("@/app/api/v1/messaging/integrations/route");
    const res = await POST(
      req("/messaging/integrations", {
        method: "POST",
        body: {
          provider: "slack",
          name: "x",
          webhookUrl: "https://example.com/hook",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("refuses a webhook to a private address", async () => {
    const { POST } = await import("@/app/api/v1/messaging/integrations/route");
    const res = await POST(
      req("/messaging/integrations", {
        method: "POST",
        body: {
          provider: "webhook",
          name: "x",
          webhookUrl: "http://169.254.169.254/latest",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("stores the URL sealed, never in plain text", async () => {
    state.selects = [[]];
    state.writes = [[await integration()]];
    const { POST } = await import("@/app/api/v1/messaging/integrations/route");
    const res = await POST(
      req("/messaging/integrations", {
        method: "POST",
        body: {
          provider: "slack",
          name: "GRC alerts",
          webhookUrl: SLACK_URL,
          eventTypes: ["reminder.triggered"],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    const stored = state.values[0] as { webhookUrl: string };
    expect(stored.webhookUrl.startsWith("v1:")).toBe(true);
    expect(stored.webhookUrl).not.toContain("hooks.slack.com");
    expect(await res.text()).not.toContain("abcdefghijklmnop");
  });

  it("refuses a duplicate name with 409", async () => {
    state.selects = [[{ id: ID }]];
    const { POST } = await import("@/app/api/v1/messaging/integrations/route");
    const res = await POST(
      req("/messaging/integrations", {
        method: "POST",
        body: { provider: "slack", name: "GRC alerts", webhookUrl: SLACK_URL },
      }),
      undefined as never,
    );
    expect(res.status).toBe(409);
  });

  it("answers 404 for an unknown integration", async () => {
    state.selects = [[]];
    const { PATCH } =
      await import("@/app/api/v1/messaging/integrations/[id]/route");
    const res = await PATCH(
      req(`/messaging/integrations/${ID}`, {
        method: "PATCH",
        body: { isActive: false },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(404);
  });

  it("tests the stored URL and records the success", async () => {
    deliverMock.mockResolvedValue({
      ok: true,
      httpStatus: 200,
      responseTimeMs: 42,
      error: null,
    });
    state.selects = [[await integration({ errorCount: 3 })]];
    state.writes = [[await integration({ errorCount: 0, lastSentAt: NOW })]];
    const { POST } =
      await import("@/app/api/v1/messaging/integrations/[id]/test/route");
    const res = await POST(
      req(`/messaging/integrations/${ID}/test`, { method: "POST" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(deliverMock).toHaveBeenCalledTimes(1);
    expect(deliverMock.mock.calls[0]?.[0]).toEqual({
      provider: "slack",
      webhookUrl: SLACK_URL,
    });
    expect(state.sets[0]).toMatchObject({ errorCount: 0 });
    const body = await res.json();
    expect(body.data).toMatchObject({ success: true, statusCode: 200 });
    expect(JSON.stringify(body)).not.toContain("abcdefghijklmnop");
  });

  it("reports a failed delivery and counts the error", async () => {
    deliverMock.mockResolvedValue({
      ok: false,
      httpStatus: 404,
      responseTimeMs: 12,
      error: "HTTP 404",
    });
    state.selects = [[await integration()]];
    state.writes = [[await integration({ errorCount: 1 })]];
    const { POST } =
      await import("@/app/api/v1/messaging/integrations/[id]/test/route");
    const res = await POST(
      req(`/messaging/integrations/${ID}/test`, { method: "POST" }),
      params({ id: ID }),
    );
    const body = await res.json();
    expect(body.data).toMatchObject({ success: false, error: "HTTP 404" });
    expect(state.sets[0]).toHaveProperty("errorCount");
    expect(state.sets[0]).not.toHaveProperty("lastSentAt");
  });
});

describe("/api/v1/reminders/rules", () => {
  function reminder(overrides: Record<string, unknown> = {}) {
    return {
      id: ID,
      orgId: ORG_ID,
      name: "Review due",
      entityType: "risk",
      conditionField: "review_date",
      conditionType: "days_before_due",
      conditionValue: 7,
      channel: "in_app",
      template: null,
      isActive: true,
      lastExecuted: null,
      createdAt: NOW,
      createdBy: USER_ID,
      ...overrides,
    };
  }

  it("lists rules with their structured condition", async () => {
    state.selects = [[reminder()], [{ value: 1 }]];
    const { GET } = await import("@/app/api/v1/reminders/rules/route");
    const res = await GET(req("/reminders/rules"), undefined as never);
    expect(res.status).toBe(200);
    expect((await res.json()).data[0]).toMatchObject({
      conditionType: "days_before_due",
      conditionField: "review_date",
      conditionValue: 7,
      channel: "in_app",
    });
  });

  it("refuses a condition on a field that is not a date", async () => {
    const { POST } = await import("@/app/api/v1/reminders/rules/route");
    const res = await POST(
      req("/reminders/rules", {
        method: "POST",
        body: {
          name: "x",
          entityType: "risk",
          conditionType: "days_before_due",
          conditionField: "title",
          conditionValue: 3,
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("refuses an owner channel for records without an owner", async () => {
    const { POST } = await import("@/app/api/v1/reminders/rules/route");
    const res = await POST(
      req("/reminders/rules", {
        method: "POST",
        body: {
          name: "x",
          entityType: "asset",
          conditionType: "days_overdue",
          conditionField: "latest_audit_date",
          conditionValue: 30,
          channel: "email",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("creates a rule; a no-activity rule always measures updated_at", async () => {
    state.writes = [
      [
        reminder({
          conditionType: "no_activity",
          conditionField: "updated_at",
        }),
      ],
    ];
    const { POST } = await import("@/app/api/v1/reminders/rules/route");
    const res = await POST(
      req("/reminders/rules", {
        method: "POST",
        body: {
          name: "Stale risks",
          entityType: "risk",
          conditionType: "no_activity",
          conditionField: "updated_at",
          conditionValue: 90,
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(state.values[0]).toMatchObject({
      conditionField: "updated_at",
      conditionValue: 90,
    });
  });

  it("re-validates a change against the stored rule", async () => {
    state.selects = [[reminder({ entityType: "asset", channel: "slack" })]];
    const { PATCH } = await import("@/app/api/v1/reminders/rules/[id]/route");
    const res = await PATCH(
      req(`/reminders/rules/${ID}`, {
        method: "PATCH",
        body: { channel: "in_app" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(422);
    expect(state.calls.update).toBe(0);
  });

  it("answers 404 for deleting an unknown rule", async () => {
    state.writes = [[]];
    const { DELETE } = await import("@/app/api/v1/reminders/rules/[id]/route");
    const res = await DELETE(
      req(`/reminders/rules/${ID}`, { method: "DELETE" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(404);
  });
});

describe("/api/v1/workflow-entities", () => {
  it("lists the addressable entity types with their fields", async () => {
    const { GET } = await import("@/app/api/v1/workflow-entities/route");
    const res = await GET(req("/workflow-entities"), undefined as never);
    expect(res.status).toBe(200);
    const types = (await res.json()).data as Array<{
      type: string;
      fields: Array<{ name: string }>;
    }>;
    expect(types.map((t) => t.type)).toContain("risk");
    expect(
      types.find((t) => t.type === "risk")?.fields.map((f) => f.name),
    ).toContain("review_date");
  });

  it("refuses an unknown entity type with 422", async () => {
    const { GET } =
      await import("@/app/api/v1/workflow-entities/[type]/records/route");
    const res = await GET(
      req("/workflow-entities/user/records"),
      params({ type: "user" }),
    );
    expect(res.status).toBe(422);
  });

  it("answers 404 when the entity's module is disabled", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } =
      await import("@/app/api/v1/workflow-entities/[type]/records/route");
    const res = await GET(
      req("/workflow-entities/risk/records"),
      params({ type: "risk" }),
    );
    expect(res.status).toBe(404);
    expect(requireModuleMock).toHaveBeenCalledWith("erm", ORG_ID, "GET");
    expect(dbFns.listWorkflowEntityRecords).not.toHaveBeenCalled();
  });

  it("lists records matching the search", async () => {
    dbFns.listWorkflowEntityRecords.mockResolvedValue([
      { id: ID, label: "Supplier outage" },
    ]);
    const { GET } =
      await import("@/app/api/v1/workflow-entities/[type]/records/route");
    const res = await GET(
      req("/workflow-entities/risk/records?q=outage"),
      params({ type: "risk" }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual([
      { id: ID, label: "Supplier outage" },
    ]);
    expect(dbFns.listWorkflowEntityRecords).toHaveBeenCalledWith(
      expect.anything(),
      ORG_ID,
      "risk",
      "outage",
      50,
    );
  });
});
