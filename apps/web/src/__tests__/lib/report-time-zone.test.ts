// [OP-506] The standard reports (PDF and Excel) and the attestation export
// show timestamps in the organisation's zone; a SQL `date` stays the same
// calendar day in every zone.

import { describe, expect, it } from "vitest";
import { formatCell } from "@/lib/reporting/core";
import { toExcelValue } from "@/lib/reporting/excel-renderer";
import { buildAttestationCsv } from "@/lib/attestation-report";

// 23:30 UTC on 31 March: already 1 April in Berlin, still 31 March in New York.
const LATE = new Date("2026-03-31T23:30:00Z");

describe("formatCell with a time zone", () => {
  it("shows a timestamp's day in the given zone", () => {
    expect(formatCell(LATE, "date", "de", "Europe/Berlin")).toBe("01.04.2026");
    expect(formatCell(LATE, "date", "de", "America/New_York")).toBe(
      "31.03.2026",
    );
  });

  it("keeps a SQL date on its day in a zone west of UTC", () => {
    expect(formatCell("2026-04-01", "date", "en", "America/New_York")).toBe(
      "04/01/2026",
    );
  });

  it("shows the time of a timestamp in the zone with its short name", () => {
    const berlin = formatCell(LATE, "text", "de", "Europe/Berlin");
    expect(berlin).toContain("01:30");
    const ny = formatCell(LATE, "text", "en", "America/New_York");
    expect(ny).toContain("7:30");
    expect(ny).toMatch(/EDT/);
  });

  it("falls back to the platform zone", () => {
    expect(formatCell(LATE, "date", "de")).toBe("01.04.2026");
  });
});

describe("toExcelValue with a time zone", () => {
  it("writes a timestamp as its day in the zone at UTC midnight", () => {
    expect(toExcelValue(LATE, "date", "de", "Europe/Berlin")).toEqual(
      new Date("2026-04-01T00:00:00Z"),
    );
    expect(toExcelValue(LATE, "date", "de", "America/New_York")).toEqual(
      new Date("2026-03-31T00:00:00Z"),
    );
  });

  it("writes a SQL date unchanged", () => {
    expect(
      toExcelValue("2026-04-01", "date", "en", "Pacific/Honolulu"),
    ).toEqual(new Date("2026-04-01T00:00:00Z"));
  });

  it("writes a timestamp outside a date column as text in the zone", () => {
    expect(toExcelValue(LATE, undefined, "de", "Europe/Berlin")).toContain(
      "01:30",
    );
  });
});

describe("attestation export", () => {
  const data = (timeZone?: string) => ({
    orgName: "Org",
    campaign: {
      name: "Q1",
      description: null,
      campaignType: "policy",
      status: "active",
      dueDate: "2026-04-01",
      startedAt: null,
      completedAt: null,
    },
    controls: [],
    responses: [
      {
        userName: "A",
        userEmail: "a@example.test",
        response: "acknowledged",
        comment: null,
        attestedAt: LATE,
      },
    ],
    timeZone,
  });

  it("dates the answer in the organisation's zone", () => {
    expect(buildAttestationCsv(data("Europe/Berlin"), "de")).toContain(
      "1.4.2026",
    );
    expect(buildAttestationCsv(data("America/New_York"), "de")).toContain(
      "31.3.2026",
    );
  });
});
