// [OP-508] Calendar titles in the reader's language, the iCal entry of an
// all-day event, and the local day keys of the month grid.
import { describe, expect, it } from "vitest";
import type { AggregatedCalendarEvent } from "@grc/shared";

import { calendarEventTitle } from "@/lib/calendar-event-title";
import { formatDateKey, getMonthDays } from "@/lib/calendar-grid";
import { outputTranslator } from "@/lib/output-i18n";
import { buildVEvent, foldLine } from "@/lib/services/ical-generator";

function event(
  over: Partial<AggregatedCalendarEvent>,
): AggregatedCalendarEvent {
  return {
    id: "e-1",
    module: "ics",
    title: "Key management",
    startAt: "2026-10-06 00:00:00+00",
    endAt: "2026-10-06 00:00:00+00",
    day: "2026-10-06",
    allDay: true,
    detail: null,
    eventType: "control_test",
    responsibleId: null,
    entityType: "control_test",
    entityId: "e-1",
    isOverdue: false,
    color: "#000000",
    ...over,
  };
}

const titleIn = (e: AggregatedCalendarEvent, locale: "de" | "en") =>
  calendarEventTitle(
    e,
    locale,
    outputTranslator(locale, "calendar"),
    outputTranslator(locale, "enums"),
  );

describe("calendarEventTitle", () => {
  it("prefixes a source event in the reader's language", () => {
    expect(titleIn(event({}), "de")).toBe("Kontrolltest: Key management");
    expect(titleIn(event({}), "en")).toBe("Control test: Key management");
  });

  it("names the control test type when the source gives it", () => {
    const e = event({ detail: "operating_effectiveness" });
    expect(titleIn(e, "de")).toBe("Wirksamkeitstest: Key management");
    expect(titleIn(e, "en")).toBe("Effectiveness test: Key management");
  });

  it("labels the request type of a data subject request", () => {
    const e = event({
      eventType: "dsr_deadline",
      entityType: "dsr",
      title: "access",
    });
    expect(titleIn(e, "de")).toBe(
      "Frist Betroffenenanfrage: Auskunft (Art. 15 DSGVO)",
    );
    expect(titleIn(e, "en")).toBe(
      "Data subject request due: Access (Art. 15 GDPR)",
    );
  });

  it("leaves an unknown source type and a manual event as they are", () => {
    expect(titleIn(event({ eventType: "something_new" }), "de")).toBe(
      "Key management",
    );
    expect(
      titleIn(
        event({
          entityType: "calendar_event",
          eventType: "meeting",
          title: "Board meeting",
          template: null,
        }),
        "de",
      ),
    ).toBe("Board meeting");
  });
});

describe("iCal entry", () => {
  it("writes an all-day event as a DATE with an exclusive end", () => {
    const vevent = buildVEvent(
      event({ isOverdue: true }),
      "de",
      new Date("2026-10-30T12:00:00Z"),
    );
    expect(vevent).toContain("DTSTART;VALUE=DATE:20261006");
    expect(vevent).toContain("DTEND;VALUE=DATE:20261007");
    expect(vevent).toContain("SUMMARY:Kontrolltest: Key management");
    // Overdue is not cancelled.
    expect(vevent).toContain("STATUS:CONFIRMED");
    expect(vevent).not.toContain("CANCELLED");
  });

  it("gives each occurrence of a series its own UID", () => {
    const first = buildVEvent(
      event({ id: "s-1", entityType: "calendar_event", entityId: "s-1" }),
      "en",
    );
    const second = buildVEvent(
      event({ id: "s-1:1", entityType: "calendar_event", entityId: "s-1" }),
      "en",
    );
    const uid = (v: string) => v.split("\r\n").find((l) => l.startsWith("UID"));
    expect(uid(first)).not.toBe(uid(second));
  });

  it("writes a timed event in UTC", () => {
    const vevent = buildVEvent(
      event({
        eventType: "dsr_deadline",
        entityType: "dsr",
        title: "erasure",
        allDay: false,
        startAt: "2026-10-22T02:30:00.000Z",
        endAt: null,
      }),
      "en",
    );
    expect(vevent).toContain("DTSTART:20261022T023000Z");
  });

  it("folds lines longer than 75 octets without splitting a character", () => {
    const line = `SUMMARY:${"Überprüfung ".repeat(12)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) {
      expect(Buffer.byteLength(part, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("month grid", () => {
  it("keys every cell by its local day", () => {
    const days = getMonthDays(2026, 9); // October 2026, starts on a Thursday
    expect(formatDateKey(days[3]!)).toBe("2026-10-01");
    expect(days.map(formatDateKey)).toContain("2026-10-25"); // DST change
    expect(formatDateKey(new Date(2026, 9, 7))).toBe("2026-10-07");
  });
});
