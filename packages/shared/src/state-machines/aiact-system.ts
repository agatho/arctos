// AI-Act System Lifecycle + Classification Helpers (EU AI Act 2024/1689)
//
// Reference: docs/assessment-plans/04-aiact-assessment-plan.md §3.1
// An AI system has development_stage (research/prototype/production/retired)
// as its workflow signal.

export type AiRiskCategory =
  | "prohibited"
  | "high_risk"
  | "limited_risk"
  | "minimal_risk"
  | "gpai"
  | "gpai_sr";

export type AiDevelopmentStage =
  "research" | "prototype" | "production" | "retired";

export const AI_STAGE_ALLOWED_TRANSITIONS: Record<
  AiDevelopmentStage,
  AiDevelopmentStage[]
> = {
  research: ["prototype", "retired"],
  prototype: ["production", "research", "retired"],
  production: ["retired"],
  retired: [],
};

export interface Blocker {
  code: string;
  message: string;
  gate: string;
  severity: "error" | "warning";
}

/**
 * [OP-546] A finding of an AI Act check as a stable code with its
 * parameters. `message` is the English text an API client reads; a page
 * renders the code in its reader's language (`aiAct.notices.<code>`) and
 * falls back to `message` when the catalogue does not know the code.
 */
export interface AiActNotice {
  code: string;
  params: Record<string, string | number>;
  message: string;
}

/** Builds an {@link AiActNotice}. */
export function aiActNotice(
  code: string,
  message: string,
  params: Record<string, string | number> = {},
): AiActNotice {
  return { code, params, message };
}

/** The English messages of a notice list, for the plain string fields. */
export function aiActNoticeMessages(notices: AiActNotice[]): string[] {
  return notices.map((n) => n.message);
}

// ─── Prohibited-Practices-Screening (Art. 5) ───────────────────

export interface ProhibitedPracticesFlags {
  /** Art. 5(1)(a): Subliminal or manipulative techniques */
  subliminalManipulation: boolean;
  /** Art. 5(1)(b): Exploitation of vulnerabilities */
  exploitationVulnerable: boolean;
  /** Art. 5(1)(c): Social scoring */
  socialScoring: boolean;
  /** Art. 5(1)(d): Predictive policing (individual risk assessment) */
  predictivePolicingIndividual: boolean;
  /** Art. 5(1)(e): Untargeted face-recognition-scraping */
  facialRecognitionScraping: boolean;
  /** Art. 5(1)(f): Emotion-inference in workplace / education */
  emotionInferenceWorkplace: boolean;
  /** Art. 5(1)(g): Biometric categorization based on sensitive attributes */
  biometricCategorization: boolean;
  /** Art. 5(1)(h): Real-time remote biometric ID in public spaces */
  realTimeBiometricPublic: boolean;
}

export function hasProhibitedPractice(
  flags: ProhibitedPracticesFlags,
): boolean {
  return Object.values(flags).some((v) => v === true);
}

export function countProhibitedPractices(
  flags: ProhibitedPracticesFlags,
): number {
  return Object.values(flags).filter((v) => v === true).length;
}

/**
 * HARD STOP: an AI system with a prohibited practice must NOT go into
 * production, unless an exception is applied (Art. 5(2), e.g. law
 * enforcement).
 */
export function canTransitionToProduction(
  stage: AiDevelopmentStage,
  flags: ProhibitedPracticesFlags,
  exceptionApplied: boolean,
  exceptionJustification: string | null,
): { allowed: boolean; reason: string; reasonCode: string } {
  if (stage !== "prototype") {
    return {
      allowed: false,
      reasonCode: "production_only_from_prototype",
      reason:
        "A transition to production is only allowed from the prototype stage.",
    };
  }

  const hasProhibited = hasProhibitedPractice(flags);

  if (hasProhibited && !exceptionApplied) {
    return {
      allowed: false,
      reasonCode: "prohibited_practice_hard_stop",
      reason:
        "HARD STOP: at least one prohibited practice (Art. 5) was detected. Without an applied exception the system cannot go into production.",
    };
  }

  if (
    hasProhibited &&
    exceptionApplied &&
    (!exceptionJustification || exceptionJustification.trim().length < 100)
  ) {
    return {
      allowed: false,
      reasonCode: "exception_justification_too_short",
      reason:
        "The exception justification must be at least 100 characters long (the law enforcement exception of Art. 5(2) requires evidence).",
    };
  }

  return { allowed: true, reasonCode: "ok", reason: "OK" };
}

// ─── Risk-Classification (Annex III + GPAI-Rules) ─────────────

