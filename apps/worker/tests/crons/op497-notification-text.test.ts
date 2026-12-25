// [OP-497] Cron notifications carry a catalogue key and raw params; their
// stored fallback text comes from the same catalogue entry, with dates and
// amounts formatted, instead of an English sentence with a German date.
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

const insertNotificationMock = vi.fn();
vi.mock("../../src/lib/notify", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/notify")>();
  return {
    ...actual,
    insertNotification: (...args: unknown[]) => insertNotificationMock(...args),
  };
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";
import { catalogueNotification } from "../../src/lib/notify";

describe("catalogueNotification", () => {
  it("keeps the ISO date in the params and formats it in the stored text", () => {
    const n = catalogueNotification("policy_overdue_acknowledgement", {
      policyTitle: "Acceptable use",
      deadline: "2026-11-30",
    });
    expect(n.bodyKey).toBe("policy_overdue_acknowledgement");
    expect(n.bodyParams.deadline).toBe("2026-11-30");
    expect(n.message).toContain("30.11.2026");
    expect(n.message).not.toContain("2026-11-30");
  });
});

describe("processFairAppetiteCheck notification", () => {
  beforeEach(() => {
    insertNotificationMock.mockReset().mockResolvedValue(true);
    const m = resetMockDb();
    m.select
      .mockReturnValueOnce(
        chainable([{ id: "org-1", settings: { riskMethodology: "fair" } }]),
      )
      .mockReturnValueOnce(
        chainable([{ riskCategory: "cyber", maxResidualAle: "500000" }]),
      )
      .mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([
      {
        risk_id: "risk-1",
        ale_p50: "1250000",
        risk_category: "cyber",
        risk_title: "Ransomware",
        owner_id: "user-1",
      },
    ]);
  });

  it("stores the catalogue key with numeric amounts", async () => {
    const { processFairAppetiteCheck } =
      await import("../../src/crons/fair-appetite-check");
    await processFairAppetiteCheck();
    expect(insertNotificationMock).toHaveBeenCalledTimes(1);
    const [values] = insertNotificationMock.mock.calls[0] as [
      {
        title: string;
        message: string;
        templateData: {
          bodyKey: string;
          bodyParams: Record<string, unknown>;
        };
      },
    ];
    expect(values.templateData.bodyKey).toBe("fair_ale_breach");
    expect(values.templateData.bodyParams).toEqual({
      riskTitle: "Ransomware",
      aleEur: 1250000,
      thresholdEur: 500000,
      riskCategory: "cyber",
    });
    expect(values.title).toBe("FAIR-ALE über dem Risikoappetit: Ransomware");
    expect(values.message).toMatch(/1\.250\.000\s€/);
  });
});
