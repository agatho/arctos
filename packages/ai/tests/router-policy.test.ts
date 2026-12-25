// [ARCTOS-FULL-2026-08-31 / WP6] Acceptance tests of the data sovereignty
// guarantee.
//
// This file covers the two acceptance criteria of the work package:
//   1. Org policy "local only" + no local model → NO cloud call,
//      the request fails visibly.
//   2. A user cannot choose a provider that the policy excludes.
//
// Only the provider functions are mocked; there is not a single real
// network call in this file. The proof of "no cloud call" is therefore
// hard: the mocks count the calls.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const callOllamaMock = vi.fn();
const callLmStudioMock = vi.fn();
const callOpenAIMock = vi.fn();
const callClaudeCliMock = vi.fn();
const callClaudeApiMock = vi.fn();
const callGeminiMock = vi.fn();

vi.mock("../src/providers/ollama", () => ({
  callOllama: (...a: unknown[]) => callOllamaMock(...a),
}));
vi.mock("../src/providers/lmstudio", () => ({
  callLmStudio: (...a: unknown[]) => callLmStudioMock(...a),
}));
vi.mock("../src/providers/openai", () => ({
  callOpenAI: (...a: unknown[]) => callOpenAIMock(...a),
}));
vi.mock("../src/providers/claude-cli", () => ({
  callClaudeCli: (...a: unknown[]) => callClaudeCliMock(...a),
}));
vi.mock("../src/providers/claude-api", () => ({
  callClaudeApi: (...a: unknown[]) => callClaudeApiMock(...a),
}));
vi.mock("../src/providers/gemini", () => ({
  callGemini: (...a: unknown[]) => callGeminiMock(...a),
}));

import {
  defaultPolicySnapshot,
  evaluateProvider,
  modeFromDataResidency,
  selectProvider,
  type OrgAiPolicySnapshot,
} from "../src/policy";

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
  "AI_LOCAL_REGION",
];

const ORIGINAL: Record<string, string | undefined> = {};

function resetEnv() {
  for (const k of AI_ENV_KEYS) delete process.env[k];
}

function policy(over: Partial<OrgAiPolicySnapshot> = {}): OrgAiPolicySnapshot {
  return { ...defaultPolicySnapshot("org-a"), ...over };
}

function allProviderMocks() {
  return [
    callOllamaMock,
    callLmStudioMock,
    callOpenAIMock,
    callClaudeCliMock,
    callClaudeApiMock,
    callGeminiMock,
  ];
}

function cloudProviderMocks() {
  return [callOpenAIMock, callClaudeCliMock, callClaudeApiMock, callGeminiMock];
}

beforeEach(() => {
  for (const k of AI_ENV_KEYS) ORIGINAL[k] = process.env[k];
  resetEnv();
  for (const m of allProviderMocks()) {
    m.mockReset().mockResolvedValue({
      text: "ok",
      provider: "mock",
      model: "mock",
    });
  }
});

afterEach(() => {
  resetEnv();
  for (const [k, v] of Object.entries(ORIGINAL)) {
    if (v !== undefined) process.env[k] = v;
  }
  vi.resetModules();
});

describe("Availability — no provider without an operator decision (S05-02)", () => {
  it("reports an EMPTY provider list WITHOUT any AI variable", async () => {
    const { getAvailableProviders, getDefaultProvider } =
      await import("../src/router");
    // Audit state: ["claude_cli"] — every prompt went to Anthropic without
    // an operator decision.
    expect(getAvailableProviders()).toEqual([]);
    expect(getDefaultProvider()).toBeNull();
  });

  it("enables claude_cli only when explicitly switched on", async () => {
    const { getAvailableProviders } = await import("../src/router");
    process.env.CLAUDE_CLI_ENABLED = "true";
    expect(getAvailableProviders()).toContain("claude_cli");

    resetEnv();
    process.env.CLAUDE_CLI_PATH = "/opt/claude/bin/claude";
    expect(getAvailableProviders()).toContain("claude_cli");

    resetEnv();
    // The old "not false" switch is explicitly NO longer enough.
    process.env.CLAUDE_CLI_ENABLED = "yes";
    expect(getAvailableProviders()).not.toContain("claude_cli");
  });

  it("fails visibly when no provider at all is configured", async () => {
    const { aiComplete } = await import("../src/router");
    await expect(
      aiComplete({ messages: [{ role: "user", content: "x" }] }),
    ).rejects.toMatchObject({
      name: "AiPolicyViolationError",
      code: "no_provider_configured",
    });
    for (const m of allProviderMocks()) expect(m).not.toHaveBeenCalled();
  });
});

