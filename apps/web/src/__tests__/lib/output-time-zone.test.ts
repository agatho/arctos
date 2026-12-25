// [OP-506 / OP-450] Server output shows timestamps in the organisation's
// time zone. The server runs in UTC, so a breach deadline of 01:30 local
// time used to read 23:30 of the previous day in PDFs and exports.
import { describe, it, expect, vi } from "vitest";

vi.mock("@grc/db", () => {
  const table = new Proxy({}, { get: () => "col" });
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "from", "where", "limit"]) chain[m] = () => chain;
  (chain as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve(rows.shift() ?? []);
  return { db: chain, organization: table, user: table };
});
vi.mock("drizzle-orm", () => ({ eq: () => ({}) }));

const rows: unknown[][] = [];

import { formatDate, formatDateTime, formatDay } from "@/lib/format";
import { outputFormatter } from "@/lib/output-i18n";
import { organisationTimeZone } from "@/lib/output-locale";
import { pdfChrome } from "@/lib/pdf";

describe("formatDateTime with a time zone", () => {
  it("shows Berlin time with the zone name on both sides of a DST change", () => {
    expect(formatDateTime("2026-03-29T00:30:00Z", "de", "Europe/Berlin")).toBe(
      "29.03.2026, 01:30 MEZ",
    );
    expect(formatDateTime("2026-03-29T01:30:00Z", "de", "Europe/Berlin")).toBe(
      "29.03.2026, 03:30 MESZ",
    );
    expect(formatDateTime("2026-10-25T00:30:00Z", "de", "Europe/Berlin")).toBe(
      "25.10.2026, 02:30 MESZ",
    );
    expect(formatDateTime("2026-10-25T01:30:00Z", "de", "Europe/Berlin")).toBe(
      "25.10.2026, 02:30 MEZ",
    );
  });

  it("puts the day of a late-evening UTC timestamp where the zone has it", () => {
    expect(formatDate("2026-12-31T23:30:00Z", "de", "Europe/Berlin")).toBe(
      "01.01.2027",
    );
    expect(formatDate("2026-12-31T23:30:00Z", "de", "UTC")).toBe("31.12.2026");
  });

  it("keeps calendar days zone-free (and reads YYYY-MM-DD as UTC)", () => {
    expect(formatDay("2026-03-29", "de")).toBe("29.03.2026");
    expect(formatDay("2026-03-29", "en")).toBe("03/29/2026");
  });
});

describe("outputFormatter", () => {
  it("formats timestamps in the given zone, Europe/Berlin by default", () => {
    const at = "2026-07-01T22:15:00Z";
    expect(outputFormatter("de").dateTime(at)).toBe("02.07.2026, 00:15 MESZ");
    expect(outputFormatter("de", "UTC").dateTime(at)).toBe(
      "01.07.2026, 22:15 UTC",
    );
    expect(outputFormatter("en", "America/New_York").dateTime(at)).toMatch(
      /^07\/01\/2026, 6:15\sPM\sEDT$/,
    );
    expect(outputFormatter("de").date(at)).toBe("02.07.2026");
    expect(outputFormatter("de", "America/New_York").longDate(at)).toBe(
      "1. Juli 2026",
    );
  });

  it("the PDF cover states the generation time in the organisation's zone", () => {
    const { meta } = pdfChrome({
      locale: "en",
      generatedAt: new Date("2026-03-29T01:30:00Z"),
      timeZone: "Europe/Berlin",
    });
    expect(meta).toMatch(/03\/29\/2026, 3:30\sAM\sGMT\+2/);
  });
});

describe("organisationTimeZone", () => {
  it("reads organization.time_zone and falls back to Europe/Berlin", async () => {
    rows.push([{ timeZone: "Asia/Tokyo" }]);
    expect(await organisationTimeZone("org-1")).toBe("Asia/Tokyo");
    rows.push([{ timeZone: "Not/AZone" }]);
    expect(await organisationTimeZone("org-1")).toBe("Europe/Berlin");
    rows.push([]);
    expect(await organisationTimeZone("org-1")).toBe("Europe/Berlin");
    expect(await organisationTimeZone(null)).toBe("Europe/Berlin");
  });
});
