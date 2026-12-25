// [OP-501] Compliance calendar templates: schedule metadata, the body of
// "create from template", and the first due date of a template.

import { describe, it, expect } from "vitest";
import {
  applyCalendarTemplatesSchema,
  calendarOccurrenceSchema,
  calendarTemplateMetadataSchema,
  firstTemplateDueDate,
  isCalendarDay,
  templateEventLastDay,
} from "../src/calendar-template";

const TPL = "11111111-1111-4111-8111-111111111111";
const TPL2 = "22222222-2222-4222-8222-222222222222";

describe("calendarTemplateMetadataSchema", () => {
  it("accepts the metadata shape migration 0519 writes", () => {
    const meta = calendarTemplateMetadataSchema.parse({
      event_type: "deadline",
      recurrence: "quarterly",
      default_month: 3,
      default_day: 31,
      duration_days: 1,
      responsible_role: "admin",
      framework_refs: ["NIS2 Art. 23(4)"],
      module_scope: "isms",
    });
    expect(meta.recurrence).toBe("quarterly");
    expect(meta.framework_refs).toEqual(["NIS2 Art. 23(4)"]);
  });

  it("rejects an unknown cadence and an impossible month", () => {
    const base = {
      event_type: "review",
      default_day: 1,
      duration_days: 1,
    };
    expect(
      calendarTemplateMetadataSchema.safeParse({
        ...base,
        recurrence: "biennially",
        default_month: 1,
      }).success,
    ).toBe(false);
    expect(
      calendarTemplateMetadataSchema.safeParse({
        ...base,
        recurrence: "annually",
        default_month: 13,
      }).success,
    ).toBe(false);
  });
});

describe("firstTemplateDueDate", () => {
  const annual = {
    recurrence: "annually",
    default_month: 3,
    default_day: 15,
  } as const;

  it("takes this year's date when it is still ahead, otherwise next year's", () => {
    expect(firstTemplateDueDate(annual, "2026-01-10")).toBe("2026-03-15");
    expect(firstTemplateDueDate(annual, "2026-03-15")).toBe("2026-03-15");
    expect(firstTemplateDueDate(annual, "2026-10-30")).toBe("2027-03-15");
  });

  it("steps quarterly from the template's month", () => {
    const q = {
      recurrence: "quarterly",
      default_month: 5,
      default_day: 15,
    } as const;
    // May → Feb, May, Aug, Nov
    expect(firstTemplateDueDate(q, "2026-01-01")).toBe("2026-02-15");
    expect(firstTemplateDueDate(q, "2026-08-16")).toBe("2026-11-15");
    expect(firstTemplateDueDate(q, "2026-11-16")).toBe("2027-02-15");
  });

  it("clamps a day beyond the month's length", () => {
    const q = {
      recurrence: "quarterly",
      default_month: 3,
      default_day: 31,
    } as const;
    expect(firstTemplateDueDate(q, "2026-04-01")).toBe("2026-06-30");
    const m = {
      recurrence: "monthly",
      default_month: 1,
      default_day: 31,
    } as const;
    expect(firstTemplateDueDate(m, "2026-02-01")).toBe("2026-02-28");
    expect(firstTemplateDueDate(m, "2028-02-01")).toBe("2028-02-29");
  });

  it("takes this month's or next month's day for a monthly template", () => {
    const m = {
      recurrence: "monthly",
      default_month: 1,
      default_day: 1,
    } as const;
    expect(firstTemplateDueDate(m, "2026-10-01")).toBe("2026-10-01");
    expect(firstTemplateDueDate(m, "2026-10-30")).toBe("2026-11-01");
    expect(firstTemplateDueDate(m, "2026-12-02")).toBe("2027-01-01");
  });

  it("starts a weekly template on the start date itself", () => {
    expect(
      firstTemplateDueDate(
        { recurrence: "weekly", default_month: 1, default_day: 1 },
        "2026-10-30",
      ),
    ).toBe("2026-10-30");
  });
});

describe("templateEventLastDay", () => {
  it("spans the template's duration, the first day included", () => {
    expect(templateEventLastDay("2026-03-15", 1)).toBe("2026-03-15");
    expect(templateEventLastDay("2026-06-15", 14)).toBe("2026-06-28");
    expect(templateEventLastDay("2026-12-30", 5)).toBe("2027-01-03");
  });
});

describe("isCalendarDay", () => {
  it("rejects days that do not exist", () => {
    expect(isCalendarDay("2026-02-28")).toBe(true);
    expect(isCalendarDay("2026-02-29")).toBe(false);
    expect(isCalendarDay("2026-13-01")).toBe(false);
    expect(isCalendarDay("26-1-1")).toBe(false);
  });
});

describe("applyCalendarTemplatesSchema", () => {
  it("accepts a selection and defaults the language to German", () => {
    const r = applyCalendarTemplatesSchema.parse({
      startDate: "2026-11-01",
      items: [
        { templateId: TPL },
        { templateId: TPL2, firstDueDate: "2027-01-31" },
      ],
    });
    expect(r.language).toBe("de");
    expect(r.items).toHaveLength(2);
  });

  it("rejects an empty selection, a template twice and an impossible date", () => {
    expect(
      applyCalendarTemplatesSchema.safeParse({
        startDate: "2026-11-01",
        items: [],
      }).success,
    ).toBe(false);
    expect(
      applyCalendarTemplatesSchema.safeParse({
        startDate: "2026-11-01",
        items: [{ templateId: TPL }, { templateId: TPL }],
      }).success,
    ).toBe(false);
    expect(
      applyCalendarTemplatesSchema.safeParse({
        startDate: "2026-02-30",
        items: [{ templateId: TPL }],
      }).success,
    ).toBe(false);
  });

  it("caps the selection at 100 templates", () => {
    const items = Array.from({ length: 101 }, (_, i) => ({
      templateId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    }));
    expect(
      applyCalendarTemplatesSchema.safeParse({ startDate: "2026-11-01", items })
        .success,
    ).toBe(false);
  });
});

describe("calendarOccurrenceSchema", () => {
  it("accepts an occurrence index within the expanded series", () => {
    expect(
      calendarOccurrenceSchema.safeParse({ occurrenceIndex: 0 }).success,
    ).toBe(true);
    expect(
      calendarOccurrenceSchema.safeParse({ occurrenceIndex: -1 }).success,
    ).toBe(false);
    expect(
      calendarOccurrenceSchema.safeParse({ occurrenceIndex: 521 }).success,
    ).toBe(false);
    expect(
      calendarOccurrenceSchema.safeParse({ occurrenceIndex: 1.5 }).success,
    ).toBe(false);
  });
});
