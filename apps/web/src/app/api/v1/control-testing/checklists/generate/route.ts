import { controlTestChecklist } from "@grc/db";
import { generateChecklistSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import {
  aiCompleteGoverned,
  buildControlTestChecklistPrompt,
  controlTestChecklistOutputSchema,
  safeJsonParse,
} from "@grc/ai";
import { z } from "zod";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] `withErrorHandler` is what opens the
// `requestDbStorage.run(...)` frame that `withAuth` -> establishRequestScopedContext
// mutates with the org-pinned connection (apps/web/src/lib/api-wrapper.ts:113).
// Without it that helper falls back to `requestDbStorage.enterWith(...)`, which
// Next drops across the `await` in withAuth (api.ts:184-196), the handler's
// queries run on the context-less base pool, and RLS filters every row — the
// route answers 200 with an EMPTY list instead of the tenant's data.
import { withErrorHandler } from "@/lib/api-wrapper";
import { controlForGeneration } from "@/lib/control-test-ai";
import {
  aiRateLimit,
  aiErrorResponse,
  aiJson,
} from "../../../ai/_shared/ai-route";

const localeSchema = z.object({ locale: z.enum(["de", "en"]).optional() });

// POST /api/v1/control-testing/checklists/generate — AI-generate checklist
//
// [OP-382] Stored the same five generic questions for every control,
// flagged aiGenerated. It now asks the governed AI layer with the control's
// title, description and type; the checklist is saved only when the model
// returned one that passes the output schema, and an unavailable provider
// is reported as such (aiErrorResponse) instead of being papered over. The
// control must belong to the organisation (404 otherwise).
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "control_owner", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const raw = await req.json();
  const body = generateChecklistSchema.safeParse(raw);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  const locale = localeSchema.safeParse(raw).data?.locale ?? "de";

  const target = await controlForGeneration(ctx.orgId, body.data.controlId);
  if (!target) {
    return Response.json({ error: "Control not found" }, { status: 404 });
  }

  const limited = await aiRateLimit(ctx.userId);
  if (limited) return limited;

  try {
    const result = await aiCompleteGoverned({
      feature: "control_testing.generate_checklist",
      orgId: ctx.orgId,
      userId: ctx.userId,
      entityType: "control",
      entityId: target.id,
      messages: buildControlTestChecklistPrompt({
        title: target.title,
        description: target.description,
        controlType: target.controlType,
        context: body.data.context,
        locale,
      }),
      maxTokens: 2000,
      temperature: 0.3,
      parse: (text) => safeJsonParse(text),
      outputSchema: controlTestChecklistOutputSchema,
    });

    const items = result.data.items.map((item, i) => ({
      order: i + 1,
      question: item.question,
      guidance: item.guidance ?? null,
      evidenceRequired: item.evidenceRequired,
    }));

    const created = await withAuditContext(ctx, async (tx) => {
      const [row] = await tx
        .insert(controlTestChecklist)
        .values({
          controlId: target.id,
          orgId: ctx.orgId,
          name: target.title.slice(0, 500),
          description: null,
          items,
          totalItems: items.length,
          aiGenerated: true,
          createdBy: ctx.userId,
        })
        .returning();
      return row;
    });

    return aiJson(
      { ...created, provider: result.provider, model: result.model },
      result.disclosure,
      { status: 201 },
    );
  } catch (err) {
    return aiErrorResponse(err, { roles: ctx.roles });
  }
});
