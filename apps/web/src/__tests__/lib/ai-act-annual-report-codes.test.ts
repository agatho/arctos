// [OP-506] The AI Act annual report reaches page and PDF only as codes with
// figures. Every code and section the aggregation can produce has a sentence
// in both languages, and the page words them from the same catalogue entries.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computeAnnualReport, type AnnualReportInput } from "@grc/shared";
import { outputTranslator } from "@/lib/output-i18n";

const worst: AnnualReportInput = {
  year: 2026,
  systems: {
    total: 12,
    byRisk: { unacceptable: 1, high: 4, limited: 3, minimal: 4 },
    compliant: 6,
    nonCompliant: 5,
    inAssessment: 1,
  },
  conformityAssessments: { completed: 5, passed: 3, failed: 2, pending: 1 },
  incidents: {
    totalReported: 7,
    seriousIncidents: 2,
    overdueNotifications: 1,
    averageTimeToNotifyHours: 30,
  },
  fria: { required: 4, completed: 2, approved: 1 },
  qms: { avgMaturity: 85, readyForCe: 2, notReadyForCe: 1 },
  gpai: { total: 2, systemic: 1 },
  correctiveActions: { open: 1, closed: 9, overdue: 3 },
};

describe("AI Act annual report wording", () => {
  const report = computeAnnualReport(worst);
  const items = [...report.criticalFindingItems, ...report.highlightItems];

  it("produces every finding and highlight code for this input", () => {
    expect(items.map((i) => i.code).sort()).toEqual(
      [
        "correctiveClosure",
        "failedConformity",
        "friaCoverage",
        "overdueCorrectiveActions",
        "overdueNotifications",
        "qmsMaturity",
        "unacceptableSystems",
      ].sort(),
    );
  });

  it.each(["de", "en"] as const)(
    "words every item and section in %s without gaps",
    (locale) => {
      const t = outputTranslator(locale, "serverOutput.documents.aiActAnnual");
      for (const item of items) {
        expect(t.has(`findings.${item.code}`)).toBe(true);
        expect(t(`findings.${item.code}`, item.params)).not.toMatch(/[{}]/);
      }
      for (const [key, section] of Object.entries(report.sections)) {
        expect(t.has(`narrative.${key}`)).toBe(true);
        expect(t(`narrative.${key}`, section.params)).not.toMatch(/[{}]/);
      }
    },
  );

  it("German and English differ", () => {
    const de = outputTranslator("de", "serverOutput.documents.aiActAnnual");
    const en = outputTranslator("en", "serverOutput.documents.aiActAnnual");
    expect(de("narrative.systems", report.sections.systems.params)).not.toBe(
      en("narrative.systems", report.sections.systems.params),
    );
  });

  it("the page renders codes, not server sentences", () => {
    const src = readFileSync(
      join(
        __dirname,
        "..",
        "..",
        "app",
        "(dashboard)",
        "ai-act",
        "annual-report",
        "[year]",
        "page.tsx",
      ),
      "utf8",
    );
    expect(src).toContain(
      'useTranslations("serverOutput.documents.aiActAnnual")',
    );
    expect(src).toContain("criticalFindingItems");
    expect(src).not.toMatch(/\.narrative\b|data\.criticalFindings\b/);
  });
});
