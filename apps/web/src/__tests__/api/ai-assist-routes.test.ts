// AI-Assist endpoints — RBAC + validation + AI-mock contract tests.
//
// Covers the three routes added by the AI-assist feature:
//   POST /api/v1/ai/draft-policy
//   POST /api/v1/ai/suggest-controls
//   POST /api/v1/ai/explain-gap
//
// Branches per route: 401 (unauthenticated), 422 (Zod body), 503 (no AI
// provider configured), 404 (entity not found), happy path with a mocked
// AI router, and 422 when the AI returns unparseable JSON.
//
// Pattern follows risks-create-rbac.test.ts (getter-based mocks so each
// test drives its own branch).
//
// [ARCTOS-FULL-2026-08-31 · OP-109] Each of the three `describe` blocks had
// a `beforeAll` that warmed the route up once with a 90 s time limit —
// necessary because a cold route import under coverage instrumentation blows
// the 15 s time limit of a single test. Under load this hook once did not
// suffice, and in vitest a failed `beforeAll` **skips** the tests of its
// block: ten tests showed up as skipped in the summary and looked like a
// deliberate omission. Exactly the confusion that S11-02 describes.
//
// The warm-up is therefore no longer a hook but a shared promise per route
// (`routeModule`) that each test awaits itself, with the time limit on the
// `describe`. A slow import now makes the test slow; a failed one makes it
// red. Both are visible; a skip was not.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeMockDb, chainable, type MockDb } from "./helpers/mock-context";

let mockDb: MockDb;
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();
const rateLimitMock = vi.fn();
const aiCompleteMock = vi.fn();
const getAvailableProvidersMock = vi.fn();
const getEmbeddingProviderMock = vi.fn();
const generateEmbeddingMock = vi.fn();

vi.mock("@grc/db", () => ({
  get db() {
    return mockDb;
  },
  // Table stubs — imports must resolve; shapes are irrelevant because
  // the drizzle-orm helpers are no-op mocked below.
  catalog: {},
  catalogEntry: {},
  controlCatalog: {},
  controlCatalogEntry: {},
  aiPromptLog: {},
  risk: {},
  control: {},
  riskControl: {},
  soaEntry: {},
}));

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  withAuditContext: vi.fn(async (_ctx: unknown, fn: () => Promise<unknown>) =>
    fn(),
  ),
  paginate: vi.fn(() => ({
    page: 1,
    limit: 10,
    offset: 0,
    searchParams: new URLSearchParams(),
  })),
  paginatedResponse: vi.fn((data: unknown) =>
    Response.json({ data, total: 0, page: 1, limit: 10 }),
  ),
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@/lib/rate-limit", () => ({
  get rateLimit() {
    return rateLimitMock;
  },
  LIMITS: {
    DEFAULT: { capacity: 300, windowSeconds: 60 },
    AI_ASSIST: { capacity: 10, windowSeconds: 60 },
    COPILOT: { capacity: 30, windowSeconds: 60 },
  },
  getClientIp: vi.fn(() => "127.0.0.1"),
}));