export interface ClassificationContext {
  /** Annex III use cases (8 categories) */
  annexIIIBiometric: boolean;
  annexIIICriticalInfra: boolean;
  annexIIIEducation: boolean;
  annexIIIEmployment: boolean;
  annexIIIEssentialServices: boolean;
  annexIIILawEnforcement: boolean;
  annexIIIMigrationBorder: boolean;
  annexIIIJustice: boolean;
  /** Art. 6(3): exception -- purely ancillary task, not influencing the outcome */
  art6ExceptionApplies: boolean;
  /** GPAI: foundation model */
  isGpaiFoundation: boolean;
  /** GPAI-SR: > 10^25 FLOPs (systemic risk) */
  isGpaiSystemicRisk: boolean;
  /** Art. 50: limited-risk transparency obligation (chatbot, emotion recognition, deepfake) */
  hasArt50TransparencyObligation: boolean;
  /** Prohibited practices (Art. 5) */
  prohibitedFlags: ProhibitedPracticesFlags;
}

export function classifyAiSystem(ctx: ClassificationContext): {
  category: AiRiskCategory;
  reasoning: string[];
  reasoningCodes: string[];
} {
  const reasoning: string[] = [];
  const reasoningCodes: string[] = [];
  const note = (code: string, message: string) => {
    reasoningCodes.push(code);
    reasoning.push(message);
  };

  if (hasProhibitedPractice(ctx.prohibitedFlags)) {
    note(
      "prohibited_practice",
      "Prohibited practice (Art. 5) detected: category 'prohibited'.",
    );
    return { category: "prohibited", reasoning, reasoningCodes };
  }

  if (ctx.isGpaiSystemicRisk) {
    note(
      "gpai_systemic_risk",
      "GPAI with systemic risk (>10^25 FLOPs, Art. 51): category 'gpai_sr'.",
    );
    return { category: "gpai_sr", reasoning, reasoningCodes };
  }

  if (ctx.isGpaiFoundation) {
    note(
      "gpai_foundation",
      "GPAI foundation model (Art. 51): category 'gpai'.",
    );
    return { category: "gpai", reasoning, reasoningCodes };
  }

  const anyAnnexIII =
    ctx.annexIIIBiometric ||
    ctx.annexIIICriticalInfra ||
    ctx.annexIIIEducation ||
    ctx.annexIIIEmployment ||
    ctx.annexIIIEssentialServices ||
    ctx.annexIIILawEnforcement ||
    ctx.annexIIIMigrationBorder ||
    ctx.annexIIIJustice;

  if (anyAnnexIII) {
    if (ctx.art6ExceptionApplies) {
      note(
        "annex_iii_art6_exception",
        "Annex III use case detected, but the Art. 6(3) exception applies (ancillary task only): category 'limited_risk' or 'minimal_risk'.",
      );
      if (ctx.hasArt50TransparencyObligation) {
        return { category: "limited_risk", reasoning, reasoningCodes };
      }
      return { category: "minimal_risk", reasoning, reasoningCodes };
    }
    note(
      "annex_iii_high_risk",
      "Annex III use case without the Art. 6(3) exception: category 'high_risk'.",
    );
    return { category: "high_risk", reasoning, reasoningCodes };
  }

  if (ctx.hasArt50TransparencyObligation) {
    note(
      "art50_transparency",
      "Art. 50 transparency obligation (chatbot, deepfake, emotion recognition): category 'limited_risk'.",
    );
    return { category: "limited_risk", reasoning, reasoningCodes };
  }

  note("no_relevant_flags", "No relevant flags: category 'minimal_risk'.");
  return { category: "minimal_risk", reasoning, reasoningCodes };
}

// ─── High-Risk-System Pre-Production-Gate ──────────────────────

export interface HighRiskProductionReadiness {
  hasQms: boolean;
  hasRiskManagement: boolean;
  hasDataGovernance: boolean;
  hasTechnicalDocumentation: boolean;
  hasOperationalLogging: boolean;
  hasHumanOversight: boolean;
  hasConformityAssessment: boolean;
  ceMarkingAffixed: boolean;
}

export function validateHighRiskProductionGate(
  readiness: HighRiskProductionReadiness,
): Blocker[] {
  const blockers: Blocker[] = [];

  const checks: Array<[keyof HighRiskProductionReadiness, string, string]> = [
    [
      "hasQms",
      "missing_qms",
      "A QMS (Art. 17) is required for high-risk systems.",
    ],
    [
      "hasRiskManagement",
      "missing_risk_mgmt",
      "Risk management (Art. 9) is required.",
    ],
    [
      "hasDataGovernance",
      "missing_data_gov",
      "Data governance (Art. 10) is required.",
    ],
    [
      "hasTechnicalDocumentation",
      "missing_tech_doc",
      "Technical documentation (Art. 11 and Annex IV) is required.",
    ],
    [
      "hasOperationalLogging",
      "missing_op_logging",
      "Operational logging (Art. 12) is required.",
    ],
    [
      "hasHumanOversight",
      "missing_oversight",
      "Human oversight (Art. 14) is required.",
    ],
    [
      "hasConformityAssessment",
      "missing_conformity",
      "A conformity assessment (Art. 43) is required.",
    ],
    [
      "ceMarkingAffixed",
      "missing_ce_marking",
      "The CE marking must be affixed before the system is placed on the market.",
    ],
  ];

  for (const [key, code, message] of checks) {
    if (!readiness[key]) {
      blockers.push({ code, message, gate: "AI-Prod", severity: "error" });
    }
  }

  return blockers;
}
