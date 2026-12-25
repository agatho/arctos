// @vitest-environment jsdom
// [OP-501] "Aus Vorlage erstellen" in the compliance calendar, rendered with
// the German messages: the template dialog (localized texts, cadence,
// frameworks, module state, applied dates, first date, owner, the request it
// sends) and the occurrence dialog ("Als erledigt markieren" → next date).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import type { AggregatedCalendarEvent, CalendarTemplate } from "@grc/shared";

import { CalendarTemplateDialog } from "@/components/calendar/template-dialog";
import {
  CalendarOccurrenceDialog,
  calendarEventTitle,
} from "@/components/calendar/occurrence-dialog";

const DE = JSON.parse(
  readFileSync(
    path.join(__dirname, "../../../messages/de/common.json"),
    "utf8",
  ),
) as Record<string, unknown>;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function respond(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function renderDe(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NextIntlClientProvider locale="de" messages={DE} timeZone="Europe/Berlin">
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const NIS2: CalendarTemplate = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "NIS2_REPORT_Q",
  name: "NIS2 reporting deadline (quarterly)",
  nameDe: "NIS2-Meldefrist (vierteljährlich)",
  description: "Quarterly check of the reporting obligations.",
  descriptionDe: "Vierteljährliche Prüfung der Meldepflichten.",
  eventType: "deadline",
  recurrence: "quarterly",
  defaultMonth: 3,
  defaultDay: 31,
  durationDays: 1,
  responsibleRole: "risk_manager",
  frameworkRefs: ["NIS2 Art. 23(4)"],
  moduleScope: "isms",
  moduleEnabled: true,
  nextDueDate: "2026-12-31",
  appliedStartDates: ["2026-03-31"],
};

const CSRD: CalendarTemplate = {
  ...NIS2,
  id: "22222222-2222-4222-8222-222222222222",
  code: "CSRD_DATA_COLLECTION",
  name: "CSRD data collection",
  nameDe: "CSRD-Datenerhebung",
  description: null,
  descriptionDe: null,
  eventType: "deadline",
  recurrence: "annually",
  defaultMonth: 10,
  defaultDay: 1,
  durationDays: 120,
  frameworkRefs: ["ESRS"],
  moduleScope: "esg",
  moduleEnabled: false,
  appliedStartDates: [],
};

const USERS = [
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "Rita Risiko",
    email: "rita@example.test",
  },
];

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/v1/calendar/templates/apply")) {
      return respond(
        {
          data: {
            created: [{ templateId: NIS2.id, code: NIS2.code, eventId: "e-1" }],
            skipped: [],
          },
        },
        201,
      );
    }
    if (url.startsWith("/api/v1/calendar/templates")) {
      return respond({ data: [NIS2, CSRD] });
    }
    if (url.startsWith("/api/v1/users")) {
      return respond({ data: USERS, pagination: { totalPages: 1 } });
    }
    throw new Error(`unexpected fetch ${url} ${init?.method ?? "GET"}`);
  });
});

afterEach(cleanup);