// [ARCTOS-FULL-2026-08-31 / WP6] The three routes no longer call
// `aiComplete()` directly but `aiCompleteGoverned()` — the central call
// point with policy check, output validation and logging. The mock
// reproduces exactly this behaviour so that the existing cases still hold
// unchanged:
//   * `getAvailableProvidersMock` empty -> AiPolicyViolationError
//     (`no_provider_configured`) -> 503
//   * `outputSchema` fails             -> AiOutputInvalidError -> 422
// The real error classes come from the real module so that the
// `instanceof` check in `_shared/ai-route.ts` applies.
vi.mock("@grc/ai", async () => {
  const actual = await vi.importActual<typeof import("@grc/ai")>("@grc/ai");
  return {
    ...actual,
    get aiComplete() {
      return aiCompleteMock;
    },
    aiCompleteGoverned: async (req: {
      parse?: (raw: string) => unknown;
      outputSchema?: {
        safeParse: (v: unknown) => { success: boolean; data?: unknown };
      };
    }) => {
      if ((getAvailableProvidersMock() ?? []).length === 0) {
        // [OP-261] The REAL error from `policy.ts`, not a home-made one
        // with its own text. Previously this read
        // `message: "Es ist kein KI-Provider konfiguriert."` ("No AI
        // provider is configured.") — shorter than what the application
        // really throws, and without `operatorHint`. A dummy that is more
        // harmless than the original cannot test the difference this is
        // about: this branch handed the names of the provider environment
        // variables to every signed-in account, and the dummy would never
        // have shown that.
        throw actual.noProviderConfiguredError();
      }
      const resp = await aiCompleteMock(req);
      const raw = req.parse ? req.parse(resp.text) : resp.text;
      let data: unknown = raw;
      if (req.outputSchema) {
        const parsed = req.outputSchema.safeParse(raw);
        if (!parsed.success || parsed.data === undefined) {
          throw new actual.AiOutputInvalidError(
            "The model output does not match the expected schema.",
            String(resp.text ?? "").slice(0, 300),
          );
        }
        data = parsed.data;
      }
      return {
        data,
        text: resp.text,
        provider: resp.provider ?? "ollama",
        model: resp.model ?? "test-model",
        usage: resp.usage,
        latencyMs: 1,
        egressLogId: null,
        promptSha256: "0".repeat(64),
        policy: actual.defaultPolicySnapshot("org-1"),
        disclosure: {
          feature: "test",
          aiGenerated: true,
          provider: resp.provider ?? "ollama",
          model: resp.model ?? "test-model",
          processing: "local",
          processingCountry: "DE",
          processingController: "self-hosted",
          thirdCountryTransfer: false,
          egressMode: "any_configured",
          policySource: "operator_default",
          notice: "AI-generated suggestion.",
          humanReviewRequired: true,
        },
      };
    },
    loadOrgAiPolicy: async (orgId: string) => ({
      ...actual.defaultPolicySnapshot(orgId),
      requireTransparencyNotice: true,
    }),
    get getAvailableProviders() {
      return getAvailableProvidersMock;
    },
    get getEmbeddingProvider() {
      return getEmbeddingProviderMock;
    },
    get generateEmbedding() {
      return generateEmbeddingMock;
    },
    // Prompt builders: minimal message arrays — the real builders are
    // covered by packages/ai/tests/ai-assist-prompts.test.ts.
    buildPolicyDraftPrompt: vi.fn(() => [
      { role: "system", content: "s" },
      { role: "user", content: "u" },
    ]),
    buildControlAdvisorPrompt: vi.fn(() => [
      { role: "system", content: "s" },
      { role: "user", content: "u" },
    ]),
    buildGapExplanationPrompt: vi.fn(() => [
      { role: "system", content: "s" },
      { role: "user", content: "u" },
    ]),
    safeJsonParse: (text: string) => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    },
  };
});

vi.mock("drizzle-orm", () => {
  const noop = () => ({}) as unknown;
  return {
    eq: noop,
    and: noop,
    isNull: noop,
    inArray: noop,
    desc: noop,
    asc: noop,
    count: noop,
    sql: noop,
    or: noop,
  };
});

const AUTH_CTX = {
  session: { user: { id: "user-1" } },
  orgId: "org-1",
  userId: "user-1",
};

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const UUID_FOREIGN = "99999999-9999-4999-8999-999999999999";

