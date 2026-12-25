// [OP-473] ESG annual report approval workflow and the parameter schemas of
// the ESG routes added with it.

import { describe, it, expect } from "vitest";
import {
  ESG_REPORT_ACTIONS,
  ESG_REPORT_ACTION_RULES,
  ESG_REPORT_STATUSES,
  isEsgReportAction,
  validateEsgReportAction,
} from "../src/state-machines/esg-annual-report";
import {
  esgEmissionsQuerySchema,
  esgReportExportQuerySchema,
  esgReportingYearSchema,
  updateEsrsMetricSchema,
} from "../src/schemas";

describe("validateEsgReportAction", () => {
  it("walks the happy path draft -> in_review -> approved -> published", () => {
    expect(validateEsgReportAction("draft", "submit")).toEqual({
      ok: true,
      to: "in_review",
    });
    expect(validateEsgReportAction("in_review", "approve")).toEqual({
      ok: true,
      to: "approved",
    });
    expect(validateEsgReportAction("approved", "publish")).toEqual({
      ok: true,
      to: "published",
    });
  });

  it("reverts to draft from in_review and from approved", () => {
    expect(validateEsgReportAction("in_review", "revert")).toEqual({
      ok: true,
      to: "draft",
    });
    expect(validateEsgReportAction("approved", "revert")).toEqual({
      ok: true,
      to: "draft",
    });
  });

  it("refuses skipping a step", () => {
    const result = validateEsgReportAction("draft", "approve");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("in_review");
    expect(validateEsgReportAction("in_review", "publish").ok).toBe(false);
    expect(validateEsgReportAction("draft", "publish").ok).toBe(false);
  });

  it("treats published as terminal", () => {
    for (const action of ESG_REPORT_ACTIONS) {
      expect(validateEsgReportAction("published", action).ok).toBe(false);
    }
  });

  it("every rule targets a known status and starts from known statuses", () => {
    for (const action of ESG_REPORT_ACTIONS) {
      const rule = ESG_REPORT_ACTION_RULES[action];
      expect(ESG_REPORT_STATUSES).toContain(rule.to);
      for (const from of rule.from) expect(ESG_REPORT_STATUSES).toContain(from);
      expect(rule.roles.length).toBeGreaterThan(0);
    }
  });

  it("keeps approval and publication with oversight roles", () => {
    for (const action of ["approve", "publish", "revert"] as const) {
      expect([...ESG_REPORT_ACTION_RULES[action].roles].sort()).toEqual([
        "admin",
        "esg_manager",
      ]);
    }
    expect(ESG_REPORT_ACTION_RULES.submit.roles).toContain("esg_contributor");
    expect(ESG_REPORT_ACTION_RULES.submit.roles).not.toContain("viewer");
  });

  it("recognises actions", () => {
    expect(isEsgReportAction("submit")).toBe(true);
    expect(isEsgReportAction("delete")).toBe(false);
    expect(isEsgReportAction(3)).toBe(false);
  });
});

describe("esgReportingYearSchema", () => {
  it("coerces a path segment", () => {
    expect(esgReportingYearSchema.parse("2025")).toBe(2025);
  });

  it("rejects non-numeric and out-of-range values", () => {
    expect(esgReportingYearSchema.safeParse("abc").success).toBe(false);
    expect(esgReportingYearSchema.safeParse("1999").success).toBe(false);
    expect(esgReportingYearSchema.safeParse("2101").success).toBe(false);
    expect(esgReportingYearSchema.safeParse("2025.5").success).toBe(false);
  });
});

describe("esgEmissionsQuerySchema", () => {
  it("allows an omitted year", () => {
    expect(esgEmissionsQuerySchema.parse({})).toEqual({});
  });

  it("parses a given year", () => {
    expect(esgEmissionsQuerySchema.parse({ year: "2024" })).toEqual({
      year: 2024,
    });
  });
});

describe("esgReportExportQuerySchema", () => {
  it("defaults to json", () => {
    expect(esgReportExportQuerySchema.parse({})).toEqual({ format: "json" });
  });

  it("accepts pdf and rejects unknown formats", () => {
    expect(esgReportExportQuerySchema.parse({ format: "pdf" }).format).toBe(
      "pdf",
    );
    expect(
      esgReportExportQuerySchema.safeParse({ format: "docx" }).success,
    ).toBe(false);
  });
});

describe("updateEsrsMetricSchema", () => {
  it("accepts a partial update without injecting defaults", () => {
    expect(updateEsrsMetricSchema.parse({ name: "Energy use" })).toEqual({
      name: "Energy use",
    });
  });

  it("allows clearing nullable fields", () => {
    const result = updateEsrsMetricSchema.parse({
      responsibleUserId: null,
      calculationFormula: null,
    });
    expect(result.responsibleUserId).toBeNull();
    expect(result.calculationFormula).toBeNull();
  });

  it("rejects an empty body", () => {
    expect(updateEsrsMetricSchema.safeParse({}).success).toBe(false);
  });

  it("rejects unknown keys and invalid values", () => {
    expect(
      updateEsrsMetricSchema.safeParse({ datapointId: "x", name: "n" }).success,
    ).toBe(false);
    expect(
      updateEsrsMetricSchema.safeParse({ frequency: "weekly" }).success,
    ).toBe(false);
    expect(updateEsrsMetricSchema.safeParse({ name: "" }).success).toBe(false);
  });
});
