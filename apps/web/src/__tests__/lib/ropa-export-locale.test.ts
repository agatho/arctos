// [OP-497] The process RoPA export (CSV and the HTML behind its PDF) is
// written in the requested language; it used to be fixed German with
// transliterated umlauts and a de-DE cut-off date.

import { describe, it, expect } from "vitest";
import { rowsToCsv, rowsToHtml, type RopaRow } from "@/lib/ropa-export";

const row: RopaRow = {
  processId: "p-1",
  processName: "Payroll",
  department: "HR",
  processingPurpose: "Salary payment",
  legalBasis: "contract",
  legalBasisDetail: null,
  dataSubjectCategories: ["Employees"],
  personalDataCategories: ["Bank details"],
  specialCategories: null,
  recipients: ["Tax office"],
  thirdCountryTransfers: false,
  thirdCountrySafeguards: null,
  retentionPeriodDescription: "10 years",
  retentionPeriodMonths: 120,
  tomDescription: null,
  requiresDpia: true,
  controllerOrgName: null,
  processorVendorNames: null,
};

describe("OP-497 RoPA export language", () => {
  it("writes the CSV in German", () => {
    const [header, line] = rowsToCsv([row], "de").split("\n");
    expect(header).toContain("Rechtsgrundlage");
    expect(header).toContain("Drittlandübermittlung");
    expect(line).toContain("Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO)");
    expect(line).toContain("Nein");
    expect(line).toContain("Ja");
  });

  it("writes the CSV in English", () => {
    const [header, line] = rowsToCsv([row], "en").split("\n");
    expect(header).toContain("Legal basis");
    expect(header).not.toContain("Rechtsgrundlage");
    expect(line).toContain("Performance of a contract (Art. 6(1)(b) GDPR)");
    expect(line).toContain("No");
    expect(line).toContain("Yes");
  });

  it("writes the PDF document in the requested language", () => {
    const de = rowsToHtml([row], "Example Org", "de");
    const en = rowsToHtml([row], "Example Org", "en");
    expect(de).toContain("Verzeichnis von Verarbeitungstätigkeiten");
    expect(de).toContain("Stichtag");
    expect(de).toContain("120 Monate");
    expect(en).toContain("Record of processing activities");
    expect(en).toContain("As of");
    expect(en).toContain("120 months");
    expect(en).not.toContain("Stichtag");
  });
});
