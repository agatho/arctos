// [ARCTOS-FULL-2026-08-31 / WP6]
//
// `aiCompleteGoverned` — the central call site. Tested are the guarantees
// that all 23 routes inherit from it:
//   * policy violation -> no provider contact, log entry
//     `outcome='blocked'`
//   * unusable output -> AiOutputInvalidError, NOTHING is returned,
//     log entry `outcome='invalid_output'`
//   * success -> transparency notice with provider, jurisdiction and
//     third-country flag
//
// The log writes go through an injected `logDb` adapter; the database is
// not touched.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const callOllamaMock = vi.fn();
const callOpenAIMock = vi.fn();
const callClaudeApiMock = vi.fn();
const callClaudeCliMock = vi.fn();
const callGeminiMock = vi.fn();
const callLmStudioMock = vi.fn();

vi.mock("../src/providers/ollama", () => ({
  callOllama: (...a: unknown[]) => callOllamaMock(...a),
}));
vi.mock("../src/providers/openai", () => ({
  callOpenAI: (...a: unknown[]) => callOpenAIMock(...a),
}));
vi.mock("../src/providers/claude-api", () => ({
  callClaudeApi: (...a: unknown[]) => callClaudeApiMock(...a),
}));
vi.mock("../src/providers/claude-cli", () => ({
  callClaudeCli: (...a: unknown[]) => callClaudeCliMock(...a),
}));
vi.mock("../src/providers/gemini", () => ({
  callGemini: (...a: unknown[]) => callGeminiMock(...a),
}));
vi.mock("../src/providers/lmstudio", () => ({
  callLmStudio: (...a: unknown[]) => callLmStudioMock(...a),
}));

// `@grc/db` is imported dynamically in governed.ts. The mock prevents a
// connection pool from being set up.
vi.mock("@grc/db", () => ({ db: { execute: vi.fn(async () => []) } }));

import { defaultPolicySnapshot } from "../src/policy";
import type { LoadedOrgAiPolicy } from "../src/org-policy";
import { z } from "zod";

const AI_ENV_KEYS = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GOOGLE_AI_API_KEY",
  "OLLAMA_BASE_URL",
  "OLLAMA_ENABLED",
  "LMSTUDIO_BASE_URL",
  "LMSTUDIO_ENABLED",
  "CLAUDE_CLI_ENABLED",
  "CLAUDE_CLI_PATH",
  "AI_DEFAULT_PROVIDER",
];
const ORIGINAL: Record<string, string | undefined> = {};

function policy(over: Partial<LoadedOrgAiPolicy> = {}): LoadedOrgAiPolicy {
  return {
    ...defaultPolicySnapshot("11111111-1111-1111-1111-111111111111"),
    requireTransparencyNotice: true,
    ...over,
  };
}

/** Collects the log INSERTs instead of writing them to the DB. */
function recordingLogDb() {
  const statements: string[] = [];
  return {
    statements,
    db: {
      execute: async (q: unknown) => {
        const text = JSON.stringify(q);
        statements.push(text);
        return [{ id: "22222222-2222-2222-2222-222222222222" }];
      },
    },
  };
}

beforeEach(() => {
  for (const k of AI_ENV_KEYS) ORIGINAL[k] = process.env[k];
  for (const k of AI_ENV_KEYS) delete process.env[k];
  for (const m of [
    callOllamaMock,
    callOpenAIMock,
    callClaudeApiMock,
    callClaudeCliMock,
    callGeminiMock,
    callLmStudioMock,
  ]) {
    m.mockReset();
  }
});

afterEach(() => {
  for (const k of AI_ENV_KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(ORIGINAL)) {
    if (v !== undefined) process.env[k] = v;
  }
  vi.resetModules();
});

