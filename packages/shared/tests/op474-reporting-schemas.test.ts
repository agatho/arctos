// [OP-474] Schemas and pure rules of financial reporting, report content and
// policy attestation (packages/shared/src/schemas/{financial-reporting,
// report-content,policy-attestation}.ts).

import { describe, it, expect } from "vitest";
import {
  ATTESTATION_CAMPAIGN_TRANSITIONS,
  BOARD_REPORT_TRANSITIONS,
  ESEF_FILING_TRANSITIONS,
  NARRATIVE_TEMPLATE_TRANSITIONS,
  XBRL_INSTANCE_TRANSITIONS,
  attestationDisplayStatus,
  attestationRespondSchema,
  boardReportStatusSchema,
  checkXbrlFact,
  consolidationAmountEur,
  createAttestationCampaignSchema,
  createBoardReportSchema,
  createConsolidationEntrySchema,
  createContentPlaceholderSchema,
  createEsefFilingSchema,
  formatPlaceholderDate,
  importXbrlTagsSchema,
  isAllowedTransition,
  narrativeBlocksToContent,
  parseNarrativeContent,
  placeholderSourceIssues,
  readNarrativeBlocks,
  renderNarrativeBlocks,
  reportingPeriodSchema,
  validateEsefFiling,
  xbrlTagDisplayStatus,
} from "../src/schemas";

const LEI = "984500ARCTOSDEMO0104";
const XHTML =
  '<html xmlns:ix="http://www.xbrl.org/2013/inlineXBRL"><body><ix:header></ix:header><ix:nonFraction name="x">1</ix:nonFraction></body></html>';

describe("status transitions", () => {
  it("allows only the listed next states", () => {
    expect(
      isAllowedTransition(BOARD_REPORT_TRANSITIONS, "draft", "in_review"),
    ).toBe(true);
    expect(
      isAllowedTransition(BOARD_REPORT_TRANSITIONS, "draft", "approved"),
    ).toBe(false);
    expect(
      isAllowedTransition(BOARD_REPORT_TRANSITIONS, "presented", "draft"),
    ).toBe(false);
    expect(
      isAllowedTransition(ESEF_FILING_TRANSITIONS, "in_review", "filed"),
    ).toBe(true);
    expect(isAllowedTransition(ESEF_FILING_TRANSITIONS, "filed", "draft")).toBe(
      false,
    );
    expect(
      isAllowedTransition(XBRL_INSTANCE_TRANSITIONS, "final", "draft"),
    ).toBe(false);
    expect(
      isAllowedTransition(NARRATIVE_TEMPLATE_TRANSITIONS, "archived", "draft"),
    ).toBe(true);
    expect(
      isAllowedTransition(
        ATTESTATION_CAMPAIGN_TRANSITIONS,
        "completed",
        "active",
      ),
    ).toBe(false);
  });

  it("treats an unknown stored status as having no successor", () => {
    expect(
      isAllowedTransition(BOARD_REPORT_TRANSITIONS, "legacy", "draft"),
    ).toBe(false);
  });
});

describe("board reports", () => {
  it("accepts the reporting period formats and nothing else", () => {
    for (const ok of ["2026", "2026-Q3", "2026-H1", "2026-09"])
      expect(reportingPeriodSchema.safeParse(ok).success).toBe(true);
    for (const bad of ["2026-Q5", "26-Q1", "2026-13", "Q3 2026"])
      expect(reportingPeriodSchema.safeParse(bad).success).toBe(false);
  });

  it("defaults type and sections and caps the sections", () => {
    const parsed = createBoardReportSchema.parse({ title: "Q3" });
    expect(parsed).toMatchObject({ reportType: "quarterly", sections: [] });
    const many = Array.from({ length: 51 }, () => ({ title: "s" }));
    expect(
      createBoardReportSchema.safeParse({ title: "Q3", sections: many })
        .success,
    ).toBe(false);
  });

  it("needs the body a report is presented to", () => {
    expect(
      boardReportStatusSchema.safeParse({ status: "presented" }).success,
    ).toBe(false);
    expect(
      boardReportStatusSchema.safeParse({
        status: "presented",
        presentedTo: "Board",
      }).success,
    ).toBe(true);
  });
});

