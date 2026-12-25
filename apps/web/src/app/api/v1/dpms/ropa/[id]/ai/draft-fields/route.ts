// DPMS Overhaul: AI-draft missing ROPA fields.
//
// [ARCTOS-FULL-2026-08-31 / WP6 · S05-01, S05-06, S05-09, S05-10, S05-12]
//
// This is one of the two paths from S05-01: `containsPersonalData: true`
// was commented as a safeguard, but without a configured local model it
// silently fell back to the cloud default — the Art. 30 text went to
// api.anthropic.com, without any notice to user or operator.
//
// Since WP6 the flag is a condition: without Ollama/LM Studio the call
// fails with 403 and the text "…no cloud provider was contacted". The
// failure is recorded in `ai_egress_log` with `outcome='blocked'`.

import { db, ropaEntry } from "@grc/db";
import {
  aiCompleteGoverned,
  buildRopaFieldDraftPrompt,
  ropaDraftSchema,
  safeJsonParse,
} from "@grc/ai";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { z } from "zod";
import {
  aiRateLimit,
  aiErrorResponse,
  aiJson,
} from "../../../../../ai/_shared/ai-route";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const schema = z.object({
  hint: z.string().max(2000).optional(),
  locale: z.enum(["de", "en"]).optional(),
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "dpo");
  if (ctx instanceof Response) return ctx;
  const m = await requireModule("dpms", ctx.orgId, req.method);
  if (m) return m;

  const limited = await aiRateLimit(ctx.userId);
  if (limited) return limited;

  const { id } = await params;
  const [r] = await db
    .select()
    .from(ropaEntry)
    .where(
      and(
        eq(ropaEntry.id, id),
        eq(ropaEntry.orgId, ctx.orgId),
        isNull(ropaEntry.deletedAt),
      ),
    );
  if (!r)
    return Response.json({ error: "ROPA entry not found" }, { status: 404 });

  const body = schema.safeParse(await req.json().catch(() => ({})));
  const locale = body.success ? (body.data.locale ?? "de") : "de";

  try {
    const result = await aiCompleteGoverned({
      feature: "dpms.ropa_draft_fields",
      orgId: ctx.orgId,
      userId: ctx.userId,
      entityType: "ropa_entry",
      entityId: r.id,
      // Art. 30 content: must not leave the installation.
      containsPersonalData: true,
      messages: buildRopaFieldDraftPrompt({
        ropaTitle: r.title,
        processingDescription: r.processingDescription,
        hint: body.success ? (body.data.hint ?? null) : null,
        locale,
      }),
      maxTokens: 1500,
      temperature: 0.3,
      parse: (raw) => safeJsonParse(raw),
      outputSchema: ropaDraftSchema,
    });

    return aiJson(
      { draft: result.data, provider: result.provider, model: result.model },
      result.disclosure,
    );
  } catch (err) {
    return aiErrorResponse(err, { roles: ctx.roles });
  }
});