function post(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function aiText(obj: unknown) {
  return {
    text: JSON.stringify(obj),
    provider: "ollama",
    model: "test-model",
    usage: { inputTokens: 100, outputTokens: 200 },
  };
}

beforeEach(() => {
  mockDb = makeMockDb();
  withAuthMock.mockReset();
  requireModuleMock.mockReset();
  rateLimitMock.mockReset();
  aiCompleteMock.mockReset();
  getAvailableProvidersMock.mockReset();
  getEmbeddingProviderMock.mockReset();
  generateEmbeddingMock.mockReset();

  withAuthMock.mockResolvedValue(AUTH_CTX);
  requireModuleMock.mockResolvedValue(undefined);
  rateLimitMock.mockResolvedValue({
    allowed: true,
    remaining: 9,
    retryAfterSeconds: 0,
  });
  getAvailableProvidersMock.mockReturnValue(["ollama"]);
  // Default: no embedding provider → suggest-controls uses the
  // token-overlap fallback, keeping the pre-embedding tests untouched.
  getEmbeddingProviderMock.mockReturnValue(null);
});

// ─────────────────────────────────────────────────────────────────
// POST /api/v1/ai/draft-policy
// ─────────────────────────────────────────────────────────────────

describe("POST /api/v1/ai/draft-policy", { timeout: 90_000 }, () => {
  const validBody = {
    catalogEntryIds: [UUID_A],
    documentCategory: "policy",
    language: "de",
    context: "Test org",
  };

  // Imported once, awaited by every test: the cold import costs seconds
  // under instrumentation, and a failure there is a failure of the test,
  // not a skip (OP-109).
  const routeModule = import("../../app/api/v1/ai/draft-policy/route");

  async function call(body: unknown) {
    const { POST } = await routeModule;
    return POST(post("http://localhost/api/v1/ai/draft-policy", body));
  }

  it("returns 401 when not authenticated", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const res = await call(validBody);
    expect(res.status).toBe(401);
  });

  it("gates on the dms module", async () => {
    requireModuleMock.mockResolvedValue(
      Response.json({ error: "Module disabled" }, { status: 404 }),
    );
    const res = await call(validBody);
    expect(res.status).toBe(404);
    expect(requireModuleMock).toHaveBeenCalledWith("dms", "org-1", "POST");
  });

  it("returns 429 when the rate limit is exhausted", async () => {
    rateLimitMock.mockResolvedValue({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    });
    const res = await call(validBody);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
  });

  it("returns 422 for an invalid body", async () => {
    const res = await call({
      catalogEntryIds: [],
      documentCategory: "policy",
      language: "de",
    });
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error).toBe("Validation failed");
    expect(aiCompleteMock).not.toHaveBeenCalled();
  });

  it("returns 422 for more than 20 catalog entries", async () => {
    const res = await call({
      ...validBody,
      catalogEntryIds: Array.from({ length: 21 }, () => UUID_A),
    });
    expect(res.status).toBe(422);
  });

  it("returns 503 when no AI provider is configured", async () => {
    getAvailableProvidersMock.mockReturnValue([]);
    const res = await call(validBody);
    expect(res.status).toBe(503);
    const json = await res.json();
    // [WP6] Error responses of the AI routes are RFC 7807 (problem+json)
    // instead of `{ error }` — uniformly via `_shared/ai-route.ts`.
    expect(json.detail).toMatch(/provider/i);
    expect(json.code).toBe("no_provider_configured");
    expect(aiCompleteMock).not.toHaveBeenCalled();
  });

  it("returns 404 when no catalog entries match", async () => {
    // default mockDb select resolves to []
    const res = await call(validBody);
    expect(res.status).toBe(404);
  });

  it("returns the validated draft on the happy path", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          id: UUID_A,
          code: "A.5.1",
          name: "Policies for information security",
          nameDe: "Informationssicherheitsrichtlinien",
          description: "desc",
          descriptionDe: "Beschreibung",
          frameworkName: "ISO 27001:2022 Annex A",
        },
      ]),
    );
    aiCompleteMock.mockResolvedValue(
      aiText({
        title: "Informationssicherheitsrichtlinie",
        content: "## Zweck\n...",
        coveredRequirements: ["A.5.1"],
      }),
    );

    const res = await call(validBody);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.title).toBe("Informationssicherheitsrichtlinie");
    expect(json.data.coveredRequirements).toEqual(["A.5.1"]);
    expect(json.data.provider).toBe("ollama");
    // Usage was logged to ai_prompt_log
    // [WP6] The route no longer writes `ai_prompt_log` itself — that is
    // done by `aiCompleteGoverned` together with `ai_egress_log`. Instead
    // of counting inserts, this checks the transparency notice that has
    // been delivered with EVERY AI response since S05-12.
    expect(json.data.aiDisclosure).toMatchObject({
      aiGenerated: true,
      provider: expect.any(String),
      processing: expect.stringMatching(/local|third_country/),
    });
  });

  it("returns 422 when the AI response is not parseable JSON", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          id: UUID_A,
          code: "A.5.1",
          name: "n",
          nameDe: null,
          description: null,
          descriptionDe: null,
          frameworkName: "ISO",
        },
      ]),
    );
    aiCompleteMock.mockResolvedValue({
      text: "Sorry, I cannot produce JSON today.",
      provider: "ollama",
      model: "test-model",
    });

    const res = await call(validBody);
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(`${json.title} ${json.detail}`).toMatch(/unusable|expected format/i);
  });

  it("returns 502 when the AI provider throws", async () => {
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          id: UUID_A,
          code: "A.5.1",
          name: "n",
          nameDe: null,
          description: null,
          descriptionDe: null,
          frameworkName: "ISO",
        },
      ]),
    );
    aiCompleteMock.mockRejectedValue(
      new Error("connect ECONNREFUSED ollama.internal:11434"),
    );
    const res = await call(validBody);
    expect(res.status).toBe(502);

    // The response no longer carries the provider's message. It was not
    // a stack trace and the path is authenticated — but it names
    // hostnames, ports and occasionally table and column names that a
    // tenant user does not need to see. The full text is in the log
    // (`component: "ai-route"`), see `_shared/ai-route.ts`.
    const json = await res.json();
    expect(JSON.stringify(json)).not.toContain("ECONNREFUSED");
    expect(JSON.stringify(json)).not.toContain("ollama.internal");
    expect(json.detail).toMatch(/cannot be reached/i);
    // [OP-532] The page shows the catalogue sentence of this code.
    expect(json.detailCode).toBe("ai_provider_unavailable");
  });
});