describe("consolidation", () => {
  it("converts to EUR and keeps EUR at 1", () => {
    expect(consolidationAmountEur(1000, "NOK", 0.085)).toBe(85);
    expect(consolidationAmountEur(12.3, "EUR", 99)).toBe(12.3);
    expect(consolidationAmountEur(100, "USD", 0.923456)).toBe(92.35);
  });

  it("requires an exchange rate outside EUR and a type for eliminations", () => {
    const base = {
      entityId: "11111111-1111-4111-8111-111111111111",
      reportingPeriod: "2025",
      amount: 1,
    };
    expect(
      createConsolidationEntrySchema.safeParse({ ...base, currency: "USD" })
        .success,
    ).toBe(false);
    expect(
      createConsolidationEntrySchema.safeParse({
        ...base,
        currency: "USD",
        fxRate: 0.9,
      }).success,
    ).toBe(true);
    expect(
      createConsolidationEntrySchema.safeParse({
        ...base,
        entryType: "eliminated",
      }).success,
    ).toBe(false);
    expect(
      createConsolidationEntrySchema.safeParse({
        ...base,
        entryType: "eliminated",
        eliminationType: "intercompany",
      }).success,
    ).toBe(true);
  });
});

describe("ESEF", () => {
  it("checks the LEI with ISO 7064 MOD 97-10", () => {
    expect(
      createEsefFilingSchema.safeParse({ fiscalYear: 2025, leiCode: LEI })
        .success,
    ).toBe(true);
    expect(
      createEsefFilingSchema.safeParse({
        fiscalYear: 2025,
        leiCode: "984500ARCTOSDEMO0105",
      }).success,
    ).toBe(false);
    // lower case is normalised before the check
    expect(
      createEsefFilingSchema.parse({
        fiscalYear: 2025,
        leiCode: LEI.toLowerCase(),
      }).leiCode,
    ).toBe(LEI);
  });

  it("passes a complete filing", () => {
    expect(
      validateEsefFiling({
        leiCode: LEI,
        taxonomyVersion: "ESEF 2024",
        xhtmlContent: XHTML,
        validatedFactCount: 2,
      }),
    ).toEqual({ status: "validated", issues: [] });
  });

  it("warns about external resources and missing validated facts", () => {
    const r = validateEsefFiling({
      leiCode: LEI,
      taxonomyVersion: "ESEF 2024",
      xhtmlContent: XHTML.replace(
        "<body>",
        '<body><img src="https://cdn.example/logo.png"/>',
      ),
      validatedFactCount: 0,
    });
    expect(r.status).toBe("warnings");
    expect(r.issues.map((i) => i.code)).toEqual([
      "ESEF.DOCUMENT.EXTERNAL_RESOURCE",
      "ESEF.TAGGING.NONE_VALIDATED",
    ]);
  });

  it("fails an empty filing on every structural check", () => {
    const r = validateEsefFiling({
      leiCode: null,
      taxonomyVersion: null,
      xhtmlContent: null,
      validatedFactCount: 1,
    });
    expect(r.status).toBe("errors");
    expect(r.issues.map((i) => i.code)).toEqual([
      "ESEF.LEI.MISSING",
      "ESEF.TAXONOMY.MISSING",
      "ESEF.DOCUMENT.MISSING",
    ]);
  });

  it("refuses executable code and a document without inline XBRL", () => {
    const r = validateEsefFiling({
      leiCode: LEI,
      taxonomyVersion: "x",
      xhtmlContent: "<html><body><script>alert(1)</script></body></html>",
      validatedFactCount: 1,
    });
    expect(r.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining([
        "ESEF.IXBRL.NAMESPACE",
        "ESEF.IXBRL.HEADER",
        "ESEF.IXBRL.NO_FACTS",
        "ESEF.DOCUMENT.EXECUTABLE",
      ]),
    );
  });
});

