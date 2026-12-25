// [OP-475] POST /api/v1/questionnaire-templates/:id/archive and /duplicate.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, getMockDb, resetMockDb } from "./helpers/db-proxy";
import { makeParams, makeRequest } from "./helpers/mock-context";
import { copyName, remapCondition } from "@/lib/tprm/questionnaire-copy";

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
const TEMPLATE_ID = "77777777-7777-4777-8777-777777777777";
const AUTH = {
  session: { user: { id: USER_ID, email: "a@example.com" } },
  orgId: ORG_ID,
  userId: USER_ID,
};

function template(overrides: Record<string, unknown> = {}) {
  return {
    id: TEMPLATE_ID,
    orgId: ORG_ID,
    name: "Supplier security",
    description: "Annual review",
    version: 3,
    status: "published",
    targetTier: "critical",
    targetTopics: ["isms"],
    scoringModel: {},
    isDefault: true,
    totalMaxScore: 40,
    estimatedMinutes: 30,
    deletedAt: null,
    ...overrides,
  };
}

function setTemplate(row: unknown) {
  getMockDb().query = {
    questionnaireTemplate: {
      findFirst: vi.fn().mockResolvedValue(row),
      findMany: vi.fn(),
    },
  } as never;
}

beforeEach(() => {
  resetMockDb();
  vi.clearAllMocks();
  withAuthMock.mockResolvedValue(AUTH);
  requireModuleMock.mockResolvedValue(null);
});

async function archive(id = TEMPLATE_ID) {
  const { POST } =
    await import("@/app/api/v1/questionnaire-templates/[id]/archive/route");
  return (await POST(
    makeRequest(
      `http://localhost/api/v1/questionnaire-templates/${id}/archive`,
      {
        method: "POST",
      },
    ),
    { params: makeParams({ id }) },
  )) as Response;
}

describe("POST /questionnaire-templates/:id/archive", () => {
  it("moves a published template to archived", async () => {
    setTemplate(template());
    const sets: unknown[] = [];
    getMockDb().update.mockImplementation(() => {
      const chain = chainable([template({ status: "archived" })]);
      (chain.set as ReturnType<typeof vi.fn>).mockImplementation((v) => {
        sets.push(v);
        return chain;
      });
      return chain;
    });
    const res = await archive();
    expect(res.status).toBe(200);
    expect(sets[0]).toMatchObject({ status: "archived" });
    const json = (await res.json()) as { data: { status: string } };
    expect(json.data.status).toBe("archived");
  });

  it("refuses an already archived template with 409", async () => {
    setTemplate(template({ status: "archived" }));
    expect((await archive()).status).toBe(409);
    expect(getMockDb().update).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown template and 422 for a malformed id", async () => {
    setTemplate(undefined);
    expect((await archive()).status).toBe(404);
    expect((await archive("abc")).status).toBe(422);
  });

  it("requires the admin role and an enabled module", async () => {
    withAuthMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await archive()).status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith("admin");
    requireModuleMock.mockResolvedValueOnce(
      new Response(null, { status: 404 }),
    );
    expect((await archive()).status).toBe(404);
  });
});

async function duplicate(body?: unknown, id = TEMPLATE_ID) {
  const { POST } =
    await import("@/app/api/v1/questionnaire-templates/[id]/duplicate/route");
  return (await POST(
    makeRequest(
      `http://localhost/api/v1/questionnaire-templates/${id}/duplicate`,
      { method: "POST", body },
    ),
    { params: makeParams({ id }) },
  )) as Response;
}

