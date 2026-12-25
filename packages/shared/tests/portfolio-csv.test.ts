import { describe, expect, it } from "vitest";
import { mapPortfolioCsv } from "../src/portfolio-csv";

describe("OP-413 application portfolio CSV", () => {
  it("maps English and German headers, labels and number formats", () => {
    const { rows, errors, unknownColumns } = mapPortfolioCsv(
      [
        "Name",
        "Lizenzmodell",
        "TIME",
        "Jährliche Kosten",
        "Business value",
        "Go-Live",
        "Remarks",
      ],
      [
        ["CRM", "SaaS", "Investieren", "12.000", "4", "01.03.2024", "x"],
        ["ERP", "on_premise", "migrate", "1.234,56", "5", "2019-07-01", ""],
        ["Wiki", "Open Source", "tolerate", "1,234.5", "", "", ""],
      ],
    );
    expect(errors).toEqual([]);
    expect(unknownColumns).toEqual(["Remarks"]);
    expect(rows).toEqual([
      {
        name: "CRM",
        licenseType: "saas",
        timeClassification: "invest",
        annualCost: 12000,
        businessValue: 4,
        goLiveDate: "2024-03-01",
      },
      {
        name: "ERP",
        licenseType: "on_premise",
        timeClassification: "migrate",
        annualCost: 1234.56,
        businessValue: 5,
        goLiveDate: "2019-07-01",
      },
      {
        name: "Wiki",
        licenseType: "open_source",
        timeClassification: "tolerate",
        annualCost: 1234.5,
      },
    ]);
  });

  it("reports every problem with its row instead of guessing", () => {
    const { rows, errors } = mapPortfolioCsv(
      ["Name", "TIME", "Business value", "Go-live"],
      [
        ["CRM", "keep", "4", ""],
        ["ERP", "invest", "7", "31.02.2024"],
        ["", "invest", "", ""],
        ["crm", "invest", "", ""],
      ],
    );
    expect(rows).toEqual([]);
    expect(errors.map((e) => e.row)).toEqual([2, 3, 3, 4, 5]);
    expect(errors[0]!.message).toContain('unknown value "keep"');
    expect(errors[1]!.message).toContain("1-5");
    expect(errors[3]!.message).toBe("Name is empty");
    expect(errors[4]!.message).toContain("row 2");
    // [OP-506] The codes a page translates.
    expect(errors.map((e) => e.code)).toEqual([
      "unknown_value",
      "integer_range",
      "not_a_date",
      "name_empty",
      "duplicate_name",
    ]);
    expect(errors[1]!.params).toMatchObject({ min: 1, max: 5 });
  });

  it("needs a name column", () => {
    expect(mapPortfolioCsv(["Vendor"], [["x"]]).errors).toEqual([
      { row: 1, message: 'No "Name" column', code: "no_name_column" },
    ]);
  });
});
