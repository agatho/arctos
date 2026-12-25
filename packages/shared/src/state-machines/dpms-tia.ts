// DPMS TIA Helpers (GDPR Art. 44-49, Schrems II)
//
// TIA has no status enum of its own in the schema -- we use risk_rating as
// the workflow signal. Still central validation + Schrems II logic.

import type { TiaRiskRating, TiaLegalBasis } from "../types/dpms";
export type { TiaRiskRating, TiaLegalBasis };

export interface Blocker {
  code: string;
  message: string;
  gate: string;
  severity: "error" | "warning";
}

export interface TiaSnapshot {
  title: string | null;
  transferCountry: string | null;
  legalBasis: TiaLegalBasis | null;
  schremsIiAssessment: string | null;
  riskRating: TiaRiskRating | null;
  supportingDocuments: string | null;
  responsibleId: string | null;
  assessmentDate: string | null;
  nextReviewDate: string | null;
}

/**
 * TIA gate: validation at the approve step (e.g. TIA quality is checked on
 * RoPA activate).
 */
export function validateTiaQuality(snapshot: TiaSnapshot): Blocker[] {
  const blockers: Blocker[] = [];

  if (!snapshot.title || snapshot.title.trim().length === 0) {
    blockers.push({
      code: "missing_title",
      message: "The TIA needs a title.",
      gate: "TIA-1",
      severity: "error",
    });
  }

  if (
    !snapshot.transferCountry ||
    snapshot.transferCountry.trim().length === 0
  ) {
    blockers.push({
      code: "missing_transfer_country",
      message: "The recipient country must be set.",
      gate: "TIA-1",
      severity: "error",
    });
  }

  if (!snapshot.legalBasis) {
    blockers.push({
      code: "missing_legal_basis",
      message:
        "The legal mechanism must be named (adequacy | sccs | bcrs | ...).",
      gate: "TIA-1",
      severity: "error",
    });
  }

  if (
    !snapshot.schremsIiAssessment ||
    snapshot.schremsIiAssessment.trim().length < 200
  ) {
    blockers.push({
      code: "schrems_ii_assessment_too_short",
      message:
        "The Schrems II assessment must be at least 200 characters long (legal + practical analysis).",
      gate: "TIA-1",
      severity: "error",
    });
  }

  if (!snapshot.assessmentDate) {
    blockers.push({
      code: "missing_assessment_date",
      message: "assessmentDate is required.",
      gate: "TIA-1",
      severity: "error",
    });
  }

  if (!snapshot.nextReviewDate) {
    blockers.push({
      code: "missing_next_review",
      message: "nextReviewDate recommended (typically 12 months).",
      gate: "TIA-1",
      severity: "warning",
    });
  }

  if (!snapshot.responsibleId) {
    blockers.push({
      code: "missing_responsible",
      message: "A responsible person (DPO/legal) must be assigned.",
      gate: "TIA-1",
      severity: "warning",
    });
  }

  return blockers;
}

// ─── Schrems II risk logic ────────────────────────────────────
//
// EU adequacy decisions (as of 2026-04): in reality the list is dynamic
// (retrievable via the Commission feed), here static for an offline-safe
// check.

// EU and EEA states (EU-27 + IS/LI/NO). The one valid declaration.
//
// [Wave 8c] It previously lived in TWO places: as a local copy in
// `apps/web/src/app/api/v1/tprm/sub-processors/route.ts` (OP-201) and as an
// array in `types/eam-advanced.ts` — the latter since e40ab5a5 and without a
// single user. While merging, a THIRD one initially came into being here,
// because only the copy in the route was searched for; that was corrected in
// the same wave and recorded in detail in `types/eam-advanced.ts`.
//
// It belongs here, next to the adequacy list: both answer the same question
// and must be maintained together. That there remains exactly one
// declaration per name is checked by
// `packages/shared/tests/dpms-tia-retention.test.ts`.
export const EU_EEA_COUNTRIES = new Set([
  // EU-27
  "AT",
  "BE",
  "BG",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "HU",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
  // EEA without EU
  "IS",
  "LI",
  "NO",
]);

export const ADEQUACY_COUNTRIES = new Set([
  "AD", // Andorra
  "AR", // Argentina (partial)
  "CA", // Canada (commercial)
  "FO", // Faroe Islands
  "GG",
  "JE",
  "IM", // UK Crown Dependencies
  "IL", // Israel
  "JP", // Japan (private sector)
  "NZ", // New Zealand
  "CH", // Switzerland
  "UY", // Uruguay
  "KR", // South Korea
  "GB", // UK
  "US", // USA (EU-US Data Privacy Framework, 2023)
]);

export type LegalMechanism =
  "adequacy" | "sccs" | "bcrs" | "certifications" | "art_49" | "none";

export interface TransferRiskAssessment {
  country: string;
  hasAdequacy: boolean;
  requiresFallback: boolean;
  recommendedMechanism: LegalMechanism;
  reason: string;
}

export function assessTransferRisk(
  countryCode: string,
): TransferRiskAssessment {
  const c = countryCode.toUpperCase().trim();
  if (ADEQUACY_COUNTRIES.has(c)) {
    return {
      country: c,
      hasAdequacy: true,
      requiresFallback: false,
      recommendedMechanism: "adequacy",
      reason:
        "An EU adequacy decision exists -- no fallback needed (as of 2026, verify against the current list).",
    };
  }
  return {
    country: c,
    hasAdequacy: false,
    requiresFallback: true,
    recommendedMechanism: "sccs",
    reason:
      "No adequacy decision. The standard mechanism is SCCs (EU standard contractual clauses 2021/914) + a TIA with a Schrems II analysis.",
  };
}
