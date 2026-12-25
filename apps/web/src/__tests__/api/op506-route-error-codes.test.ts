// [OP-506] Domain errors of the ISO-27001-start modules carry a stable
// `detailCode` the client translates (apiErrors.details in common.json),
// while status and the English `error` text stay exactly as before. A sample
// across the modules: TPRM (questionnaire review, templates), ERM (RCSA),
// audit (exception reports), DPMS (deletion requests), ISMS (management
// review), ICS (controls) and the module guard's preview mode.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { MANAGEMENT_REVIEW_ITEM_CATEGORIES } from "@grc/shared";
import deCommon from "../../../messages/de/common.json";
import enCommon from "../../../messages/en/common.json";
import { chainable, getMockDb, resetMockDb } from "./helpers/db-proxy";
import { makeParams, makeRequest } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("./helpers/db-proxy");
  return dbMockFactory();
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", async () => {
  const { getMockDb: current } = await import("./helpers/db-proxy");
  return {
    get withAuth() {
      return withAuthMock;
    },
    withAuditContext: vi.fn(
      async (_ctx: unknown, fn: (tx: unknown) => unknown) => fn(current()),
    ),
    PaginationError: class PaginationError extends Error {},
  };
});

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const OTHER_USER = "44444444-4444-4444-8444-444444444444";
const AUTH = {
  session: { user: { id: USER_ID, email: "u@example.com" } },
  orgId: ORG_ID,
  userId: USER_ID,
};

const de = deCommon.apiErrors.details as Record<string, string>;
const en = enCommon.apiErrors.details as Record<string, string>;

/** Each select() call answers the next queued result. */
function queueSelects(results: unknown[][]) {
  let i = 0;
  getMockDb().select.mockImplementation(() => chainable(results[i++] ?? []));
}

function setFindFirst(table: string, row: unknown) {
  getMockDb().query = new Proxy(
    {},
    {
      get: (_t, p) =>
        p === table
          ? { findFirst: vi.fn().mockResolvedValue(row), findMany: vi.fn() }
          : undefined,
    },
  ) as never;
}

async function expectCoded(
  res: Response,
  status: number,
  error: string,
  detailCode: string,
  extra: Record<string, unknown> = {},
) {
  expect(res.status).toBe(status);
  const body = (await res.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ error, detailCode, ...extra });
  expect(de[detailCode], `de sentence for ${detailCode}`).toBeTruthy();
  expect(en[detailCode], `en sentence for ${detailCode}`).toBeTruthy();
  expect(de[detailCode]).not.toBe(en[detailCode]);
}

beforeEach(() => {
  resetMockDb();
  vi.clearAllMocks();
  withAuthMock.mockResolvedValue(AUTH);
  requireModuleMock.mockResolvedValue(null);
});

const ctxFor = (id = ID) => ({ params: makeParams({ id }) });

describe("TPRM: due-diligence review", () => {
  async function accept() {
    const { POST } = await import("@/app/api/v1/dd-sessions/[id]/accept/route");
    return (await POST(
      makeRequest(`http://localhost/api/v1/dd-sessions/${ID}/accept`, {
        method: "POST",
      }),
      ctxFor(),
    )) as Response;
  }

  it("an already accepted questionnaire answers already_accepted", async () => {
    setFindFirst("ddSession", {
      id: ID,
      orgId: ORG_ID,
      status: "submitted",
      acceptedAt: new Date(),
    });
    await expectCoded(
      await accept(),
      409,
      "The questionnaire has already been accepted",
      "already_accepted",
      { code: "already_accepted" },
    );
  });

  it("a session that was not submitted answers not_submitted", async () => {
    setFindFirst("ddSession", {
      id: ID,
      orgId: ORG_ID,
      status: "in_progress",
      acceptedAt: null,
    });
    await expectCoded(
      await accept(),
      409,
      "Only a submitted questionnaire can be accepted (status: in_progress)",
      "not_submitted",
      { code: "not_submitted" },
    );
  });
});