describe("XBRL", () => {
  const monetary = {
    dataType: "monetary",
    periodType: "instant",
    isAbstract: false,
  };

  it("accepts a fact that fits its element", () => {
    expect(
      checkXbrlFact(monetary, {
        taggedValue: "-12.5",
        contextPeriod: "2025-12-31",
        unit: "EUR",
      }),
    ).toEqual([]);
    expect(
      checkXbrlFact(
        { dataType: "perShare", periodType: "duration", isAbstract: false },
        {
          taggedValue: "1.25",
          contextPeriod: "2025-01-01/2025-12-31",
          unit: null,
        },
      ),
    ).toEqual([]);
  });

  it("names every mismatch", () => {
    expect(
      checkXbrlFact(monetary, {
        taggedValue: "a lot",
        contextPeriod: "2025",
        unit: "euro",
      }),
    ).toHaveLength(3);
    expect(
      checkXbrlFact(
        { dataType: "string", periodType: "duration", isAbstract: false },
        {
          taggedValue: "Name",
          contextPeriod: "2025-12-31/2025-01-01",
          unit: null,
        },
      ),
    ).toHaveLength(1);
    expect(
      checkXbrlFact(
        { dataType: null, periodType: null, isAbstract: true },
        { taggedValue: "x", contextPeriod: "x", unit: null },
      ),
    ).toEqual(["Abstract elements cannot carry a value."]);
  });

  it("derives the element status from its facts", () => {
    expect(xbrlTagDisplayStatus([])).toBe("open");
    expect(xbrlTagDisplayStatus(["draft", "validated"])).toBe("assigned");
    expect(xbrlTagDisplayStatus(["validated", "final"])).toBe("validated");
    expect(xbrlTagDisplayStatus(["final", "rejected"])).toBe("faulty");
  });

  it("caps a tag import at 100 elements", () => {
    const tags = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ elementName: `e${i}` }));
    expect(importXbrlTagsSchema.safeParse({ tags: tags(100) }).success).toBe(
      true,
    );
    expect(importXbrlTagsSchema.safeParse({ tags: tags(101) }).success).toBe(
      false,
    );
  });
});

describe("placeholders", () => {
  it("requires the source configuration its type needs", () => {
    expect(
      placeholderSourceIssues({ sourceType: "static", staticValue: "x" }),
    ).toEqual([]);
    expect(placeholderSourceIssues({ sourceType: "static" })).toHaveLength(1);
    expect(
      placeholderSourceIssues({
        sourceType: "organization_field",
        sourceField: "lei",
      }),
    ).toEqual([]);
    expect(
      placeholderSourceIssues({
        sourceType: "entity_count",
        sourceField: "salaries",
      }),
    ).toHaveLength(1);
    expect(placeholderSourceIssues({ sourceType: "current_date" })).toEqual([]);
    expect(
      placeholderSourceIssues({
        sourceType: "current_date",
        formatPattern: "yy",
      }),
    ).toHaveLength(1);
    expect(placeholderSourceIssues({ sourceType: "sql" })).toHaveLength(1);
  });

  it("validates token format and source on create", () => {
    expect(
      createContentPlaceholderSchema.safeParse({
        token: "RISKS_OPEN",
        label: "x",
        sourceType: "entity_count",
        sourceField: "risks_open",
      }).success,
    ).toBe(true);
    expect(
      createContentPlaceholderSchema.safeParse({
        token: "risks",
        label: "x",
        sourceType: "static",
        staticValue: "x",
      }).success,
    ).toBe(false);
    expect(
      createContentPlaceholderSchema.safeParse({
        token: "BOARD",
        label: "x",
        sourceType: "static",
      }).success,
    ).toBe(false);
  });

  it("formats the current date", () => {
    const d = new Date("2026-08-05T10:00:00Z");
    expect(formatPlaceholderDate(d, "yyyy-MM-dd")).toBe("2026-08-05");
    expect(formatPlaceholderDate(d, "dd.MM.yyyy")).toBe("05.08.2026");
    expect(formatPlaceholderDate(d, "MM/dd/yyyy")).toBe("08/05/2026");
    expect(formatPlaceholderDate(d, "yyyy")).toBe("2026");
    expect(formatPlaceholderDate(d, "quarter")).toBe("Q3 2026");
  });
});