describe("Acceptance criterion 1 — local_only without a local model fails", () => {
  it("makes NO cloud call and throws", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.GOOGLE_AI_API_KEY = "g-test";
    process.env.CLAUDE_CLI_ENABLED = "true";
    // No OLLAMA_*, no LMSTUDIO_* → no local model.

    const { aiComplete } = await import("../src/router");

    await expect(
      aiComplete({
        messages: [{ role: "user", content: "Art.-30-Verzeichnistext" }],
        policy: policy({ egressMode: "local_only" }),
      }),
      // No `toBeInstanceOf`: `vi.resetModules()` creates a fresh module
      // instance per test, so class identity is not stable.
    ).rejects.toMatchObject({
      name: "AiPolicyViolationError",
      code: "no_permitted_provider",
    });

    for (const m of cloudProviderMocks()) {
      expect(m).not.toHaveBeenCalled();
    }
    expect(callOllamaMock).not.toHaveBeenCalled();
    expect(callLmStudioMock).not.toHaveBeenCalled();
  });

  it("names the reason and the policy in the error", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const { aiComplete } = await import("../src/router");
    const err = await aiComplete({
      messages: [{ role: "user", content: "x" }],
      policy: policy({ egressMode: "local_only" }),
    }).catch((e) => e);

    expect(err.name).toBe("AiPolicyViolationError");
    expect(err.code).toBe("no_permitted_provider");
    expect(err.egressMode).toBe("local_only");
    expect(String(err.message)).toContain("local_only");
  });

  it("routes normally again with a local model", async () => {
    process.env.OLLAMA_ENABLED = "true";
    process.env.OPENAI_API_KEY = "sk-test";
    const { aiComplete } = await import("../src/router");
    await aiComplete({
      messages: [{ role: "user", content: "x" }],
      policy: policy({ egressMode: "local_only" }),
    });
    expect(callOllamaMock).toHaveBeenCalledOnce();
    expect(callOpenAIMock).not.toHaveBeenCalled();
  });
});

describe("S05-01 — containsPersonalData no longer falls silently into the cloud", () => {
  it("throws instead of falling back to the cloud default", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const { aiComplete } = await import("../src/router");

    // Audit state (scenario 6 of the egress matrix):
    //   containsPersonalData=true -> claude_api  <-- LEAVES THE INSTALLATION
    await expect(
      aiComplete({
        messages: [{ role: "user", content: "ROPA-Text" }],
        containsPersonalData: true,
      }),
    ).rejects.toMatchObject({ code: "no_local_provider" });

    expect(callClaudeApiMock).not.toHaveBeenCalled();
  });

  it("throws even when the caller wants to force a cloud provider", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const { aiComplete } = await import("../src/router");
    await expect(
      aiComplete({
        messages: [{ role: "user", content: "DSFA-Inhalt" }],
        containsPersonalData: true,
        provider: "openai",
        policy: policy({ allowUserProviderChoice: true }),
      }),
    ).rejects.toMatchObject({ code: "no_local_provider" });
    expect(callOpenAIMock).not.toHaveBeenCalled();
  });

  it("uses the local model as soon as one is configured", async () => {
    process.env.OLLAMA_ENABLED = "true";
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const { aiComplete } = await import("../src/router");
    await aiComplete({
      messages: [{ role: "user", content: "ROPA" }],
      containsPersonalData: true,
    });
    expect(callOllamaMock).toHaveBeenCalledOnce();
    expect(callClaudeApiMock).not.toHaveBeenCalled();
  });
});