describe("TPRM: questionnaire templates", () => {
  async function addSection() {
    const { POST } =
      await import("@/app/api/v1/questionnaire-templates/[id]/sections/route");
    return (await POST(
      makeRequest(
        `http://localhost/api/v1/questionnaire-templates/${ID}/sections`,
        {
          method: "POST",
          body: { title: "Section" },
        },
      ),
      ctxFor(),
    )) as Response;
  }

  it("a published template answers only_draft_editable", async () => {
    setFindFirst("questionnaireTemplate", { id: ID, status: "published" });
    await expectCoded(
      await addSection(),
      400,
      "Only draft templates can be modified",
      "only_draft_editable",
    );
  });

  it("a module in preview mode answers module_read_only via the classifier", async () => {
    requireModuleMock.mockResolvedValue(
      Response.json(
        { error: "Module in preview mode — read-only access" },
        { status: 403 },
      ),
    );
    await expectCoded(
      await addSection(),
      403,
      "Module in preview mode — read-only access",
      "module_read_only",
    );
  });
});

describe("ERM: RCSA campaign results", () => {
  it("results of an open campaign answer results_not_computed", async () => {
    queueSelects([[{ id: ID, orgId: ORG_ID, status: "active" }], []]);
    const { GET } =
      await import("@/app/api/v1/rcsa/campaigns/[id]/results/route");
    const res = (await GET(
      makeRequest(`http://localhost/api/v1/rcsa/campaigns/${ID}/results`),
      ctxFor(),
    )) as Response;
    await expectCoded(
      res,
      404,
      "Results not yet computed. Close the campaign first.",
      "results_not_computed",
    );
  });
});

describe("Audit: exception reports", () => {
  it("reopening an unresolved exception answers exception_not_resolved", async () => {
    queueSelects([[{ isResolved: false }]]);
    const { POST } =
      await import("@/app/api/v1/exception-reports/[id]/reopen/route");
    const res = (await POST(
      makeRequest(`http://localhost/api/v1/exception-reports/${ID}/reopen`, {
        method: "POST",
        body: { reason: "recurred" },
      }),
      ctxFor(),
    )) as Response;
    await expectCoded(
      res,
      422,
      "The exception is not resolved",
      "exception_not_resolved",
    );
  });
});

describe("DPMS: deletion requests", () => {
  async function transition(to: string) {
    const { POST } =
      await import("@/app/api/v1/dpms/deletion-requests/[id]/transition/route");
    return (await POST(
      makeRequest(
        `http://localhost/api/v1/dpms/deletion-requests/${ID}/transition`,
        { method: "POST", body: { to } },
      ),
      ctxFor(),
    )) as Response;
  }

  it("the creator approving their own request answers segregation_of_duties", async () => {
    queueSelects([
      [
        {
          id: ID,
          orgId: ORG_ID,
          status: "pending_approval",
          createdBy: USER_ID,
        },
      ],
    ]);
    await expectCoded(
      await transition("approved"),
      403,
      "The creator of a deletion request cannot approve it",
      "segregation_of_duties",
      { code: "segregation_of_duties" },
    );
  });

  it("a status transition the lifecycle does not allow answers invalid_transition", async () => {
    queueSelects([
      [{ id: ID, orgId: ORG_ID, status: "closed", createdBy: OTHER_USER }],
    ]);
    await expectCoded(
      await transition("approved"),
      409,
      "Transition from closed to approved is not allowed",
      "invalid_transition",
    );
  });
});

describe("ISMS: management review", () => {
  it("adding an item to a completed review answers record_locked", async () => {
    queueSelects([[{ id: ID, status: "completed" }]]);
    const { POST } = await import("@/app/api/v1/isms/reviews/[id]/items/route");
    const res = (await POST(
      makeRequest(`http://localhost/api/v1/isms/reviews/${ID}/items`, {
        method: "POST",
        body: {
          category: MANAGEMENT_REVIEW_ITEM_CATEGORIES[0],
          content: "Finding",
        },
      }),
      ctxFor(),
    )) as Response;
    await expectCoded(res, 422, "Review is read-only", "record_locked");
  });
});

describe("ICS: controls", () => {
  it("an owner outside the organisation answers related_not_in_org", async () => {
    queueSelects([[]]);
    const { POST } = await import("@/app/api/v1/controls/route");
    const res = (await POST(
      makeRequest("http://localhost/api/v1/controls", {
        method: "POST",
        body: {
          title: "Access review",
          controlType: "preventive",
          ownerId: OTHER_USER,
        },
      }),
      undefined,
    )) as Response;
    await expectCoded(
      res,
      422,
      "Owner not found in this organization",
      "related_not_in_org",
    );
  });
});
