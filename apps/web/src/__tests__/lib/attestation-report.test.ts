// [OP-487] Export of an attestation campaign as CSV and PDF report.

import { describe, it, expect } from "vitest";
import {
  attestationReportFileStem,
  buildAttestationCsv,
  buildAttestationPdfReport,
  type AttestationReportData,
} from "@/lib/attestation-report";

const DATA: AttestationReportData = {
  orgName: "Example Org",
  campaign: {
    name: "Privileged access recertification Q4",
    description: "I reviewed the privileged accounts.",
    campaignType: "access_review",
    status: "active",
    dueDate: "2026-12-15",
    startedAt: "2026-10-29T08:00:00.000Z",
    completedAt: null,
  },
  controls: [{ title: "Privileged access" }],
  responses: [
    {
      userName: "Lena",
      userEmail: "lena@example.test",
      response: "acknowledged",
      comment: null,
      attestedAt: "2026-10-30T09:00:00.000Z",
    },
    {
      userName: "Jonas",
      userEmail: "jonas@example.test",
      response: "declined",
      comment: '=HYPERLINK("x"); two accounts unclear',
      attestedAt: "2026-10-30T10:00:00.000Z",
    },
    {
      userName: "Petra",
      userEmail: "petra@example.test",
      response: "pending",
      comment: null,
      attestedAt: null,
    },
  ],
};

describe("buildAttestationCsv", () => {
  it("writes one line per answer with localized labels and a BOM", () => {
    const csv = buildAttestationCsv(DATA, "en");
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("User;E-mail;Answer;Reason;Answered on");
    expect(lines[1]).toContain("Lena;lena@example.test;Attested;");
    expect(lines[3]).toBe("Petra;petra@example.test;Pending;;");
  });

  it("neutralises formula injection in free text", () => {
    const csv = buildAttestationCsv(DATA, "de");
    expect(csv).not.toContain(";=HYPERLINK");
    expect(csv).toContain("Abgelehnt");
  });
});

describe("buildAttestationPdfReport", () => {
  it("summarises, lists the declines with reasons and every answer", () => {
    const report = buildAttestationPdfReport(DATA, "en");
    expect(report.title).toBe(DATA.campaign.name);
    expect(report.sections.map((s) => s.heading)).toEqual([
      "Summary",
      "Controls concerned",
      "Declines",
      "All answers",
    ]);
    expect(report.sections[0]!.kpis!.map((k) => k.value)).toEqual([3, 1, 1, 1]);
    expect(report.sections[2]!.table!.rows[0]![1]).toContain(
      "two accounts unclear",
    );
  });
});

describe("attestationReportFileStem", () => {
  it("keeps the name readable and file-system safe", () => {
    expect(attestationReportFileStem("Q4 review / privileged")).toBe(
      "attestation-Q4-review-privileged",
    );
    expect(attestationReportFileStem("///")).toBe("attestation-campaign");
  });
});
