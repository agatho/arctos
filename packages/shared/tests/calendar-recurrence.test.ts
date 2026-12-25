// [OP-504] Occurrences of a recurring compliance calendar event are computed
// from the anchor day, clamped per month — not from the (possibly already
// clamped) first date.

import { describe, it, expect } from "vitest";
import {
  calendarAnchorDay,
  calendarOccurrenceAt,
  firstTemplateDueDate,
  type CalendarRecurrence,
} from "../src";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function series(
  first: string,
  recurrence: CalendarRecurrence,
  anchorDay: number | null,
  count: number,
): string[] {
  return Array.from({ length: count }, (_, n) =>
    calendarOccurrenceAt(d(first), recurrence, anchorDay, n)!
      .toISOString()
      .slice(0, 10),
  );
}

describe("calendarOccurrenceAt — monthly on the 31st", () => {
  it("clamps each month on its own and returns to the 31st (non-leap year)", () => {
    expect(series("2026-01-31", "monthly", 31, 8)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
      "2026-06-30",
      "2026-07-31",
      "2026-08-31",
    ]);
  });

  it("takes 29 February in a leap year, 28 in the next", () => {
    const s = series("2027-12-31", "monthly", 31, 15);
    expect(s[2]).toBe("2028-02-29");
    expect(s[3]).toBe("2028-03-31");
    expect(s[14]).toBe("2029-02-28");
  });

  it("does not drift after a first date clamped to February", () => {
    // A "31st" series whose first date is 28 Feb: the old model
    // (start_at + n months) put every later occurrence on the 28th.
    expect(series("2026-02-28", "monthly", 31, 4)).toEqual([
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
    ]);
  });

  it("without an anchor day it keeps the first date's day", () => {
    expect(series("2026-02-28", "monthly", null, 3)).toEqual([
      "2026-02-28",
      "2026-03-28",
      "2026-04-28",
    ]);
  });
});

describe("calendarOccurrenceAt — quarterly, semi-annual, annual", () => {
  it("quarterly from 30 June with anchor 31 lands on 31 December", () => {
    expect(series("2026-06-30", "quarterly", 31, 5)).toEqual([
      "2026-06-30",
      "2026-09-30",
      "2026-12-31",
      "2027-03-31",
      "2027-06-30",
    ]);
  });

  it("quarterly from a 31st keeps the 31st where the month has one", () => {
    expect(series("2026-03-31", "quarterly", 31, 4)).toEqual([
      "2026-03-31",
      "2026-06-30",
      "2026-09-30",
      "2026-12-31",
    ]);
  });

  it("semi-annually from 31 August: February clamps, August is back on the 31st", () => {
    expect(series("2026-08-31", "semiannually", 31, 5)).toEqual([
      "2026-08-31",
      "2027-02-28",
      "2027-08-31",
      "2028-02-29",
      "2028-08-31",
    ]);
  });

  it("annually on 29 February: 28 February in common years, 29 in leap years", () => {
    expect(series("2028-02-29", "annually", 29, 5)).toEqual([
      "2028-02-29",
      "2029-02-28",
      "2030-02-28",
      "2031-02-28",
      "2032-02-29",
    ]);
  });

  it("annually from a 28 February first date with anchor 29 returns to the 29th", () => {
    expect(series("2027-02-28", "annually", 29, 2)).toEqual([
      "2027-02-28",
      "2028-02-29",
    ]);
  });
});

describe("calendarOccurrenceAt — other cadences and time of day", () => {
  it("weekly adds seven days and ignores the anchor day", () => {
    expect(series("2026-01-29", "weekly", 31, 3)).toEqual([
      "2026-01-29",
      "2026-02-05",
      "2026-02-12",
    ]);
  });

  it("a one-off event has only occurrence 0", () => {
    expect(calendarOccurrenceAt(d("2026-05-31"), "none", 31, 0)).toEqual(
      d("2026-05-31"),
    );
    expect(calendarOccurrenceAt(d("2026-05-31"), "none", 31, 1)).toBeNull();
  });

  it("keeps the first date's UTC time of day", () => {
    const at = calendarOccurrenceAt(
      new Date("2026-01-31T09:30:00.000Z"),
      "monthly",
      31,
      1,
    );
    expect(at!.toISOString()).toBe("2026-02-28T09:30:00.000Z");
  });

  it("occurrence 0 is the first date even with an inconsistent anchor", () => {
    expect(calendarOccurrenceAt(d("2026-07-10"), "monthly", 31, 0)).toEqual(
      d("2026-07-10"),
    );
  });
});

describe("calendarAnchorDay", () => {
  it("keeps the intended day when the first date is that day clamped", () => {
    expect(calendarAnchorDay(d("2026-06-30"), 31)).toBe(31);
    expect(calendarAnchorDay(d("2026-02-28"), 31)).toBe(31);
    expect(calendarAnchorDay(d("2026-02-28"), 29)).toBe(29);
    expect(calendarAnchorDay(d("2026-03-31"), 31)).toBe(31);
  });

  it("falls back to the first date's day when it is not the intended day", () => {
    // a first due date overridden by the user
    expect(calendarAnchorDay(d("2026-07-10"), 31)).toBe(10);
    expect(calendarAnchorDay(d("2026-06-29"), 31)).toBe(29);
    expect(calendarAnchorDay(d("2026-06-15"), null)).toBe(15);
    expect(calendarAnchorDay(d("2026-06-15"), 0)).toBe(15);
  });

  it("a template's first due date plus its anchor gives the intended series", () => {
    // NIS2 quarterly reporting template: 31 March, every third month,
    // applied in mid-May → first due 30 June, then 30 Sep, 31 Dec.
    const meta = {
      recurrence: "quarterly" as const,
      default_month: 3,
      default_day: 31,
    };
    const first = firstTemplateDueDate(meta, "2026-05-15");
    expect(first).toBe("2026-06-30");
    const anchor = calendarAnchorDay(d(first), meta.default_day);
    expect(series(first, "quarterly", anchor, 3)).toEqual([
      "2026-06-30",
      "2026-09-30",
      "2026-12-31",
    ]);
  });

  it("semi-annual template first due date", () => {
    expect(
      firstTemplateDueDate(
        { recurrence: "semiannually", default_month: 3, default_day: 31 },
        "2026-04-01",
      ),
    ).toBe("2026-09-30");
  });
});