describe("Acceptance criterion 2 — the user cannot bypass the policy (S05-22)", () => {
  it("rejects any provider choice as long as it is not enabled", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.GOOGLE_AI_API_KEY = "g-test";
    const { aiComplete } = await import("../src/router");

    await expect(
      aiComplete({
        messages: [{ role: "user", content: "Prozessbeschreibung" }],
        provider: "gemini",
        policy: policy({ allowUserProviderChoice: false }),
      }),
    ).rejects.toMatchObject({ code: "user_choice_forbidden" });

    expect(callGeminiMock).not.toHaveBeenCalled();
  });

  it("rejects an enabled provider that violates the policy", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.OLLAMA_ENABLED = "true";
    const { aiComplete } = await import("../src/router");

    await expect(
      aiComplete({
        messages: [{ role: "user", content: "x" }],
        provider: "openai",
        policy: policy({
          allowUserProviderChoice: true,
          egressMode: "eu_only",
        }),
      }),
    ).rejects.toMatchObject({ code: "provider_not_permitted" });

    expect(callOpenAIMock).not.toHaveBeenCalled();
  });

  it("rejects a provider outside the org allowlist", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.GOOGLE_AI_API_KEY = "g-test";
    const { aiComplete } = await import("../src/router");

    await expect(
      aiComplete({
        messages: [{ role: "user", content: "x" }],
        provider: "gemini",
        policy: policy({
          allowUserProviderChoice: true,
          allowedProviders: ["openai"],
        }),
      }),
    ).rejects.toMatchObject({ code: "provider_not_permitted" });
    expect(callGeminiMock).not.toHaveBeenCalled();
  });

  it("lets a permitted choice through", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const { aiComplete } = await import("../src/router");
    await aiComplete({
      messages: [{ role: "user", content: "x" }],
      provider: "openai",
      policy: policy({ allowUserProviderChoice: true }),
    });
    expect(callOpenAIMock).toHaveBeenCalledOnce();
  });
});

describe("S05-03 — data_residency and data_residency_rule are evaluated", () => {
  it("derives the mode eu_only from an EU country code", () => {
    expect(modeFromDataResidency("DE")).toEqual({
      mode: "eu_only",
      source: "data_residency",
    });
    expect(modeFromDataResidency("FR").mode).toBe("eu_only");
    expect(modeFromDataResidency("CH").mode).toBe("eu_only");
    expect(modeFromDataResidency("US").mode).toBe("any_configured");
    expect(modeFromDataResidency(null).mode).toBe("any_configured");
  });

  it("blocks third-country providers under eu_only, allows local ones", () => {
    const p = policy({ egressMode: "eu_only" });
    expect(evaluateProvider("openai", p).allowed).toBe(false);
    expect(evaluateProvider("claude_api", p).allowed).toBe(false);
    expect(evaluateProvider("gemini", p).allowed).toBe(false);
    expect(evaluateProvider("claude_cli", p).allowed).toBe(false);
    expect(evaluateProvider("ollama", p).allowed).toBe(true);
    expect(evaluateProvider("lmstudio", p).allowed).toBe(true);
  });

  it("evaluates a processing rule with deniedRegions (the French subsidiary scenario)", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.GOOGLE_AI_API_KEY = "g-test";
    const { aiComplete } = await import("../src/router");

    const p = policy({
      egressMode: "any_configured",
      residencyRules: [
        {
          name: "Keine Verarbeitung ausserhalb der EU",
          allowedRegions: [],
          deniedRegions: ["us_east"],
          isEnforced: true,
          violationAction: "block",
        },
      ],
    });

    await expect(
      aiComplete({ messages: [{ role: "user", content: "x" }], policy: p }),
    ).rejects.toMatchObject({ code: "no_permitted_provider" });
    expect(callOpenAIMock).not.toHaveBeenCalled();
    expect(callGeminiMock).not.toHaveBeenCalled();
  });

  it("ignores a rule with isEnforced = false", () => {
    const p = policy({
      residencyRules: [
        {
          name: "Entwurf",
          allowedRegions: [],
          deniedRegions: ["us_east"],
          isEnforced: false,
          violationAction: "block",
        },
      ],
    });
    expect(evaluateProvider("openai", p).allowed).toBe(true);
  });

  it("reports violation_action <> block as a warning instead of a rejection", () => {
    const p = policy({
      residencyRules: [
        {
          name: "Nur protokollieren",
          allowedRegions: [],
          deniedRegions: ["us_east"],
          isEnforced: true,
          violationAction: "warn",
        },
      ],
    });
    const verdict = evaluateProvider("openai", p);
    expect(verdict.allowed).toBe(true);
    expect(verdict.warnings.join(" ")).toContain("Nur protokollieren");
  });

  it("switches AI features off completely for egress_mode = disabled", async () => {
    process.env.OLLAMA_ENABLED = "true";
    const { aiComplete } = await import("../src/router");
    await expect(
      aiComplete({
        messages: [{ role: "user", content: "x" }],
        policy: policy({ egressMode: "disabled" }),
      }),
    ).rejects.toMatchObject({ code: "ai_disabled" });
    expect(callOllamaMock).not.toHaveBeenCalled();
  });
});

