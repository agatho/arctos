// [OP-416] Rule-based review of control evidence. Deterministic and
// explainable, no AI: every result names the rules it applied.
//
//   completeness  a file is attached (50), it has a size (25) and a type (25)
//   freshness     collected within the review period of its control
//                 (100), within two periods (50), older (0)
//   quality       a description of what the evidence shows (50) and an
//                 evidence category (50)
//
// The review period follows the control frequency; for controls that run
// more often than monthly, a monthly sample is expected.

import type { EvidenceClassification } from "./types/evidence-review";

export const EVIDENCE_REVIEW_MODEL = "rules-v1";

const PERIOD_DAYS: Record<string, number> = {
  continuous: 31,
  daily: 31,
  weekly: 31,
  monthly: 31,
  quarterly: 92,
  annually: 366,
  event_driven: 366,
  ad_hoc: 366,
};

const DAY_MS = 86_400_000;

/** Days within which evidence of a control of this frequency is current. */
export function reviewPeriodDays(frequency: string | null | undefined): number {
  return PERIOD_DAYS[frequency ?? ""] ?? 366;
}

/** A gap the rules produce: a control without evidence, or with only outdated evidence. */
type RuleGap =
  | { type: "missing_evidence"; controlTitle: string; periodDays: number }
  | {
      type: "outdated";
      controlTitle: string;
      periodDays: number;
      evidenceCount: number;
    };

/**
 * The texts stored with a rule gap. They are English, like every text in the
 * code; a page that shows them to a reader recognises them with
 * `parseEvidenceGapTexts` and takes the reader's language from the catalogue.
 */
export function evidenceGapTexts(gap: RuleGap): {
  title: string;
  description: string;
  suggestedRemediation: string;
} {
  if (gap.type === "missing_evidence") {
    return {
      title: `No evidence for "${gap.controlTitle}"`,
      description: `The control has no evidence attached; its review period is ${gap.periodDays} days.`,
      suggestedRemediation:
        "Attach evidence of the latest execution of the control.",
    };
  }
  return {
    title: `Outdated evidence for "${gap.controlTitle}"`,
    description: `All ${gap.evidenceCount} evidence item(s) are older than twice the review period (${gap.periodDays} days).`,
    suggestedRemediation:
      "Collect evidence of a current execution of the control.",
  };
}

/**
 * The reverse of `evidenceGapTexts`: the gap behind a stored title and
 * description, or null when the texts were not written by the rules (a gap
 * entered by hand, demo data).
 */
export function parseEvidenceGapTexts(
  title: string,
  description: string,
): RuleGap | null {
  const missing = /^No evidence for "([\s\S]*)"$/.exec(title);
  if (missing) {
    const d =
      /^The control has no evidence attached; its review period is (\d+) days\.$/.exec(
        description,
      );
    if (!d) return null;
    return {
      type: "missing_evidence",
      controlTitle: missing[1]!,
      periodDays: Number(d[1]),
    };
  }
  const outdated = /^Outdated evidence for "([\s\S]*)"$/.exec(title);
  if (outdated) {
    const d =
      /^All (\d+) evidence item\(s\) are older than twice the review period \((\d+) days\)\.$/.exec(
        description,
      );
    if (!d) return null;
    return {
      type: "outdated",
      controlTitle: outdated[1]!,
      evidenceCount: Number(d[1]),
      periodDays: Number(d[2]),
    };
  }
  return null;
}

interface EvidenceForReview {
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  description: string | null;
  category: string | null;
  createdAt: Date;
}

export function reviewEvidence(
  e: EvidenceForReview,
  control: { frequency: string } | null,
  now: Date,
) {
  const hasFile = !!e.fileName && e.fileName.trim() !== "";
  const hasSize = (e.fileSize ?? 0) > 0;
  const hasType = !!e.mimeType;
  const hasDescription = (e.description ?? "").trim().length >= 20;
  const hasCategory = !!e.category;
  const period = reviewPeriodDays(control?.frequency);
  const ageDays = Math.floor((now.getTime() - e.createdAt.getTime()) / DAY_MS);

  const completeness =
    (hasFile ? 50 : 0) + (hasSize ? 25 : 0) + (hasType ? 25 : 0);
  const freshness = ageDays <= period ? 100 : ageDays <= 2 * period ? 50 : 0;
  const quality = (hasDescription ? 50 : 0) + (hasCategory ? 50 : 0);

  const requirements = [
    { requirement: "An evidence file is attached", met: hasFile && hasSize },
    {
      requirement: `Collected within the review period (${period} days${control ? `, control ${control.frequency}` : ""})`,
      met: freshness === 100,
    },
    {
      requirement:
        "The description says what the evidence shows (20+ characters)",
      met: hasDescription,
    },
    { requirement: "An evidence category is set", met: hasCategory },
  ];

  let classification: EvidenceClassification;
  if (!control) classification = "inconclusive";
  else if (!hasFile || freshness === 0) classification = "non_compliant";
  else if (completeness === 100 && freshness === 100 && quality >= 50)
    classification = "compliant";
  else classification = "partially_compliant";

  const unmet = requirements.filter((r) => !r.met).map((r) => r.requirement);
  const reasoning = !control
    ? "The evidence is not attached to a control, so there is no control period or requirement to review it against."
    : unmet.length === 0
      ? `All rules met: file attached, collected ${ageDays} days ago (period ${period} days), described and categorised.`
      : `Rules not met: ${unmet.join("; ")}. Collected ${ageDays} days ago, review period ${period} days.`;

  return {
    classification,
    completeness,
    freshness,
    quality,
    ageDays,
    periodDays: period,
    requirements,
    suggestedImprovements: unmet,
    reasoning,
  };
}
