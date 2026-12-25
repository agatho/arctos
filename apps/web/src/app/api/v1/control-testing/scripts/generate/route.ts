import { controlTestScript } from "@grc/db";
import { generateTestScriptSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import {
  aiCompleteGoverned,
  buildControlTestScriptPrompt,
  controlTestScriptOutputSchema,
  safeJsonParse,
} from "@grc/ai";
import { z } from "zod";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { controlForGeneration } from "@/lib/control-test-ai";
import {
  aiRateLimit,
  aiErrorResponse,
  aiJson,
} from "../../../ai/_shared/ai-route";

const localeSchema = z.object({ locale: z.enum(["de", "en"]).optional() });

// POST /api/v1/control-testing/scripts/generate — AI-generate test script
//
// [OP-382] Stored the same three-step script for every control ("assert
// control.isActive == true"), flagged aiGenerated with model "default" and
// a confidence of 85 % that nothing had computed. It now asks the governed
// AI layer with the control's data; the script is saved only when the
// model returned one that passes the output schema, with the model that
// produced it and no invented confidence. The control must belong to the
// organisation (404 otherwise).
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "control_owner", "auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const raw = await req.json();
  const body = generateTestScriptSchema.safeParse(raw);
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
      feature: "control_testing.generate_script",
      orgId: ctx.orgId,
      userId: ctx.userId,
      entityType: "control",
      entityId: target.id,
      messages: buildControlTestScriptPrompt({
        title: target.title,
        description: target.description,
        controlType: target.controlType,
        context: body.data.context,
        testType: body.data.testType,
        locale,
      }),
      maxTokens: 2000,
      temperature: 0.3,
      parse: (text) => safeJsonParse(text),
      outputSchema: controlTestScriptOutputSchema,
    });

    const steps = result.data.steps.map((s, i) => ({
      order: i + 1,
      instruction: s.instruction,
      expectedResult: s.expectedResult,
      isAutomated: s.isAutomated,
    }));
    // The procedure in readable form; it is not executable code.
    const scriptContent = steps
      .map(
        (s) =>
          `${s.order}. ${s.instruction}\n   -> ${s.expectedResult}${s.isAutomated ? " [automated]" : ""}`,
      )
      .join("\n");

    const created = await withAuditContext(ctx, async (tx) => {
      const [row] = await tx
        .insert(controlTestScript)
        .values({
          controlId: target.id,
          orgId: ctx.orgId,
          name: result.data.name,
          description: result.data.description ?? null,
          testType: body.data.testType,
          scriptContent,
          steps,
          aiGenerated: true,
          aiModel: result.model.slice(0, 100),
          aiConfidence: null,
          createdBy: ctx.userId,
        })
        .returning();
      return row;
    });

    return aiJson(
      { ...created, provider: result.provider },
      result.disclosure,
      { status: 201 },
    );
  } catch (err) {
    return aiErrorResponse(err, { roles: ctx.roles });
  }
});
