// [OP-491] Reassessment interval by vendor tier, applied when a due-diligence
// questionnaire is accepted (lib/tprm/vendor-reassessment.ts).

import { describe, it, expect } from "vitest";
import {
  REASSESSMENT_INTERVAL_MONTHS,
  assessmentDates,
} from "@/lib/tprm/vendor-reassessment";

const AT = new Date("2026-10-29T15:30:00Z");

describe("assessmentDates", () => {
  it("documents the intervals per tier", () => {
    expect(REASSESSMENT_INTERVAL_MONTHS).toEqual({
      critical: 12,
      important: 12,
      standard: 24,
      low_risk: 36,
    });
  });

  it.each([
    ["critical", "2027-10-29"],
    ["important", "2027-10-29"],
    ["standard", "2028-10-29"],
    ["low_risk", "2029-10-29"],
  ])("schedules a %s vendor for %s", (tier, next) => {
    expect(assessmentDates(tier, AT)).toEqual({
      lastAssessmentDate: "2026-10-29",
      nextAssessmentDate: next,
    });
  });

  it("falls back to the shortest interval for an unknown tier", () => {
    expect(assessmentDates(undefined, AT).nextAssessmentDate).toBe(
      "2027-10-29",
    );
    expect(assessmentDates("unknown", AT).nextAssessmentDate).toBe(
      "2027-10-29",
    );
  });

  it("clamps to the end of a shorter month", () => {
    expect(
      assessmentDates("critical", new Date("2024-02-29T00:00:00Z"))
        .nextAssessmentDate,
    ).toBe("2025-02-28");
    expect(
      assessmentDates("critical", new Date("2026-01-31T00:00:00Z"))
        .nextAssessmentDate,
    ).toBe("2027-01-31");
  });
});