// ─────────────────────────────────────────────────────────────────
// POST /api/v1/ai/suggest-controls
// ─────────────────────────────────────────────────────────────────

describe("POST /api/v1/ai/suggest-controls", { timeout: 90_000 }, () => {
  const validBody = { riskId: UUID_A };

  // Imported once, awaited by every test: the cold import costs seconds
  // under instrumentation, and a failure there is a failure of the test,
  // not a skip (OP-109).
  const routeModule = import("../../app/api/v1/ai/suggest-controls/route");

  async function call(body: unknown) {
    const { POST } = await routeModule;
    return POST(post("http://localhost/api/v1/ai/suggest-controls", body));
  }

  function queueRiskAndControls() {
    // 1st select: the risk
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          id: UUID_A,
          title: "Ransomware attack",
          description: "Encryption of file shares",
          riskCategory: "security",
          riskScoreInherent: 20,
          riskScoreResidual: 12,
        },
      ]),
    );
    // 2nd select: already linked controls
    mockDb.select.mockReturnValueOnce(chainable([]));
    // 3rd select: org control pool
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          id: UUID_B,
          title: "Endpoint detection and response",
          description: "EDR on all endpoints against ransomware encryption",
          controlType: "detective",
          status: "implemented",
        },
      ]),
    );
  }

  it("returns 401 when not authenticated", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const res = await call(validBody);
    expect(res.status).toBe(401);
  });

  it("gates on the erm module", async () => {
    requireModuleMock.mockResolvedValue(
      Response.json({ error: "Module disabled" }, { status: 404 }),
    );
    const res = await call(validBody);
    expect(res.status).toBe(404);
    expect(requireModuleMock).toHaveBeenCalledWith("erm", "org-1", "POST");
  });

  it("returns 422 for an invalid body", async () => {
    const res = await call({ riskId: "not-a-uuid" });
    expect(res.status).toBe(422);
    expect(aiCompleteMock).not.toHaveBeenCalled();
  });

  it("returns 503 when no AI provider is configured", async () => {
    getAvailableProvidersMock.mockReturnValue([]);
    const res = await call(validBody);
    expect(res.status).toBe(503);
  });

  it("returns 404 when the risk does not exist in the org", async () => {
    const res = await call(validBody);
    expect(res.status).toBe(404);
  });

  it("returns validated suggestions and drops foreign control IDs", async () => {
    queueRiskAndControls();
    aiCompleteMock.mockResolvedValue(
      aiText({
        suggestions: [
          {
            type: "link_existing",
            controlId: UUID_B,
            reason: "EDR erkennt Ransomware-Aktivität",
          },
          {
            // hallucinated ID — must be filtered server-side
            type: "link_existing",
            controlId: UUID_FOREIGN,
            reason: "made up",
          },
          {
            type: "create_new",
            title: "Offline-Backup-Konzept",
            description: "3-2-1-Backups mit Offline-Kopie",
            controlType: "corrective",
            reason: "Wiederherstellung nach Verschlüsselung",
          },
        ],
      }),
    );

    const res = await call(validBody);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.suggestions).toHaveLength(2);
    const linkSuggestion = json.data.suggestions.find(
      (s: { type: string }) => s.type === "link_existing",
    );
    expect(linkSuggestion.controlId).toBe(UUID_B);
    expect(linkSuggestion.controlTitle).toBe("Endpoint detection and response");
    // [WP6] The route no longer writes `ai_prompt_log` itself — that is
    // done by `aiCompleteGoverned` together with `ai_egress_log`. Instead
    // of counting inserts, this checks the transparency notice that has
    // been delivered with EVERY AI response since S05-12.
    expect(json.data.aiDisclosure).toMatchObject({
      aiGenerated: true,
      provider: expect.any(String),
      processing: expect.stringMatching(/local|third_country/),
    });
  });

  it("returns 422 when the AI response is not parseable JSON", async () => {
    queueRiskAndControls();
    aiCompleteMock.mockResolvedValue({
      text: "no json here",
      provider: "ollama",
      model: "test-model",
    });
    const res = await call(validBody);
    expect(res.status).toBe(422);
  });

  // ── Embedding path (control_embedding, migration 0377) ──────────

  const EMBEDDING_PROVIDER = {
    provider: "openai" as const,
    model: "text-embedding-3-small",
  };

  function queueRiskAndLinkedOnly() {
    // 1st select: the risk
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          id: UUID_A,
          title: "Ransomware attack",
          description: "Encryption of file shares",
          riskCategory: "security",
          riskScoreInherent: 20,
          riskScoreResidual: 12,
        },
      ]),
    );
    // 2nd select: already linked controls
    mockDb.select.mockReturnValueOnce(chainable([]));
  }

  it("ranks candidates via pgvector when the org has synced embeddings", async () => {
    getEmbeddingProviderMock.mockReturnValue(EMBEDDING_PROVIDER);
    generateEmbeddingMock.mockResolvedValue([0.1, 0.2, 0.3]);
    queueRiskAndLinkedOnly();
    // db.execute #1: embedding count for org+model, #2: cosine top-N
    mockDb.execute.mockResolvedValueOnce([{ n: 1 }]).mockResolvedValueOnce([
      {
        id: UUID_B,
        title: "Endpoint detection and response",
        description: "EDR on all endpoints",
        controlType: "detective",
        status: "implemented",
        score: 0.91,
      },
    ]);
    aiCompleteMock.mockResolvedValue(
      aiText({
        suggestions: [
          {
            type: "link_existing",
            controlId: UUID_B,
            reason: "EDR erkennt Ransomware-Aktivität",
          },
        ],
      }),
    );

    const res = await call(validBody);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.suggestions).toHaveLength(1);
    expect(json.data.suggestions[0].controlId).toBe(UUID_B);
    expect(json.data.suggestions[0].controlTitle).toBe(
      "Endpoint detection and response",
    );
    // Query embedding generated over the risk text with the pinned provider
    expect(generateEmbeddingMock).toHaveBeenCalledTimes(1);
    expect(generateEmbeddingMock).toHaveBeenCalledWith(
      expect.stringContaining("Ransomware attack"),
      EMBEDDING_PROVIDER,
    );
    // Embedding path used → NO token-overlap pool query (only risk + linked)
    expect(mockDb.select).toHaveBeenCalledTimes(2);
  });

  it("falls back to token overlap when the org has no embeddings yet", async () => {
    getEmbeddingProviderMock.mockReturnValue(EMBEDDING_PROVIDER);
    queueRiskAndControls(); // risk, linked, control pool
    mockDb.execute.mockResolvedValueOnce([{ n: 0 }]); // count → none synced
    aiCompleteMock.mockResolvedValue(
      aiText({
        suggestions: [
          {
            type: "link_existing",
            controlId: UUID_B,
            reason: "EDR erkennt Ransomware-Aktivität",
          },
        ],
      }),
    );

    const res = await call(validBody);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.suggestions[0].controlId).toBe(UUID_B);
    expect(generateEmbeddingMock).not.toHaveBeenCalled();
    // Fallback pool query ran → 3 selects
    expect(mockDb.select).toHaveBeenCalledTimes(3);
  });

  it("falls back to token overlap when the embedding call fails", async () => {
    getEmbeddingProviderMock.mockReturnValue(EMBEDDING_PROVIDER);
    generateEmbeddingMock.mockRejectedValue(new Error("provider down"));
    queueRiskAndControls();
    mockDb.execute.mockResolvedValueOnce([{ n: 5 }]);
    aiCompleteMock.mockResolvedValue(
      aiText({
        suggestions: [
          {
            type: "link_existing",
            controlId: UUID_B,
            reason: "EDR erkennt Ransomware-Aktivität",
          },
        ],
      }),
    );

    const res = await call(validBody);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.suggestions[0].controlId).toBe(UUID_B);
    expect(mockDb.select).toHaveBeenCalledTimes(3);
  });
});

