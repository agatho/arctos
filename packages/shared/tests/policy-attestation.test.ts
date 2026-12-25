// [OP-487] Attestation campaigns without policies, and the reminder rule.

import { describe, it, expect } from "vitest";
import {
  ATTESTATION_CAMPAIGN_TYPES,
  attestationReminderDue,
  createAttestationCampaignSchema,
} from "../src/schemas/policy-attestation";

const base = {
  name: "Access review Q4",
  description: "I reviewed the access rights of my team.",
  campaignType: "access_review",
  targetRole: "risk_manager",
  dueDate: "2026-11-15",
};

describe("createAttestationCampaignSchema", () => {
  it("accepts a campaign naming controls", () => {
    const r = createAttestationCampaignSchema.safeParse({
      ...base,
      controlIds: ["22222222-2222-4222-8222-222222222222"],
    });
    expect(r.success).toBe(true);
    expect(r.data?.reminderDays).toEqual([7, 3, 1]);
  });

  it("has no policy type and refuses policy ids", () => {
    expect(ATTESTATION_CAMPAIGN_TYPES).not.toContain("policy");
    expect(
      createAttestationCampaignSchema.safeParse({
        ...base,
        campaignType: "policy",
      }).success,
    ).toBe(false);
    expect(
      createAttestationCampaignSchema.safeParse({
        ...base,
        policyIds: ["22222222-2222-4222-8222-222222222222"],
      }).success,
    ).toBe(false);
  });

  it("requires the statement to confirm", () => {
    const { description: _drop, ...noStatement } = base;
    expect(createAttestationCampaignSchema.safeParse(noStatement).success).toBe(
      false,
    );
  });
});

describe("attestationReminderDue", () => {
  const due = (today: string, lastSentOn: string | null = null) =>
    attestationReminderDue({
      dueDate: "2026-11-15",
      today,
      reminderDays: [7, 3, 1],
      lastSentOn,
    });

  it("reminds on the reminder days only", () => {
    expect(due("2026-11-08")).toBe("reminder");
    expect(due("2026-11-12")).toBe("reminder");
    expect(due("2026-11-14")).toBe("reminder");
    expect(due("2026-11-10")).toBeNull();
    expect(due("2026-11-15")).toBeNull();
  });

  it("does not repeat on the same day", () => {
    expect(due("2026-11-08", "2026-11-08")).toBeNull();
  });

  it("sends one overdue notice after the due date", () => {
    expect(due("2026-11-16")).toBe("overdue");
    expect(due("2026-11-16", "2026-11-14")).toBe("overdue");
    expect(due("2026-11-18", "2026-11-16")).toBeNull();
  });
});
