import { describe, expect, it } from "vitest";
import { reviewEvidence } from "../src/evidence-review-rules";

const now = new Date("2026-10-23T00:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
const good = {
  fileName: "access-review-q3.xlsx",
  fileSize: 48_000,
  mimeType: "application/vnd.ms-excel",
  description: "Quarterly access review of the ERP admin accounts, signed off",
  category: "report",
  createdAt: daysAgo(30),
};

describe("OP-416 rule-based evidence review", () => {
  it("is compliant when every rule is met", () => {
    const r = reviewEvidence(good, { frequency: "quarterly" }, now);
    expect(r).toMatchObject({
      classification: "compliant",
      completeness: 100,
      freshness: 100,
      quality: 100,
      periodDays: 92,
    });
    expect(r.suggestedImprovements).toEqual([]);
  });

  it("grades freshness against the control period", () => {
    const old = { ...good, createdAt: daysAgo(150) };
    expect(reviewEvidence(old, { frequency: "quarterly" }, now)).toMatchObject({
      freshness: 50,
      classification: "partially_compliant",
    });
    expect(
      reviewEvidence(
        { ...good, createdAt: daysAgo(200) },
        { frequency: "quarterly" },
        now,
      ),
    ).toMatchObject({ freshness: 0, classification: "non_compliant" });
    // Daily controls expect a monthly sample.
    expect(reviewEvidence(old, { frequency: "daily" }, now).periodDays).toBe(
      31,
    );
  });

  it("is non-compliant without a file and inconclusive without a control", () => {
    expect(
      reviewEvidence(
        { ...good, fileName: null, fileSize: null },
        { frequency: "annually" },
        now,
      ).classification,
    ).toBe("non_compliant");
    const r = reviewEvidence(good, null, now);
    expect(r.classification).toBe("inconclusive");
    expect(r.reasoning).toContain("not attached to a control");
  });

  it("names the unmet rules", () => {
    const r = reviewEvidence(
      { ...good, description: "scan", category: null },
      { frequency: "annually" },
      now,
    );
    expect(r.classification).toBe("partially_compliant");
    expect(r.suggestedImprovements).toHaveLength(2);
    expect(r.reasoning).toContain("Rules not met");
  });
});
