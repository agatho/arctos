// [OP-506 / OP-450] Time zone helpers for server output.
import { describe, it, expect } from "vitest";
import {
  DEFAULT_TIME_ZONE,
  calendarDayIn,
  formatTimestampIn,
  isValidTimeZone,
  resolveTimeZone,
} from "../src/locales";
import { updateOrgLanguagesSchema } from "../src/schemas/translation";

describe("isValidTimeZone / resolveTimeZone", () => {
  it("accepts IANA names and UTC, rejects anything else", () => {
    expect(isValidTimeZone("Europe/Berlin")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone(null)).toBe(false);
    expect(isValidTimeZone("x".repeat(65))).toBe(false);
  });

  it("falls back to Europe/Berlin", () => {
    expect(DEFAULT_TIME_ZONE).toBe("Europe/Berlin");
    expect(resolveTimeZone(undefined)).toBe("Europe/Berlin");
    expect(resolveTimeZone("Nowhere/Land")).toBe("Europe/Berlin");
    expect(resolveTimeZone("Asia/Tokyo")).toBe("Asia/Tokyo");
  });
});

describe("formatTimestampIn across DST", () => {
  it("spring forward in Berlin: 01:30 CET, then 03:30 CEST", () => {
    expect(
      formatTimestampIn("2026-03-29T00:30:00Z", "de", "Europe/Berlin"),
    ).toBe("29.03.2026, 01:30 MEZ");
    expect(
      formatTimestampIn("2026-03-29T01:30:00Z", "de", "Europe/Berlin"),
    ).toBe("29.03.2026, 03:30 MESZ");
  });

  it("fall back in Berlin: the same wall time twice, told apart by the zone", () => {
    expect(
      formatTimestampIn(
        new Date("2026-10-25T00:30:00Z"),
        "de",
        "Europe/Berlin",
      ),
    ).toBe("25.10.2026, 02:30 MESZ");
    expect(
      formatTimestampIn(
        new Date("2026-10-25T01:30:00Z"),
        "de",
        "Europe/Berlin",
      ),
    ).toBe("25.10.2026, 02:30 MEZ");
  });

  it("US DST differs from the EU's: 8 March 2026 in New York", () => {
    expect(
      formatTimestampIn("2026-03-08T06:30:00Z", "en", "America/New_York"),
    ).toMatch(/^03\/08\/2026, 1:30\sAM\sEST$/);
    expect(
      formatTimestampIn("2026-03-08T07:30:00Z", "en", "America/New_York"),
    ).toMatch(/^03\/08\/2026, 3:30\sAM\sEDT$/);
  });

  it("returns unparseable input unchanged and survives an invalid zone", () => {
    expect(formatTimestampIn("not a date", "de", "Europe/Berlin")).toBe(
      "not a date",
    );
    expect(formatTimestampIn("2026-01-15T12:00:00Z", "de", "Bad/Zone")).toBe(
      "15.01.2026, 13:00 MEZ",
    );
  });
});

describe("updateOrgLanguagesSchema.timeZone", () => {
  it("accepts a known zone and refuses an unknown one", () => {
    expect(
      updateOrgLanguagesSchema.safeParse({ timeZone: "Europe/Vienna" }).success,
    ).toBe(true);
    expect(
      updateOrgLanguagesSchema.safeParse({ timeZone: "Europe/Atlantis" })
        .success,
    ).toBe(false);
  });
});

describe("calendarDayIn", () => {
  it("returns the day of a timestamp in the zone, across the date line", () => {
    const late = new Date("2026-03-31T23:30:00Z");
    expect(calendarDayIn(late, "Europe/Berlin")).toBe("2026-04-01");
    expect(calendarDayIn(late, "America/New_York")).toBe("2026-03-31");
    expect(calendarDayIn(late, "UTC")).toBe("2026-03-31");
  });

  it("reads an invalid zone as the default", () => {
    const late = new Date("2026-03-31T23:30:00Z");
    expect(calendarDayIn(late, "Europe/Atlantis")).toBe(
      calendarDayIn(late, DEFAULT_TIME_ZONE),
    );
  });
});