describe("POST /questionnaire-templates/:id/duplicate", () => {
  it("copies template, sections and questions as a new draft", async () => {
    setTemplate(template());
    const db = getMockDb();
    let selectCall = 0;
    db.select.mockImplementation(() =>
      chainable(
        selectCall++ === 0
          ? [
              {
                id: "s-old",
                titleDe: "A",
                titleEn: "A",
                sortOrder: 0,
                weight: "1.0",
              },
            ]
          : [
              {
                id: "q-a",
                sectionId: "s-old",
                questionType: "yes_no",
                questionDe: "Frage A",
                questionEn: "Question A",
                options: [],
                conditionalOn: null,
                sortOrder: 0,
                maxScore: 5,
              },
              {
                id: "q-b",
                sectionId: "s-old",
                questionType: "text",
                questionDe: "Frage B",
                questionEn: "Question B",
                options: [],
                conditionalOn: {
                  questionId: "q-a",
                  operator: "eq",
                  value: "yes",
                },
                sortOrder: 1,
                maxScore: 0,
              },
            ],
      ),
    );
    const inserts: unknown[] = [];
    db.insert.mockImplementation(() => {
      const chain = chainable([
        { id: "t-new", name: "Supplier security (Copy)", status: "draft" },
      ]);
      (chain.values as ReturnType<typeof vi.fn>).mockImplementation((v) => {
        inserts.push(v);
        return chain;
      });
      return chain;
    });

    const res = await duplicate();
    expect(res.status).toBe(201);
    const [tpl, sections, questions] = inserts as [
      Record<string, unknown>,
      Array<Record<string, unknown>>,
      Array<Record<string, unknown>>,
    ];
    expect(tpl).toMatchObject({
      orgId: ORG_ID,
      name: "Supplier security (Copy)",
      status: "draft",
      version: 1,
      isDefault: false,
      createdBy: USER_ID,
    });
    expect(sections).toHaveLength(1);
    expect(sections[0]!.templateId).toBe("t-new");
    expect(sections[0]!.id).not.toBe("s-old");
    expect(questions).toHaveLength(2);
    expect(questions[0]!.sectionId).toBe(sections[0]!.id);
    // The condition follows the copied question, not the original.
    expect(
      (questions[1]!.conditionalOn as { questionId: string }).questionId,
    ).toBe(questions[0]!.id);
    const json = (await res.json()) as {
      data: { sectionCount: number; questionCount: number };
    };
    expect(json.data).toMatchObject({ sectionCount: 1, questionCount: 2 });
  });

  it("uses a given name", async () => {
    setTemplate(template());
    const inserts: unknown[] = [];
    getMockDb().insert.mockImplementation(() => {
      const chain = chainable([{ id: "t-new" }]);
      (chain.values as ReturnType<typeof vi.fn>).mockImplementation((v) => {
        inserts.push(v);
        return chain;
      });
      return chain;
    });
    expect((await duplicate({ name: "Supplier security 2027" })).status).toBe(
      201,
    );
    expect(inserts[0]).toMatchObject({ name: "Supplier security 2027" });
  });

  it("validates the body (422)", async () => {
    setTemplate(template());
    expect((await duplicate({ name: "" })).status).toBe(422);
    expect((await duplicate("{broken")).status).toBe(422);
  });

  it("answers 404 for an unknown template", async () => {
    setTemplate(undefined);
    expect((await duplicate()).status).toBe(404);
    expect(getMockDb().insert).not.toHaveBeenCalled();
  });

  it("refuses a read-only role", async () => {
    withAuthMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await duplicate()).status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith("admin", "risk_manager");
  });
});

describe("questionnaire copy helpers", () => {
  it("keeps the copy name within 500 characters", () => {
    expect(copyName("A")).toBe("A (Copy)");
    expect(copyName("x".repeat(500))).toHaveLength(500);
  });

  it("drops a condition that points outside the template", () => {
    const map = new Map([["a", "a2"]]);
    expect(remapCondition({ questionId: "a", value: 1 }, map)).toEqual({
      questionId: "a2",
      value: 1,
    });
    expect(remapCondition({ questionId: "z" }, map)).toBeNull();
    expect(remapCondition(null, map)).toBeNull();
  });
});
