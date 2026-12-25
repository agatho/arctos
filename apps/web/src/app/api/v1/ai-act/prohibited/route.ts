import { db, firstRow } from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { sql } from "drizzle-orm";
import { createAiProhibitedScreeningSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { rejectForeignAiSystem } from "@/lib/ai-act-system";
import { organisationLocale } from "@/lib/output-locale";
import { outputTranslator } from "@/lib/output-i18n";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "dpo",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { limit, offset, searchParams } = paginate(req);
  const aiSystemId = searchParams.get("ai_system_id");

  // [OP-538] The columns carry the Art. 5 wording of 0085; the API and the
  // page use the short names, and overall_result is derived from the
  // generated has_prohibited_practice.
  let query = sql`SELECT s.*, s.id AS screening_id,
    s.real_time_biometric_public AS real_time_biometric,
    s.emotion_inference_workplace AS emotion_recognition,
    s.predictive_policing_individual AS predictive_policing,
    s.facial_recognition_scraping AS untargeted_scraping,
    s.exploitation_vulnerable AS exploiting_vulnerabilities,
    CASE WHEN s.has_prohibited_practice THEN 'prohibited' ELSE 'clear' END AS overall_result,
    sys.system_code AS ai_system_code, sys.name AS ai_system_name
    FROM ai_prohibited_screening s
    LEFT JOIN ai_system sys ON sys.id = s.ai_system_id AND sys.org_id = s.org_id
    WHERE s.org_id = ${ctx.orgId}`;
  let countQuery = sql`SELECT count(*)::int AS count FROM ai_prohibited_screening WHERE org_id = ${ctx.orgId}`;

  if (aiSystemId) {
    query = sql`${query} AND s.ai_system_id = ${aiSystemId}`;
    countQuery = sql`${countQuery} AND ai_system_id = ${aiSystemId}`;
  }

  // [OP-540] The list names the system (code and name, not its id) and is
  // ordered by the screening date the page shows.
  query = sql`${query} ORDER BY s.screening_date DESC, s.created_at DESC LIMIT ${limit} OFFSET ${offset}`;

  const [rows, countResult] = await Promise.all([
    db.execute(query),
    db.execute(countQuery),
  ]);
  return Response.json({
    data: rows,
    pagination: {
      page: Math.floor(offset / limit) + 1,
      limit,
      total: Number(
        (countResult as unknown as Array<{ count?: unknown }>)[0]?.count ?? 0,
      ),
    },
  });
});
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "dpo");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const parsed = createAiProhibitedScreeningSchema.safeParse(await req.json());
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }
  const {
    ai_system_id,
    social_scoring,
    real_time_biometric,
    emotion_recognition,
    predictive_policing,
    untargeted_scraping,
    subliminal_manipulation,
    exploiting_vulnerabilities,
    biometric_categorization,
  } = parsed.data;

  const isProhibited = !!(
    social_scoring ||
    real_time_biometric ||
    emotion_recognition ||
    predictive_policing ||
    untargeted_scraping ||
    subliminal_manipulation ||
    exploiting_vulnerabilities ||
    biometric_categorization
  );

  const recordLocale = await organisationLocale(ctx.orgId);
  // [OP-538] The INSERT below named columns the table does not have, so every
  // call failed with 42703 (found by the INSERT/UPDATE check of
  // scripts/audit-sql-columns.mjs). The flags map onto
  // the Art. 5 columns of 0085; has_prohibited_practice is generated from
  // them, so no verdict is written.
  // [OP-540] The system must be one of this organisation's (404 otherwise).
  const foreignSystem = await rejectForeignAiSystem(ctx.orgId, ai_system_id);
  if (foreignSystem) return foreignSystem;

  const result = await withAuditContext(ctx, async (tx) => {
    const res = await tx.execute(sql`
      INSERT INTO ai_prohibited_screening (org_id, ai_system_id, social_scoring, real_time_biometric_public, emotion_inference_workplace, predictive_policing_individual, facial_recognition_scraping, subliminal_manipulation, exploitation_vulnerable, biometric_categorization, screened_by)
      VALUES (${ctx.orgId}, ${ai_system_id}, ${social_scoring ?? false}, ${real_time_biometric ?? false}, ${emotion_recognition ?? false}, ${predictive_policing ?? false}, ${untargeted_scraping ?? false}, ${subliminal_manipulation ?? false}, ${exploiting_vulnerabilities ?? false}, ${biometric_categorization ?? false}, ${ctx.userId})
      RETURNING *, real_time_biometric_public AS real_time_biometric,
        emotion_inference_workplace AS emotion_recognition,
        predictive_policing_individual AS predictive_policing,
        facial_recognition_scraping AS untargeted_scraping,
        exploitation_vulnerable AS exploiting_vulnerabilities,
        CASE WHEN has_prohibited_practice THEN 'prohibited' ELSE 'clear' END AS overall_result
    `);

    // Art. 5 Auto-Blocking: When any prohibited practice is detected,
    // automatically set the linked AI system to non_compliant
    if (isProhibited) {
      // [OP-532] The note is a record every member reads: written in the
      // organisation's default language from
      // `serverOutput.records.aiActProhibited`.
      const t = outputTranslator(
        recordLocale,
        "serverOutput.records.aiActProhibited",
      );
      const flags: Record<string, boolean | undefined> = {
        social_scoring,
        real_time_biometric,
        emotion_recognition,
        predictive_policing,
        untargeted_scraping,
        subliminal_manipulation,
        exploiting_vulnerabilities,
        biometric_categorization,
      };
      const prohibitedPractices = Object.entries(flags)
        .filter(([, set]) => set)
        .map(([flag]) => t(`practices.${flag}`));

      const blockNote = t("blockNote", {
        practices: prohibitedPractices.join(", "),
        date: new Date().toISOString(),
      });

      await tx.execute(sql`
        UPDATE ai_system
        SET status = 'non_compliant',
            updated_at = now()
        WHERE id = ${ai_system_id}
          AND org_id = ${ctx.orgId}
      `);

      // Add a note to the system's technical documentation for traceability
      await tx.execute(sql`
        UPDATE ai_system
        SET technical_documentation = jsonb_set(
          COALESCE(technical_documentation, '{}'::jsonb),
          '{prohibited_practice_block}',
          to_jsonb(${blockNote}::text)
        )
        WHERE id = ${ai_system_id}
          AND org_id = ${ctx.orgId}
      `);
    }

    return firstRow(res);
  });
  return Response.json({ data: result }, { status: 201 });
});
