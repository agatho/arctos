// [OP-497] Catalogue entries for notifications whose text depended on the
// writer: evidence requests without a due date and the FAIR appetite check.
import { describe, expect, it } from "vitest";
import { resolveBody } from "../src/messages";

describe("OP-497 notification bodies", () => {
  it("words an evidence request without a due date in the reader's language", () => {
    const params = { requestTitle: "Q3 access review" };
    const de = resolveBody("evidence_request_assigned_undated", params, "de");
    const en = resolveBody("evidence_request_assigned_undated", params, "en");
    expect(de.message).toBe(
      "Bitte stellen Sie einen Nachweis für „Q3 access review“ bereit.",
    );
    expect(en.message).toBe("Please provide evidence for 'Q3 access review'.");
    expect(
      resolveBody("evidence_request_reminder_undated", params, "en").title,
    ).toBe("Reminder: evidence requested — Q3 access review");
  });

  it("formats the due date of a dated request per reader", () => {
    const params = { requestTitle: "Export", dueDate: "2026-11-30" };
    expect(
      resolveBody("evidence_request_assigned", params, "de").message,
    ).toContain("30.11.2026");
    expect(
      resolveBody("evidence_request_assigned", params, "en").message,
    ).toContain("11/30/2026");
  });

  it("formats FAIR amounts and the risk category per reader", () => {
    const params = {
      riskTitle: "Ransomware",
      aleEur: 1250000,
      thresholdEur: 500000,
      riskCategory: "cyber",
    };
    const de = resolveBody("fair_ale_breach", params, "de");
    const en = resolveBody("fair_ale_breach", params, "en");
    expect(de.title).toBe("FAIR-ALE über dem Risikoappetit: Ransomware");
    expect(de.message).toMatch(/1\.250\.000\s€/);
    expect(de.message).toMatch(/500\.000\s€/);
    expect(en.message).toContain("€1,250,000");
    expect(en.message).toContain("€500,000");
    expect(
      resolveBody(
        "fair_ale_breach",
        { ...params, riskCategory: "financial" },
        "de",
      ).message,
    ).toContain("Kategorie Finanziell");
    expect(en.message).not.toMatch(/\{\w+\}/);
  });

  it("leaves an amount passed as text untouched", () => {
    const body = resolveBody(
      "fair_ale_breach",
      { riskTitle: "X", aleEur: "n/a", thresholdEur: 1, riskCategory: "esg" },
      "en",
    );
    expect(body.message).toContain("of n/a exceeds");
  });
});