describe("CalendarTemplateDialog (DE)", () => {
  it("lists the templates in German with cadence, frameworks and state", async () => {
    renderDe(<CalendarTemplateDialog open onOpenChange={() => {}} />);

    expect(
      await screen.findByText("NIS2-Meldefrist (vierteljährlich)"),
    ).toBeTruthy();
    const nis2 = screen.getByTestId("calendar-template-NIS2_REPORT_Q");
    expect(
      within(nis2).getByText("Vierteljährliche Prüfung der Meldepflichten."),
    ).toBeTruthy();
    expect(within(nis2).getByText("Vierteljährlich")).toBeTruthy();
    expect(within(nis2).getByText("Frist")).toBeTruthy();
    expect(within(nis2).getByText("1 Tag")).toBeTruthy();
    expect(within(nis2).getByText("NIS2 Art. 23(4)")).toBeTruthy();
    expect(
      within(nis2).getByText("Empfohlene Rolle: Risikomanager"),
    ).toBeTruthy();
    expect(
      within(nis2).getByText("Bereits im Kalender ab 31.03.2026"),
    ).toBeTruthy();

    const csrd = screen.getByTestId("calendar-template-CSRD_DATA_COLLECTION");
    expect(
      within(csrd).getByText("Modul ESG ist nicht aktiviert"),
    ).toBeTruthy();
    expect(within(csrd).getByText("120 Tage")).toBeTruthy();
    expect(
      (within(csrd).getByRole("checkbox") as HTMLInputElement).disabled,
    ).toBe(true);
  });

  it("sends the selection with start date, first date, owner and language", async () => {
    const onApplied = vi.fn();
    renderDe(
      <CalendarTemplateDialog
        open
        onOpenChange={() => {}}
        onApplied={onApplied}
      />,
    );

    const submit = await screen.findByRole("button", {
      name: "0 Vorlagen übernehmen",
    });
    expect((submit as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Frühester erster Termin"), {
      target: { value: "2026-04-01" },
    });
    await screen.findByRole("option", {
      name: "Rita Risiko (rita@example.test)",
    });
    fireEvent.change(screen.getByLabelText("Verantwortlich"), {
      target: { value: USERS[0]!.id },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "NIS2-Meldefrist (vierteljährlich)",
      }),
    );

    // The first date follows the template's cadence from the start date.
    const first = screen.getByLabelText("Erster Termin") as HTMLInputElement;
    expect(first.value).toBe("2026-06-30");

    fireEvent.click(
      screen.getByRole("button", { name: "1 Vorlage übernehmen" }),
    );

    expect(
      await screen.findByText("1 Termin erstellt, keiner übersprungen."),
    ).toBeTruthy();
    const call = fetchMock.mock.calls.find(([u]) =>
      String(u).startsWith("/api/v1/calendar/templates/apply"),
    )!;
    expect(call[1].method).toBe("POST");
    expect(JSON.parse(call[1].body)).toEqual({
      startDate: "2026-04-01",
      ownerId: USERS[0]!.id,
      language: "de",
      items: [{ templateId: NIS2.id }],
    });
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
  });
});

const OCCURRENCE: AggregatedCalendarEvent = {
  id: "44444444-4444-4444-8444-444444444444:1",
  module: "isms",
  title: "NIS2 reporting deadline (quarterly)",
  startAt: "2026-06-30 00:00:00+00",
  endAt: "2026-06-30 00:00:00+00",
  day: "2026-06-30",
  allDay: true,
  eventType: "deadline",
  responsibleId: null,
  entityType: "calendar_event",
  entityId: "44444444-4444-4444-8444-444444444444",
  isOverdue: true,
  color: "#3B82F6",
  occurrenceIndex: 1,
  recurrence: "quarterly",
  isAllDay: true,
  isCompleted: false,
  template: { code: NIS2.code, name: NIS2.name, nameDe: NIS2.nameDe },
};

describe("CalendarOccurrenceDialog (DE)", () => {
  it("shows the template in German and names the next date after completing", async () => {
    fetchMock.mockImplementation(async () =>
      respond(
        {
          data: {
            completion: { occurrenceIndex: 1 },
            next: { occurrenceIndex: 2, occurrenceAt: "2026-09-30T00:00:00Z" },
          },
        },
        201,
      ),
    );
    const onChanged = vi.fn();
    renderDe(
      <CalendarOccurrenceDialog
        event={OCCURRENCE}
        onClose={() => {}}
        onChanged={onChanged}
      />,
    );

    // English stored title, German viewer: the template's German name.
    expect(
      screen.getByRole("heading", {
        name: "NIS2-Meldefrist (vierteljährlich)",
      }),
    ).toBeTruthy();
    expect(screen.getByText("30.06.2026")).toBeTruthy();
    expect(
      screen.getByText("Aus Vorlage „NIS2-Meldefrist (vierteljährlich)“"),
    ).toBeTruthy();
    expect(screen.getByText("Offen")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Als erledigt markieren" }),
    );

    expect(await screen.findByText("Nächster Termin: 30.09.2026")).toBeTruthy();
    expect(screen.getByText("Erledigt")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Wieder öffnen" })).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "/api/v1/calendar/events/44444444-4444-4444-8444-444444444444/completions",
    );
    expect(JSON.parse(init.body)).toEqual({ occurrenceIndex: 1 });
    expect(onChanged).toHaveBeenCalled();
  });

  it("keeps an edited title and falls back to the stored one without a template", () => {
    expect(
      calendarEventTitle(
        { ...OCCURRENCE, title: "NIS2 Meldung an das BSI" },
        "de",
      ),
    ).toBe("NIS2 Meldung an das BSI");
    expect(calendarEventTitle({ ...OCCURRENCE, template: null }, "de")).toBe(
      "NIS2 reporting deadline (quarterly)",
    );
    expect(calendarEventTitle(OCCURRENCE, "en")).toBe(
      "NIS2 reporting deadline (quarterly)",
    );
  });
});