describe("aiCompleteGoverned", () => {
  it("blocks and calls NO provider when the policy forbids it", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const { aiCompleteGoverned } = await import("../src/governed");
    const log = recordingLogDb();

    await expect(
      aiCompleteGoverned({
        feature: "ai.suggest_controls",
        orgId: "11111111-1111-1111-1111-111111111111",
        messages: [{ role: "user", content: "x" }],
        policy: policy({ egressMode: "local_only" }),
        logDb: log.db as never,
      }),
    ).rejects.toMatchObject({ name: "AiPolicyViolationError" });

    expect(callOpenAIMock).not.toHaveBeenCalled();
    // The rejected call is logged too — the proof that fail-closed took
    // effect is part of the duty to provide evidence.
    expect(log.statements.join(" ")).toContain("ai_egress_log");
    expect(log.statements.join(" ")).toContain("blocked");
  });

  it("returns NOTHING for output that violates the schema", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    callOpenAIMock.mockResolvedValue({
      text: '{"relevanceScore": "sehr hoch"}',
      provider: "openai",
      model: "gpt-4o",
    });
    const { aiCompleteGoverned } = await import("../src/governed");
    const log = recordingLogDb();

    const schema = z.object({ relevanceScore: z.number().int() });

    await expect(
      aiCompleteGoverned({
        feature: "worker.regulatory_relevance_scorer",
        orgId: "11111111-1111-1111-1111-111111111111",
        messages: [{ role: "user", content: "x" }],
        policy: policy(),
        logDb: log.db as never,
        parse: (raw) => JSON.parse(raw),
        outputSchema: schema,
      }),
    ).rejects.toMatchObject({ name: "AiOutputInvalidError" });

    expect(log.statements.join(" ")).toContain("invalid_output");
  });

  it("returns a complete transparency notice on success (third country)", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    callOpenAIMock.mockResolvedValue({
      text: '{"ok": true}',
      provider: "openai",
      model: "gpt-4o",
      usage: { inputTokens: 10, outputTokens: 5 },
    });
    const { aiCompleteGoverned } = await import("../src/governed");
    const log = recordingLogDb();

    const result = await aiCompleteGoverned({
      feature: "ai.draft_policy",
      orgId: "11111111-1111-1111-1111-111111111111",
      messages: [{ role: "user", content: "x" }],
      policy: policy(),
      logDb: log.db as never,
      parse: (raw) => JSON.parse(raw),
      outputSchema: z.object({ ok: z.boolean() }),
    });

    expect(result.data).toEqual({ ok: true });
    expect(result.disclosure).toMatchObject({
      aiGenerated: true,
      provider: "openai",
      processing: "third_country",
      processingCountry: "US",
      thirdCountryTransfer: true,
      humanReviewRequired: true,
    });
    expect(result.disclosure.notice).toContain("OpenAI");
    // Prompt hash instead of prompt text in the log.
    expect(result.promptSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(log.statements.join(" ")).not.toContain("x\\n\\n");
  });

  it("marks local processing as egress-free", async () => {
    process.env.OLLAMA_ENABLED = "true";
    callOllamaMock.mockResolvedValue({
      text: "Antwort",
      provider: "ollama",
      model: "llama3.1:8b",
    });
    const { aiCompleteGoverned } = await import("../src/governed");
    const log = recordingLogDb();

    const result = await aiCompleteGoverned({
      feature: "dpms.ropa_draft_fields",
      orgId: "11111111-1111-1111-1111-111111111111",
      containsPersonalData: true,
      messages: [{ role: "user", content: "ROPA" }],
      policy: policy(),
      logDb: log.db as never,
    });

    expect(result.disclosure.processing).toBe("local");
    expect(result.disclosure.thirdCountryTransfer).toBe(false);
    expect(result.disclosure.notice).toContain(
      "did not leave the installation",
    );
    expect(result.data).toBe("Antwort");
  });

  it("passes the user's choice through only after the policy check", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.GOOGLE_AI_API_KEY = "g-test";
    const { aiCompleteGoverned } = await import("../src/governed");
    const log = recordingLogDb();

    await expect(
      aiCompleteGoverned({
        feature: "bpm.generate_bpmn",
        orgId: "11111111-1111-1111-1111-111111111111",
        messages: [{ role: "user", content: "x" }],
        requestedProvider: "gemini",
        policy: policy({ allowUserProviderChoice: false }),
        logDb: log.db as never,
      }),
    ).rejects.toMatchObject({ code: "user_choice_forbidden" });

    expect(callGeminiMock).not.toHaveBeenCalled();
  });
});
