// POST /api/v1/ai-act/systems/[id]/transition-stage
//
// Sprint 5.1: development stage transition with the prohibited-practice hard stop
// + High-Risk-Production-Gate.

import {
  db,
  aiSystem,
  aiProhibitedScreening,
  aiConformityAssessment,
  aiProviderQms,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  AI_STAGE_ALLOWED_TRANSITIONS,
  canTransitionToProduction,
  validateHighRiskProductionGate,
  type AiDevelopmentStage,
  type ProhibitedPracticesFlags,
  type HighRiskProductionReadiness,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  targetStage: z.enum(["research", "prototype", "production", "retired"]),
  readiness: z
    .object({
      hasQms: z.boolean().default(false),
      hasRiskManagement: z.boolean().default(false),
      hasDataGovernance: z.boolean().default(false),
      hasTechnicalDocumentation: z.boolean().default(false),
      hasOperationalLogging: z.boolean().default(false),
      hasHumanOversight: z.boolean().default(false),
      hasConformityAssessment: z.boolean().default(false),
      ceMarkingAffixed: z.boolean().default(false),
    })
    .optional(),
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const [system] = await db
    .select()
    .from(aiSystem)
    .where(and(eq(aiSystem.id, id), eq(aiSystem.orgId, ctx.orgId)));
  if (!system) {
    return Response.json({ error: "AI system not found" }, { status: 404 });
  }

  // The ai_system schema has no `developmentStage` column, but `status`
  // with different values. We map our workflow stages onto the
  // existing `status` value:
  //   research -> draft
  //   prototype -> under_review
  //   production -> compliant
  //   retired -> decommissioned
  const DB_STATUS_TO_STAGE: Record<string, AiDevelopmentStage> = {
    draft: "research",
    registered: "prototype",
    under_review: "prototype",
    compliant: "production",
    non_compliant: "production",
    decommissioned: "retired",
  };
  const STAGE_TO_DB_STATUS: Record<AiDevelopmentStage, string> = {
    research: "draft",
    prototype: "under_review",
    production: "compliant",
    retired: "decommissioned",
  };
  const currentStage = DB_STATUS_TO_STAGE[system.status] ?? "research";
  const targetStage = parsed.data.targetStage;

  // Basis-Transition-Check
  const allowed = AI_STAGE_ALLOWED_TRANSITIONS[currentStage] ?? [];
  if (!allowed.includes(targetStage)) {
    return Response.json(
      {
        blocked: true,
        reasonCode: "transition_not_allowed",
        reason: `Stage transition ${currentStage} → ${targetStage} is not allowed. Allowed: ${allowed.join(", ") || "(none)"}.`,
      },
      { status: 422 },
    );
  }

  // Prohibited-practice hard stop on the way to production
  if (targetStage === "production") {
    const [screening] = await db
      .select()
      .from(aiProhibitedScreening)
      .where(
        and(
          eq(aiProhibitedScreening.aiSystemId, id),
          eq(aiProhibitedScreening.orgId, ctx.orgId),
        ),
      );

    if (!screening) {
      return Response.json(
        {
          blocked: true,
          reasonCode: "screening_missing",
          reason:
            "No prohibited-practice screening has been done. Run /api/v1/ai-act/systems/{id}/classify first.",
        },
        { status: 422 },
      );
    }

    const flags: ProhibitedPracticesFlags = {
      subliminalManipulation: screening.subliminalManipulation,
      exploitationVulnerable: screening.exploitationVulnerable,
      socialScoring: screening.socialScoring,
      predictivePolicingIndividual: screening.predictivePolicingIndividual,
      facialRecognitionScraping: screening.facialRecognitionScraping,
      emotionInferenceWorkplace: screening.emotionInferenceWorkplace,
      biometricCategorization: screening.biometricCategorization,
      realTimeBiometricPublic: screening.realTimeBiometricPublic,
    };

    const prodCheck = canTransitionToProduction(
      currentStage,
      flags,
      screening.exceptionApplied ?? false,
      screening.exceptionJustification,
    );
    if (!prodCheck.allowed) {
      return Response.json(
        {
          blocked: true,
          reasonCode: prodCheck.reasonCode,
          reason: prodCheck.reason,
        },
        { status: 422 },
      );
    }

    // For high-risk, additionally check all 8 gates
    // ai_system.riskClassification = 'high' | 'unacceptable' | 'limited' | 'minimal'
    if (system.riskClassification === "high") {
      // Checks: if readiness is NOT passed explicitly, derive it from the DB
      let readiness: HighRiskProductionReadiness;
      if (parsed.data.readiness) {
        readiness = parsed.data.readiness;
      } else {
        const [qms] = await db
          .select({ maturity: aiProviderQms.overallMaturity })
          .from(aiProviderQms)
          .where(
            and(
              eq(aiProviderQms.orgId, ctx.orgId),
              eq(aiProviderQms.aiSystemId, id),
            ),
          );
        const [conformity] = await db
          .select({
            overallResult: aiConformityAssessment.overallResult,
            certificateReference: aiConformityAssessment.certificateReference,
          })
          .from(aiConformityAssessment)
          .where(
            and(
              eq(aiConformityAssessment.orgId, ctx.orgId),
              eq(aiConformityAssessment.aiSystemId, id),
            ),
          );
        readiness = {
          hasQms: (qms?.maturity ?? 0) > 0,
          hasRiskManagement: false,
          hasDataGovernance: false,
          hasTechnicalDocumentation: (system.technicalDocumentation as Record<
            string,
            unknown
          > | null)
            ? Object.keys(
                (system.technicalDocumentation as Record<string, unknown>) ??
                  {},
              ).length > 0
            : false,
          hasOperationalLogging: false,
          hasHumanOversight: system.humanOversightRequired ?? false,
          hasConformityAssessment: conformity?.overallResult === "pass",
          ceMarkingAffixed: !!conformity?.certificateReference,
        };
      }
      const blockers = validateHighRiskProductionGate(readiness);
      if (blockers.filter((b) => b.severity === "error").length > 0) {
        return Response.json(
          {
            blocked: true,
            reasonCode: "high_risk_gate_not_met",
            reason: "High-risk production gate not met.",
            blockers,
          },
          { status: 422 },
        );
      }
    }
  }

  // Perform the transition: map the logical stage to the DB status
  const newDbStatus = STAGE_TO_DB_STATUS[targetStage];
  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(aiSystem)
      .set({ status: newDbStatus, updatedAt: new Date() })
      .where(and(eq(aiSystem.id, id), eq(aiSystem.orgId, ctx.orgId)))
      .returning();
    return updated;
  });

  return Response.json({
    data: result,
    previousStage: currentStage,
  });
});
