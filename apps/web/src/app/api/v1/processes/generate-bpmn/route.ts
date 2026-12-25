// POST /api/v1/processes/generate-bpmn — AI generate BPMN (multi-provider)
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-22, S05-06, S05-09, S05-10, S05-12]
//
// This was the route through which the focus question of the audit plan
// ("Can a user switch the provider and thereby send data into another
// jurisdiction?") had to be answered with YES: `provider` was a free
// request field, the GET told every authenticated user which providers
// are live, and nothing checked the request against an operator or org
// policy.
//
// Now:
//   * `provider` is passed to `aiCompleteGoverned` as a PREFERENCE.
//     Without `ai_org_policy.allow_user_provider_choice = true` the request
//     fails with 403, no matter which provider is requested. With the
//     switch, only the providers the policy allows can be chosen.
//   * The GET only shows the providers permitted for THIS organisation
//     and states explicitly whether a choice is possible at all.
//   * The own in-memory `Map` rate limiter is replaced by the shared
//     layer.
//   * The prompt goes through the hardened builder, the output is
//     validated.

import { validateBpmnXml } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import {
  aiCompleteGoverned,
  buildTextToBpmnPrompt,
  bpmnGenerationSchema,
  getAvailableProviders,
  loadOrgAiPolicy,
  safeJsonParse,
  selectProvider,
  ALL_PROVIDERS,
  type AiProvider,
} from "@grc/ai";
import { z } from "zod";
import {
  aiRateLimit,
  aiErrorResponse,
  aiJson,
} from "../../ai/_shared/ai-route";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const generateWithProviderSchema = z.object({
  name: z.string().min(3).max(200),
  description: z.string().min(50).max(2000),
  industry: z
    .enum([
      "manufacturing",
      "it_services",
      "financial_services",
      "healthcare",
      "generic",
    ])
    .optional(),
  provider: z.enum(ALL_PROVIDERS as [AiProvider, ...AiProvider[]]).optional(),
});

export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  // Own, narrower bucket: 8 KB prompt and maxTokens 8192 per call.
  const limited = await aiRateLimit(ctx.userId, {
    bucket: "bpmn-generate",
    capacity: 10,
    windowSeconds: 3600,
  });
  if (limited) return limited;

  const body = generateWithProviderSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const { name, description, industry, provider } = body.data;

  try {
    const result = await aiCompleteGoverned({
      feature: "bpm.generate_bpmn",
      orgId: ctx.orgId,
      userId: ctx.userId,
      requestedProvider: provider ?? null,
      messages: buildTextToBpmnPrompt(
        `Process name: ${name}\nIndustry: ${industry ?? "generic"}\n\n${description}`,
        "de",
      ),
      maxTokens: 8192,
      temperature: 0.3,
      parse: (raw) => safeJsonParse(raw),
      outputSchema: bpmnGenerationSchema,
    });

    const validation = validateBpmnXml(result.data.bpmnXml);
    if (!validation.valid) {
      return Response.json(
        {
          error: "Generated BPMN XML failed validation",
          validationErrors: validation.errors,
        },
        { status: 422 },
      );
    }

    return aiJson(
      {
        bpmnXml: result.data.bpmnXml,
        processName: name,
        summary: result.data.summary ?? null,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
      },
      result.disclosure,
    );
  } catch (e) {
    return aiErrorResponse(e, { roles: ctx.roles });
  }
});
// GET /api/v1/processes/generate-bpmn — providers THIS organisation may choose
export const GET = withErrorHandler(async function GET() {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;

  const policy = await loadOrgAiPolicy(ctx.orgId);
  const configured = getAvailableProviders();

  // Permitted is exactly what `selectProvider` accepts with this
  // preference. The list here and the enforcement in the POST thus come
  // from the same function — they cannot drift apart.
  const permitted = configured.filter((p) => {
    try {
      selectProvider({
        policy: { ...policy, allowUserProviderChoice: true },
        configured,
        requested: p,
      });
      return true;
    } catch {
      return false;
    }
  });

  let effectiveDefault: AiProvider | null = null;
  try {
    effectiveDefault = selectProvider({ policy, configured }).provider;
  } catch {
    effectiveDefault = null;
  }

  return Response.json({
    data: {
      // Only the permitted ones — no longer the complete operator list.
      availableProviders: policy.allowUserProviderChoice ? permitted : [],
      defaultProvider: effectiveDefault,
      providerChoiceAllowed: policy.allowUserProviderChoice,
      egressMode: policy.egressMode,
      policySource: policy.modeSource,
      hint: policy.allowUserProviderChoice
        ? "Provider choice is enabled for this organisation and limited to the listed providers."
        : "Per-request provider choice is not enabled for this organisation; the provider follows the policy.",
    },
  });
});
