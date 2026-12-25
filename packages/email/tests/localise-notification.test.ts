// [OP-444] localiseNotification lives in the catalogue module and is shared
// by the in-app list (apps/web) and the digest mail (apps/worker).
import { describe, expect, it } from "vitest";
import { localiseNotification } from "../src/messages";

const row = (templateData: unknown) => ({
  id: "n1",
  title: "Stored title",
  message: "Stored message",
  templateData,
});

describe("localiseNotification", () => {
  it("renders a catalogue body in the reader's language", () => {
    const data = { bodyKey: "breach_72h_warning", bodyParams: { hours: 12 } };
    const de = localiseNotification(row(data), "de");
    const en = localiseNotification(row(data), "en");
    expect(de.title).toBe("Meldefrist nach Art. 33 DSGVO läuft");
    expect(en.title).toBe("GDPR Art. 33 notification deadline approaching");
    expect(en.message).toContain("12 hours");
    expect(en.id).toBe("n1");
  });

  it("renders a cron reminder that was stored in English", () => {
    const data = { bodyKey: "isms_management_review_none", bodyParams: {} };
    expect(localiseNotification(row(data), "de").title).toBe(
      "ISMS-Managementbewertung fällig",
    );
  });

  it("keeps the stored strings without a known body key", () => {
    expect(localiseNotification(row({}), "de").title).toBe("Stored title");
    expect(localiseNotification(row(null), "de").title).toBe("Stored title");
    expect(
      localiseNotification(row({ bodyKey: "no_such_key" }), "de").title,
    ).toBe("Stored title");
  });

  // [OP-533] A programme step name travels in both languages.
  it("gives a German reader the German variant of a bilingual param", () => {
    const data = {
      bodyKey: "programme_deadline_step_overdue",
      bodyParams: {
        stepName: "Risk treatment plan",
        stepNameDe: "Risikobehandlungsplan",
        days: 3,
        dueDate: "2026-10-01",
      },
    };
    expect(localiseNotification(row(data), "de").title).toContain(
      "Risikobehandlungsplan",
    );
    const en = localiseNotification(row(data), "en");
    expect(en.title).toContain("Risk treatment plan");
    expect(en.title).not.toContain("Risikobehandlungsplan");
  });

  it("falls back to the base param when the German variant is empty", () => {
    const data = {
      bodyKey: "programme_deadline_step_overdue",
      bodyParams: { stepName: "Own step", stepNameDe: " ", days: 1 },
    };
    expect(localiseNotification(row(data), "de").title).toContain("Own step");
  });

  it("ignores parameters that are not strings or numbers", () => {
    const out = localiseNotification(
      row({ bodyKey: "breach_72h_warning", bodyParams: { hours: { x: 1 } } }),
      "en",
    );
    expect(out.message).toContain("{hours}");
  });
});
