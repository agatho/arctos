// GET /api/v1/ai/router/health
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-14, S05-10]
//
// Three defects of the audited state:
//
//  1. **The displayed privacy matrix was invented.** `tierRouting()`
//     had `?? "ollama"` as a fallback: if Ollama was NOT configured,
//     the response still reported `confidential: "ollama"` to the
//     administrator, while `aiComplete()` routed the same request to the
//     cloud. The administrator saw a safeguard that did not exist. The
//     matrix is now derived from `selectProvider()` — the same function
//     that decides in earnest — and explicitly reports `null` plus the
//     rejection reason when a tier cannot be served.
//
//  2. **`?probe=true` was an unlimited cost lever.** The route was
//     protected with `withAuth()` without a role list (every user incl.
//     `viewer`) and triggered a completion against EVERY configured
//     provider per call. The probe is now restricted to `admin` and has
//     its own rate-limit bucket.
//
//  3. **Provider error texts to every user.** `p.error = err.message`
//     contained target URLs and internal paths ("Claude CLI not found at
//     '/opt/…'"). The raw text now only goes to `admin`; everyone else
//     sees the status.

import { apiError } from "@/lib/route-responses";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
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
import { aiRateLimit } from "../../_shared/ai-route";

interface ProviderStatus {
  name: AiProvider;
  configured: boolean;
  /** Permitted under this organisation's policy? */
  permitted: boolean;
  placement: "local" | "third_country";
  country: string;
  status: "healthy" | "degraded" | "unconfigured" | "blocked" | "unknown";
  model: string;
  latencyMs?: number;
  error?: string;
}

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const url = new URL(req.url);
  const probeRequested = url.searchParams.get("probe") === "true";
  const isAdmin = (ctx.roles ?? []).includes("admin");

  const policy = await loadOrgAiPolicy(ctx.orgId);
  const configured = new Set(getAvailableProviders());
  const configuredList = [...configured];
  const placements = providerPlacements(localModelRegion());

  const ALL: AiProvider[] = [
    "claude_cli",
    "claude_api",
    "openai",
    "gemini",
    "ollama",
    "lmstudio",
  ];

  const permit = (p: AiProvider, personalData = false): boolean => {
    if (!configured.has(p)) return false;
    try {
      selectProvider({
        policy: { ...policy, allowUserProviderChoice: true },
        configured: configuredList,
        requested: p,
        containsPersonalData: personalData,
      });
      return true;
    } catch {
      return false;
    }
  };

  const providers: ProviderStatus[] = ALL.map((p) => {
    const isConfigured = configured.has(p);
    const isPermitted = permit(p);
    return {
      name: p,
      configured: isConfigured,
      permitted: isPermitted,
      placement: placements[p].kind,
      country: placements[p].country,
      status: !isConfigured
        ? "unconfigured"
        : isPermitted
          ? "healthy"
          : "blocked",
      model: DEFAULT_MODELS[p],
    };
  });

  // The tier matrix is derived FROM THE DECISION FUNCTION.
  // `null` means: this tier cannot currently be served — which is
  // correct in substance and was previously reported as "ollama".
  const tier = (personalData: boolean) => {
    try {
      const sel = selectProvider({
        policy,
        configured: configuredList,
        operatorDefault: getDefaultProvider(),
        containsPersonalData: personalData,
      });
      return { provider: sel.provider, placement: sel.placement.kind };
    } catch (err) {
      return {
        provider: null,
        placement: null,
        blockedReason: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const publicTier = tier(false);
  const confidentialTier = tier(true);

  if (probeRequested && !isAdmin) {
    return apiError(
      403,
      "liveness_probe_admin_only",
      "The liveness probe triggers paid model calls and is reserved for administrators.",
    );
  }

  const probe = probeRequested && isAdmin;
  if (probe) {
    const limited = await aiRateLimit(ctx.userId, {
      bucket: "router-probe",
      capacity: 3,
      windowSeconds: 300,
    });
    if (limited) return limited;

    const { aiCompleteWithFailover } = await import("@grc/ai");
    await Promise.allSettled(
      providers
        .filter((p) => p.configured && p.permitted)
        .map(async (p) => {
          const start = Date.now();
          try {
            await aiCompleteWithFailover(
              {
                messages: [{ role: "user", content: "ping" }],
                provider: p.name,
                maxTokens: 1,
                policy: { ...policy, allowUserProviderChoice: true },
              },
              { timeoutMs: 5_000 },
            );
            p.latencyMs = Date.now() - start;
            p.status = p.latencyMs > 2_000 ? "degraded" : "healthy";
          } catch (err) {
            p.status = "degraded";
            p.error = err instanceof Error ? err.message : String(err);
            p.latencyMs = Date.now() - start;
          }
        }),
    );
  }

  return Response.json({
    data: {
      asOf: new Date().toISOString(),
      egressMode: policy.egressMode,
      policySource: policy.modeSource,
      dataResidency: policy.dataResidency,
      providerChoiceAllowed: policy.allowUserProviderChoice,
      effectiveRouting: {
        // "public"/"internal": normale Fachdaten
        standard: publicTier,
        // "confidential"/"restricted": containsPersonalData = true
        personalData: confidentialTier,
      },
      privacyRoutingEffective: confidentialTier.provider !== null,
      providers,
      probe,
    },
  });
});