// ─────────────────────────────────────────────────────────────────
// POST /api/v1/ai/explain-gap
// ─────────────────────────────────────────────────────────────────

describe("POST /api/v1/ai/explain-gap", { timeout: 90_000 }, () => {
  const validBody = { soaEntryId: UUID_A };

  // Imported once, awaited by every test: the cold import costs seconds
  // under instrumentation, and a failure there is a failure of the test,
  // not a skip (OP-109).
  const routeModule = import("../../app/api/v1/ai/explain-gap/route");

  async function call(body: unknown) {
    const { POST } = await routeModule;
    return POST(post("http://localhost/api/v1/ai/explain-gap", body));
  }

  function queueSoaAndRequirement() {
    // 1st select: SoA entry
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          id: UUID_A,
          catalogEntryId: UUID_B,
          controlId: null,
          applicability: "applicable",
          implementation: "not_implemented",
          applicabilityJustification: "in scope",
          implementationNotes: null,
        },
      ]),
    );
    // 2nd select: typed control_catalog_entry requirement
    mockDb.select.mockReturnValueOnce(
      chainable([
        {
          code: "A.8.7",
          titleDe: "Schutz vor Schadsoftware",
          titleEn: "Protection against malware",
          descriptionDe: "Beschreibung",
          descriptionEn: "Description",
          framework: "ISO 27001:2022 Annex A",
        },
      ]),
    );
  }

  it("returns 401 when not authenticated", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const res = await call(validBody);
    expect(res.status).toBe(401);
  });

  it("gates on the isms module", async () => {
    requireModuleMock.mockResolvedValue(
      Response.json({ error: "Module disabled" }, { status: 404 }),
    );
    const res = await call(validBody);
    expect(res.status).toBe(404);
    expect(requireModuleMock).toHaveBeenCalledWith("isms", "org-1", "POST");
  });

  it("returns 422 when neither soaEntryId nor catalogEntryId is given", async () => {
    const res = await call({});
    expect(res.status).toBe(422);
  });

  it("returns 422 when both soaEntryId and catalogEntryId are given", async () => {
    const res = await call({ soaEntryId: UUID_A, catalogEntryId: UUID_B });
    expect(res.status).toBe(422);
  });

  it("returns 503 when no AI provider is configured", async () => {
    getAvailableProvidersMock.mockReturnValue([]);
    const res = await call(validBody);
    expect(res.status).toBe(503);
  });

  it("returns 404 when the SoA entry does not exist in the org", async () => {
    const res = await call(validBody);
    expect(res.status).toBe(404);
  });

  it("returns the validated explanation on the happy path", async () => {
    queueSoaAndRequirement();
    aiCompleteMock.mockResolvedValue(
      aiText({
        explanation: "A.8.7 verlangt Malware-Schutz auf allen Endpunkten.",
        suggestedSteps: ["AV/EDR ausrollen", "Signatur-Updates", "Awareness"],
        suggestedEvidence: ["EDR-Report", "Update-Log", "Schulungsnachweis"],
      }),
    );

    const res = await call(validBody);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.requirement.code).toBe("A.8.7");
    expect(json.data.suggestedSteps).toHaveLength(3);
    expect(json.data.suggestedEvidence).toHaveLength(3);
    expect(json.data.soaEntryId).toBe(UUID_A);
    // [WP6] The route no longer writes `ai_prompt_log` itself — that is
    // done by `aiCompleteGoverned` together with `ai_egress_log`. Instead
    // of counting inserts, this checks the transparency notice that has
    // been delivered with EVERY AI response since S05-12.
    expect(json.data.aiDisclosure).toMatchObject({
      aiGenerated: true,
      provider: expect.any(String),
      processing: expect.stringMatching(/local|third_country/),
    });
  });

  it("returns 422 when the AI response is not parseable JSON", async () => {
    queueSoaAndRequirement();
    aiCompleteMock.mockResolvedValue({
      text: "```not json```",
      provider: "ollama",
      model: "test-model",
    });
    const res = await call(validBody);
    expect(res.status).toBe(422);
  });
});

