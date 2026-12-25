// AI Router Health Endpoint (Wave-21-B1)
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-14, S05-10]
//
// The contract of this route changed in three places; this file follows
// suit and pins the new promise:
//
//  1. `privacyTierRouting` no longer exists. The old matrix was made up:
//     `localPreferred.find(...) ?? "ollama"` reported
//     `confidential: "ollama"` even when Ollama was not configured at
//     all — while `aiComplete()` routed the same request to the cloud.
//     Replaced by `effectiveRouting`, which is derived from
//     `selectProvider()` (the same function that decides when it
//     matters) and reports `null` **plus a reason** when a tier cannot be
//     served.
//  2. `?probe=true` is admin-only. Previously every authenticated user,
//     including `viewer`, triggered a completion against EVERY configured
//     provider.
//  3. Provider error texts go to `admin` only.

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";

const withAuthMock = vi.fn();
const rateLimitMock = vi.fn();
const aiCompleteWithFailoverMock = vi.fn(async () => ({
  text: "ok",
  provider: "ollama",
  model: "x",
}));

vi.mock("@grc/ai", async () => {
  const actual = await vi.importActual<typeof import("@grc/ai")>("@grc/ai");
  return {
    ...actual,
    getAvailableProviders: () => ["claude_cli", "ollama"],
    getDefaultProvider: () => "claude_cli",
    loadOrgAiPolicy: async (orgId: string) => ({
      ...actual.defaultPolicySnapshot(orgId),
      requireTransparencyNotice: true,
    }),
    aiCompleteWithFailover: aiCompleteWithFailoverMock,
  };
});

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  PaginationError: class extends Error {
    constructor(
      public field: string,
      public value: string,
      public reason: string,
    ) {
      super(`pagination: ${field}`);
    }
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...a: unknown[]) => rateLimitMock(...a),
  LIMITS: { AI_ASSIST: { capacity: 10, windowSeconds: 60 } },
  getClientIp: () => "127.0.0.1",
}));

const VALID_UUID = "11111111-1111-1111-1111-111111111111";

function authedCtx(roles: string[] = []) {
  return {
    session: { user: { id: VALID_UUID } },
    orgId: VALID_UUID,
    userId: VALID_UUID,
    roles,
  };
}

async function callHealth(url: string) {
  const { GET } = await import("../../app/api/v1/ai/router/health/route");
  return GET(new Request(url), undefined as never);
}

describe("GET /api/v1/ai/router/health", () => {
  // [OP-307] Load the route once, before the first test. Its cold import
  // pulls in the real @grc/ai (via importActual above) and through it all of
  // @grc/shared; measured on 2026-10-21 at ~14 s for @grc/ai alone outside
  // vitest, and above 30 s inside it -- the first test timed out locally as
  // well as in CI. A warm module cache leaves each test its own budget.
  beforeAll(async () => {
    await import("../../app/api/v1/ai/router/health/route");
  }, 180_000);

  beforeEach(() => {
    withAuthMock.mockReset();
    withAuthMock.mockResolvedValue(authedCtx(["admin"]));
    rateLimitMock.mockReset();
    rateLimitMock.mockResolvedValue({
      allowed: true,
      remaining: 9,
      retryAfterSeconds: 0,
    });
    aiCompleteWithFailoverMock.mockClear();
  });

  it("returns 200 with provider list + effective routing", async () => {
    const res = await callHealth("http://localhost/api/v1/ai/router/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      asOf: expect.any(String),
      egressMode: expect.any(String),
      providers: expect.any(Array),
    });
    expect(body.data.providers.length).toBeGreaterThan(0);
    expect(body.data.effectiveRouting).toMatchObject({
      standard: expect.any(Object),
      personalData: expect.any(Object),
    });
  });

  it("routes personal data to a local model when one is available", async () => {
    const res = await callHealth("http://localhost/api/v1/ai/router/health");
    const body = await res.json();
    expect(body.data.effectiveRouting.personalData.provider).toMatch(
      /ollama|lmstudio/,
    );
    expect(body.data.effectiveRouting.personalData.placement).toBe("local");
    expect(body.data.privacyRoutingEffective).toBe(true);
  });

  it("every provider entry names status, admissibility and jurisdiction", async () => {
    const res = await callHealth("http://localhost/api/v1/ai/router/health");
    const body = await res.json();
    for (const p of body.data.providers) {
      expect(p).toMatchObject({
        name: expect.any(String),
        configured: expect.any(Boolean),
        permitted: expect.any(Boolean),
        placement: expect.stringMatching(/local|third_country/),
        country: expect.any(String),
        status: expect.stringMatching(
          /healthy|degraded|unconfigured|blocked|unknown/,
        ),
        model: expect.any(String),
      });
    }
  });

  it("?probe=true is reserved for administrators (S05-10)", async () => {
    withAuthMock.mockResolvedValue(authedCtx(["viewer"]));
    const res = await callHealth(
      "http://localhost/api/v1/ai/router/health?probe=true",
    );
    expect(res.status).toBe(403);
    // Not a single provider contact for a non-admin.
    expect(aiCompleteWithFailoverMock).not.toHaveBeenCalled();
  });

  it("?probe=true as admin measures latency per admissible provider", async () => {
    const res = await callHealth(
      "http://localhost/api/v1/ai/router/health?probe=true",
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.probe).toBe(true);
    const probed = body.data.providers.filter(
      (p: { configured: boolean; permitted: boolean }) =>
        p.configured && p.permitted,
    );
    expect(probed.length).toBeGreaterThan(0);
    for (const p of probed) {
      expect(p.latencyMs).toBeTypeOf("number");
    }
  });

  it("?probe=true respects the rate limit", async () => {
    rateLimitMock.mockResolvedValue({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 42,
    });
    const res = await callHealth(
      "http://localhost/api/v1/ai/router/health?probe=true",
    );
    expect(res.status).toBe(429);
    expect(aiCompleteWithFailoverMock).not.toHaveBeenCalled();
  });

  it("returns 401 when not authenticated", async () => {
    withAuthMock.mockResolvedValue(
      Response.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const res = await callHealth("http://localhost/api/v1/ai/router/health");
    expect(res.status).toBe(401);
  });
});
