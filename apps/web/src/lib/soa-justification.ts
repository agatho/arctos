// [OP-519] ISO/IEC 27001 6.1.3 d: the Statement of Applicability states the
// reason for every excluded control. Shared by the single and the bulk
// update of a SoA entry.

interface SoaApplicabilityState {
  applicability: string;
  applicabilityJustification: string | null;
}

interface SoaApplicabilityUpdate {
  applicability?: string;
  applicabilityJustification?: string | null;
}

/** True when the entry would end up excluded without a justification. */
export function lacksExclusionJustification(
  existing: SoaApplicabilityState,
  update: SoaApplicabilityUpdate,
): boolean {
  const applicability = update.applicability ?? existing.applicability;
  const justification =
    update.applicabilityJustification !== undefined
      ? update.applicabilityJustification
      : existing.applicabilityJustification;
  return applicability === "not_applicable" && !justification?.trim();
}