// ─────────────────────────────────────────────────────────────────────
// [OP-261] The 503 branch now separates two recipients
// ─────────────────────────────────────────────────────────────────────
//
// Previously both were in ONE string: the state ("no provider enabled")
// and the instructions for the operator (the names of the environment
// variables). `aiErrorResponse` receives an error, not a role, and returned
// the whole string as `detail` — to every signed-in account, across all AI
// routes.
//
// As with its neighbours, the role check runs via `ctx.roles`
// (`ai/router/health/route.ts:61`); the separation lives in `policy.ts`.
describe(
  "OP-261 — the names of the provider variables",
  { timeout: 90_000 },
  () => {
    const validBody = {
      catalogEntryIds: [UUID_A],
      documentCategory: "policy",
      language: "de",
      context: "Test org",
    };

    const routeModule = import("../../app/api/v1/ai/draft-policy/route");

    async function callAs(roles: string[]) {
      withAuthMock.mockResolvedValue({ ...AUTH_CTX, roles });
      getAvailableProvidersMock.mockReturnValue([]);
      const { POST } = await routeModule;
      const res = await POST(
        post("http://localhost/api/v1/ai/draft-policy", validBody),
      );
      return { res, json: (await res.json()) as { detail?: string } };
    }

    // The names individually, not as one pattern: if one drops out, the
    // failure should say which.
    const PROVIDER_VARIABLES = [
      "OLLAMA_BASE_URL",
      "LMSTUDIO_BASE_URL",
      "ANTHROPIC_API_KEY",
      "OPENAI_API_KEY",
      "GOOGLE_AI_API_KEY",
      "CLAUDE_CLI_ENABLED",
    ];

    it("does not name them to an ordinary account", async () => {
      const { res, json } = await callAs(["risk_manager"]);

      expect(res.status).toBe(503);
      // The state stays visible — that is the point of the separation, not
      // a quieter response.
      expect(json.detail).toMatch(/No AI provider/i);
      expect(json.detail).toMatch(/administration/i);
      for (const name of PROVIDER_VARIABLES) {
        expect(json.detail, name).not.toContain(name);
      }
    });

    it("names them to the administration", async () => {
      const { res, json } = await callAs(["admin"]);

      expect(res.status).toBe(503);
      expect(json.detail).toMatch(/No AI provider/i);
      for (const name of PROVIDER_VARIABLES) {
        expect(json.detail, name).toContain(name);
      }
    });

    it("stays silent when the role is not passed through at all", async () => {
      // The default of `aiErrorResponse` without `opts`: a call site that
      // forgets the context gets the NARROWER response. A forgotten
      // parameter should withhold something, not blurt something out.
      const { res, json } = await callAs([]);

      expect(res.status).toBe(503);
      for (const name of PROVIDER_VARIABLES) {
        expect(json.detail, name).not.toContain(name);
      }
    });
  },
);