describe("S05-15 — failover appends no impermissible providers", () => {
  it("discards cloud fallbacks for containsPersonalData", async () => {
    process.env.OLLAMA_ENABLED = "true";
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.GOOGLE_AI_API_KEY = "g-test";

    callOllamaMock.mockRejectedValue(new Error("provider timeout after 100ms"));

    const { aiCompleteWithFailover } = await import("../src/router");
    const rejected: string[] = [];

    await expect(
      aiCompleteWithFailover(
        {
          messages: [{ role: "user", content: "personenbezogene Daten" }],
          containsPersonalData: true,
        },
        {
          // Exactly the example usage from the comment at the time of the audit.
          fallbackProviders: ["openai", "gemini", "ollama"],
          onRejectedFallback: (p) => rejected.push(p),
        },
      ),
    ).rejects.toThrow(/All 1 AI providers failed/);

    expect(callOpenAIMock).not.toHaveBeenCalled();
    expect(callGeminiMock).not.toHaveBeenCalled();
    expect(rejected.sort()).toEqual(["gemini", "openai"]);
  });

  it("still uses a permitted fallback", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.GOOGLE_AI_API_KEY = "g-test";
    callOpenAIMock.mockRejectedValue(new Error("503"));

    const { aiCompleteWithFailover } = await import("../src/router");
    await aiCompleteWithFailover(
      {
        messages: [{ role: "user", content: "x" }],
        provider: "openai",
        policy: policy({ allowUserProviderChoice: true }),
      },
      { fallbackProviders: ["gemini"] },
    );
    expect(callGeminiMock).toHaveBeenCalledOnce();
  });
});

describe("selectProvider — selection order", () => {
  it("prefers local models when no default is set", () => {
    const sel = selectProvider({
      policy: policy(),
      configured: ["openai", "ollama"],
    });
    expect(sel.provider).toBe("ollama");
    expect(sel.reason).toBe("only_permitted");
  });

  it("respects the org default before the operator default", () => {
    const sel = selectProvider({
      policy: policy({ defaultProvider: "gemini" }),
      configured: ["openai", "gemini"],
      operatorDefault: "openai",
    });
    expect(sel.provider).toBe("gemini");
    expect(sel.reason).toBe("policy_default");
  });

  it("returns the jurisdiction of the chosen provider", () => {
    const sel = selectProvider({
      policy: policy(),
      configured: ["openai"],
    });
    expect(sel.placement.kind).toBe("third_country");
    expect(sel.placement.country).toBe("US");
    expect(sel.placement.controller).toContain("OpenAI");
  });

  it("declares local models egress-free", () => {
    const sel = selectProvider({ policy: policy(), configured: ["ollama"] });
    expect(sel.placement.kind).toBe("local");
    expect(sel.placement.regions).toEqual(["eu_central"]);
  });
});
