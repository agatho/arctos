// [OP-450] Coded values in body params are shown as labels in the reader's
// language.
import { describe, expect, it } from "vitest";
import { resolveBody } from "../src/messages";
import { de, en, LABELLED_PARAMS } from "../src/messages/value-labels";

describe("value labels", () => {
  it("has the same codes in German and English", () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });

  it("labels a status transition in the reader's language", () => {
    const params = {
      documentTitle: "Access policy",
      fromStatus: "draft",
      toStatus: "in_review",
    };
    expect(resolveBody("document_status_changed", params, "de").message).toBe(
      "Der Status wurde von „Entwurf“ auf „In Prüfung“ geändert.",
    );
    expect(resolveBody("document_status_changed", params, "en").message).toBe(
      "Status changed from 'Draft' to 'In review'.",
    );
  });

  it("matches upper-case codes", () => {
    const body = resolveBody(
      "kri_alert_red",
      { kriName: "Patch latency", previousStatus: "GREEN", value: "12" },
      "de",
    );
    expect(body.message).toContain("von Grün auf ROT");
  });

  it("keeps an unknown code and leaves other params alone", () => {
    const body = resolveBody(
      "document_status_changed",
      { documentTitle: "draft", fromStatus: "frozen", toStatus: "approved" },
      "en",
    );
    expect(body.title).toBe("Document status changed: draft");
    expect(body.message).toBe("Status changed from 'frozen' to 'Approved'.");
  });

  it("leaves numeric values alone and falls back for other locales", () => {
    const body = resolveBody(
      "document_status_changed",
      { documentTitle: "X", fromStatus: 3, toStatus: "closed" },
      "fr",
    );
    expect(body.message).toBe("Status changed from '3' to 'Closed'.");
  });

  it("formats calendar dates per locale and timestamps in the default zone", () => {
    const params = { taskTitle: "Backup test", days: 3 };
    expect(
      resolveBody(
        "control_test_due",
        { controlTitle: "Backup", testDate: "2026-11-30" },
        "de",
      ).message,
    ).toContain("30.11.2026");
    expect(
      resolveBody(
        "control_test_due",
        { controlTitle: "Backup", testDate: "2026-11-30" },
        "en",
      ).message,
    ).toContain("11/30/2026");
    const ts = resolveBody(
      "breach_reported_dpo",
      { breachTitle: "Lost laptop", deadline72h: "2026-11-30T08:00:00.000Z" },
      "de",
    );
    // [OP-506] A timestamp is no longer passed through raw: without an
    // organisation zone it is shown in the platform default (Berlin, CET).
    expect(ts.message).not.toContain("2026-11-30T08:00:00.000Z");
    expect(ts.message).toContain("30.11.2026, 09:00 MEZ");
    expect(resolveBody("task_overdue", params, "de").title).toBe(
      "Aufgabe überfällig: Backup test",
    );
  });

  it("labels only the documented params", () => {
    expect([...LABELLED_PARAMS].sort()).toEqual([
      "fromStatus",
      "previousStatus",
      "requestType",
      "riskCategory",
      "riskLevel",
      "stepType",
      "toStatus",
    ]);
  });
});
