// [ARCTOS-FULL-2026-08-31 / WP6 · S05-02, S05-03]
// The catalogue now names, for every provider, the processing jurisdiction
// and whether THIS organisation's policy permits it. The
// `CLAUDE_CLI_ENABLED` hint is reversed: the CLI provider is no longer
// active by default, it has to be switched on.

import { withAuth } from "@/lib/api";
import {
  getAvailableProviders,
  getDefaultProvider,
  loadOrgAiPolicy,
  selectProvider,
  providerPlacements,
  localModelRegion,
  DEFAULT_MODELS,
  type AiProvider,
} from "@grc/ai";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type ProviderType = "cloud" | "local" | "subscription";

interface ProviderInfo {
  key: AiProvider;
  name: string;
  type: ProviderType;
  defaultModel: string;
  configured: boolean;
  /** Permitted under this organisation's policy? */
  permitted: boolean;
  /** Why not — empty when permitted. */
  blockedReason?: string;
  processing: "local" | "third_country";
  processingCountry: string;
  processingController: string;
  envVars: { name: string; set: boolean; hint: string }[];
  notes: string;
  homepage: string;
}

type ProviderCatalogEntry = Pick<
  ProviderInfo,
  "key" | "name" | "type" | "defaultModel" | "notes" | "homepage"
>;

const CATALOG: ProviderCatalogEntry[] = [
  {
    key: "claude_cli",
    name: "Anthropic Claude (subscription via CLI)",
    type: "subscription",
    defaultModel: DEFAULT_MODELS.claude_cli,
    notes:
      "Uses an existing Claude subscription through the local Claude CLI. No API key required. NOTE: processing takes place at Anthropic (US) — the prompt leaves the installation. Must be enabled explicitly with CLAUDE_CLI_ENABLED=true or CLAUDE_CLI_PATH.",
    homepage: "https://claude.com/claude-code",
  },
  {
    key: "claude_api",
    name: "Anthropic Claude API",
    type: "cloud",
    defaultModel: DEFAULT_MODELS.claude_api,
    notes:
      "Per-API-key billing through the Anthropic API. Recommended for production with high demands on reasoning quality.",
    homepage: "https://console.anthropic.com",
  },
  {
    key: "openai",
    name: "OpenAI (ChatGPT)",
    type: "cloud",
    defaultModel: DEFAULT_MODELS.openai,
    notes:
      "OpenAI API (GPT-4o, GPT-4-turbo). Active when OPENAI_API_KEY is set.",
    homepage: "https://platform.openai.com",
  },
  {
    key: "gemini",
    name: "Google Gemini",
    type: "cloud",
    defaultModel: DEFAULT_MODELS.gemini,
    notes:
      "Google Generative AI API (Gemini 2.0 Flash, Pro). Free tier available.",
    homepage: "https://ai.google.dev",
  },
  {
    key: "ollama",
    name: "Ollama (local)",
    type: "local",
    defaultModel: DEFAULT_MODELS.ollama,
    notes:
      "Local inference engine. Ideal for personal data (GDPR): the privacy router prefers Ollama as soon as containsPersonalData=true. No data leaves the network.",
    homepage: "https://ollama.com",
  },
  {
    key: "lmstudio",
    name: "LM Studio (local, GUI)",
    type: "local",
    defaultModel: DEFAULT_MODELS.lmstudio,
    notes:
      "Local inference with a graphical interface and an OpenAI-compatible API. Fallback for privacy routing when Ollama is not available.",
    homepage: "https://lmstudio.ai",
  },
];

function envState(keys: string[]): ProviderInfo["envVars"] {
  return keys.map((k) => {
    const value = process.env[k];
    return {
      name: k,
      set: !!(value && value.length > 0 && value !== "sk-ant-placeholder"),
      hint: HINT[k] ?? "",
    };
  });
}

// [OP-532] Protocol text in English; the settings page shows the
// catalogue text (`settings.aiProviders.envHints.<NAME>`) when there is one.
const HINT: Record<string, string> = {
  CLAUDE_CLI_ENABLED:
    "Set to 'true' to ENABLE the CLI provider. Without this variable (or CLAUDE_CLI_PATH) it is off — an installation without AI configuration calls no provider.",
  ANTHROPIC_API_KEY: "Anthropic API key (starts with sk-ant-).",
  OPENAI_API_KEY: "OpenAI API key (starts with sk-).",
  GOOGLE_AI_API_KEY: "Google Generative AI API key.",
  OLLAMA_BASE_URL: "Typically http://localhost:11434",
  OLLAMA_ENABLED:
    "Alternative to OLLAMA_BASE_URL — 'true' suffices for localhost.",
  LMSTUDIO_BASE_URL: "Typically http://localhost:1234",
  LMSTUDIO_ENABLED: "'true' suffices when localhost:1234 is used.",
  LMSTUDIO_DEFAULT_MODEL: "Default model name served by LM Studio.",
  AI_DEFAULT_PROVIDER:
    "Which provider is used by default when none is chosen explicitly.",
};

const PROVIDER_ENV: Record<AiProvider, string[]> = {
  claude_cli: ["CLAUDE_CLI_ENABLED", "CLAUDE_CLI_PATH"],
  claude_api: ["ANTHROPIC_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  gemini: ["GOOGLE_AI_API_KEY"],
  ollama: ["OLLAMA_BASE_URL", "OLLAMA_ENABLED"],
  lmstudio: ["LMSTUDIO_BASE_URL", "LMSTUDIO_ENABLED", "LMSTUDIO_DEFAULT_MODEL"],
};

export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const policy = await loadOrgAiPolicy(ctx.orgId);
  const configuredList = getAvailableProviders();
  const available = new Set(configuredList);
  const placements = providerPlacements(localModelRegion());

  const providers: ProviderInfo[] = CATALOG.map((p) => {
    const configured = available.has(p.key);
    let permitted = false;
    let blockedReason: string | undefined;
    if (configured) {
      try {
        selectProvider({
          policy: { ...policy, allowUserProviderChoice: true },
          configured: configuredList,
          requested: p.key,
        });
        permitted = true;
      } catch (err) {
        blockedReason = err instanceof Error ? err.message : String(err);
      }
    }
    return {
      ...p,
      configured,
      permitted,
      blockedReason,
      processing: placements[p.key].kind,
      processingCountry: placements[p.key].country,
      processingController: placements[p.key].controller,
      envVars: envState(PROVIDER_ENV[p.key]),
    };
  });

  let effectiveProvider: AiProvider | null = null;
  let effectiveReason: string | null = null;
  try {
    effectiveProvider = selectProvider({
      policy,
      configured: configuredList,
      operatorDefault: getDefaultProvider(),
    }).provider;
  } catch (err) {
    effectiveReason = err instanceof Error ? err.message : String(err);
  }

  return Response.json({
    // The operator default is only informative now; what matters is the
    // effective provider according to the organisation's policy.
    operatorDefaultProvider: getDefaultProvider(),
    effectiveProvider,
    effectiveProviderBlockedReason: effectiveReason,
    egressMode: policy.egressMode,
    policySource: policy.modeSource,
    localModelsConfigured: available.has("ollama") || available.has("lmstudio"),
    providers,
  });
});