describe("narrative templates", () => {
  it("parses, round-trips and renders template text", () => {
    const text =
      "At {{REPORT_DATE}}: {{RISKS_OPEN}} open, {{ RISKS_OPEN }} again.";
    const { blocks, placeholders } = parseNarrativeContent(text);
    expect(placeholders).toEqual(["REPORT_DATE", "RISKS_OPEN"]);
    expect(narrativeBlocksToContent(blocks)).toBe(
      "At {{REPORT_DATE}}: {{RISKS_OPEN}} open, {{RISKS_OPEN}} again.",
    );
    expect(renderNarrativeBlocks(blocks, { RISKS_OPEN: "4" })).toEqual({
      text: "At {{REPORT_DATE}}: 4 open, 4 again.",
      missing: ["REPORT_DATE"],
    });
  });

  it("leaves lower-case braces as text", () => {
    expect(parseNarrativeContent("{{name}}").placeholders).toEqual([]);
  });

  it("reads stored blocks defensively", () => {
    expect(readNarrativeBlocks(null)).toEqual([]);
    expect(
      readNarrativeBlocks([
        { kind: "placeholder", value: "A_B" },
        { value: 3 },
        "x",
        { kind: "condition", value: "t" },
      ]),
    ).toEqual([
      { kind: "placeholder", value: "A_B" },
      { kind: "text", value: "t" },
    ]);
  });
});

describe("attestation", () => {
  it("needs a target role or named users", () => {
    expect(
      createAttestationCampaignSchema.safeParse({
        name: "x",
        dueDate: "2026-12-01",
      }).success,
    ).toBe(false);
    // [OP-487] A campaign names its type and statement; no policies.
    const ok = createAttestationCampaignSchema.parse({
      name: "x",
      description: "I completed the training.",
      campaignType: "training",
      dueDate: "2026-12-01",
      targetRole: "auditor",
    });
    expect(ok).toMatchObject({
      campaignType: "training",
      controlIds: [],
      reminderDays: [7, 3, 1],
    });
    expect(
      createAttestationCampaignSchema.safeParse({
        name: "x",
        description: "I completed the training.",
        campaignType: "training",
        dueDate: "2026-12-01",
        targetRole: "emperor",
      }).success,
    ).toBe(false);
  });

  it("asks for a reason when declining", () => {
    expect(
      attestationRespondSchema.safeParse({ response: "declined" }).success,
    ).toBe(false);
    expect(
      attestationRespondSchema.safeParse({
        response: "declined",
        comment: "outdated",
      }).success,
    ).toBe(true);
    expect(
      attestationRespondSchema.safeParse({ response: "acknowledged" }).success,
    ).toBe(true);
    expect(
      attestationRespondSchema.safeParse({ response: "expired" }).success,
    ).toBe(false);
  });

  it("shows an active campaign past its due date as overdue", () => {
    expect(attestationDisplayStatus("active", "2026-01-01", "2026-02-01")).toBe(
      "overdue",
    );
    expect(attestationDisplayStatus("active", "2026-03-01", "2026-02-01")).toBe(
      "active",
    );
    expect(
      attestationDisplayStatus("completed", "2026-01-01", "2026-02-01"),
    ).toBe("completed");
  });
});
