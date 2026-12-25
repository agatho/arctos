import {
  db,
  questionnaireQuestion,
  questionnaireSection,
  questionnaireTemplate,
} from "@grc/db";
import { duplicateTemplateSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "crypto";
import { withAuth, withAuditContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { readOptionalJson } from "@/lib/optional-json-body";
import { copyName, remapCondition } from "@/lib/tprm/questionnaire-copy";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/questionnaire-templates/:id/duplicate — Deep-copy a template
//
// [OP-475] Copies the template with all sections and questions as a NEW
// DRAFT (version 1, not default) in one audited transaction, so a failure
// leaves no half-copied template. Any status can be copied — copying is how
// a published or archived questionnaire gets edited, since only drafts are
// editable. Question ids are generated up front so conditional questions
// (`conditionalOn.questionId`) point at the copied question, not at the
// original. Optional body: `{ name }`; default "<name> (Copy)".
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const raw = await readOptionalJson(req);
  if (!raw.ok) {
    return Response.json(
      { error: "Validation failed", details: { formErrors: [raw.error] } },
      { status: 422 },
    );
  }
  const body = duplicateTemplateSchema.safeParse(raw.value);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const source = await db.query.questionnaireTemplate.findFirst({
    where: and(
      eq(questionnaireTemplate.id, id),
      eq(questionnaireTemplate.orgId, ctx.orgId),
      isNull(questionnaireTemplate.deletedAt),
    ),
  });
  if (!source) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const sections = await tx
      .select()
      .from(questionnaireSection)
      .where(eq(questionnaireSection.templateId, source.id))
      .orderBy(asc(questionnaireSection.sortOrder));
    const sectionIds = sections.map((s) => s.id);
    const questions =
      sectionIds.length > 0
        ? await tx
            .select()
            .from(questionnaireQuestion)
            .where(inArray(questionnaireQuestion.sectionId, sectionIds))
            .orderBy(asc(questionnaireQuestion.sortOrder))
        : [];

    const now = new Date();
    const [template] = await tx
      .insert(questionnaireTemplate)
      .values({
        orgId: ctx.orgId,
        name: body.data.name ?? copyName(source.name),
        description: source.description,
        version: 1,
        status: "draft",
        targetTier: source.targetTier,
        targetTopics: source.targetTopics,
        scoringModel: source.scoringModel,
        isDefault: false,
        totalMaxScore: source.totalMaxScore,
        estimatedMinutes: source.estimatedMinutes,
        createdBy: ctx.userId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const sectionIdMap = new Map(sections.map((s) => [s.id, randomUUID()]));
    const questionIdMap = new Map(questions.map((q) => [q.id, randomUUID()]));

    if (sections.length > 0) {
      await tx.insert(questionnaireSection).values(
        sections.map((s) => ({
          id: sectionIdMap.get(s.id)!,
          templateId: template.id,
          titleDe: s.titleDe,
          titleEn: s.titleEn,
          descriptionDe: s.descriptionDe,
          descriptionEn: s.descriptionEn,
          sortOrder: s.sortOrder,
          weight: s.weight,
        })),
      );
    }
    if (questions.length > 0) {
      await tx.insert(questionnaireQuestion).values(
        questions.map((q) => ({
          id: questionIdMap.get(q.id)!,
          sectionId: sectionIdMap.get(q.sectionId)!,
          questionType: q.questionType,
          questionDe: q.questionDe,
          questionEn: q.questionEn,
          helpTextDe: q.helpTextDe,
          helpTextEn: q.helpTextEn,
          options: q.options,
          isRequired: q.isRequired,
          isEvidenceRequired: q.isEvidenceRequired,
          conditionalOn: remapCondition(q.conditionalOn, questionIdMap),
          weight: q.weight,
          maxScore: q.maxScore,
          sortOrder: q.sortOrder,
        })),
      );
    }

    return {
      ...template,
      sectionCount: sections.length,
      questionCount: questions.length,
    };
  });

  return Response.json({ data: created }, { status: 201 });
});
