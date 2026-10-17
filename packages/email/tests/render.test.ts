import { describe, it, expect } from "vitest";
import { renderMessage, renderTemplate, sanitiseSubject } from "../src/render";
import type { EmailTemplateKey } from "../src/types";

describe("renderMessage", () => {
  it("produces a subject and HTML for a dedicated template", async () => {
    const out = await renderMessage(
      "task_assigned",
      {
        taskTitle: "Review the risk register",
        assigneeName: "A. Beispiel",
        dueDate: "2026-10-01",
        taskUrl: "https://arctos.example.com/tasks/1",
      },
      "de",
    );
    expect(out.subject).toBeTruthy();
    expect(out.html).toContain("Review the risk register");
    expect(out.text).toBeTruthy();
  });

  it("produces a subject and HTML for a generic template key", async () => {
    const out = await renderMessage(
      "isms_cap_overdue",
      { notificationTitle: "CAP overdue", notificationMessage: "Act now" },
      "en",
    );
    expect(out.subject).toBeTruthy();
    expect(out.html).toContain("CAP overdue");
  });

  // A subject is an SMTP header and therefore single-line. This guarantee was
  // already held by sanitiseSubject and must survive the move.
  it("keeps the subject single-line", () => {
    expect(sanitiseSubject("a\r\nb")).toBe("a b");
    expect(sanitiseSubject({ not: "a string" })).toBe("");
  });
});

// Moved here from the deleted EmailService.test.ts (OP-282) — these assert
// template rendering, not delivery, so they survive EmailService's removal
// unchanged apart from calling the standalone `renderTemplate` instead of
// `service.renderTemplate`.
describe("renderTemplate", () => {
  const templateTestCases: Array<{
    key: EmailTemplateKey;
    data: Record<string, unknown>;
    lang: "de" | "en";
    expectedSubjectContains: string;
  }> = [
    {
      key: "task_assigned",
      data: {
        taskTitle: "Review controls",
        assigneeName: "Anna",
        dueDate: "2026-04-15",
        priority: "high",
        taskUrl: "https://arctos.example.com/tasks/1",
      },
      lang: "de",
      expectedSubjectContains: "Neue Aufgabe zugewiesen: Review controls",
    },
    {
      key: "task_assigned",
      data: {
        taskTitle: "Review controls",
        assigneeName: "Anna",
        dueDate: "2026-04-15",
        priority: "high",
        taskUrl: "https://arctos.example.com/tasks/1",
      },
      lang: "en",
      expectedSubjectContains: "New task assigned: Review controls",
    },
    {
      key: "task_overdue",
      data: {
        taskTitle: "Submit audit report",
        dueDate: "2026-03-01",
        daysOverdue: 5,
        taskUrl: "https://arctos.example.com/tasks/2",
      },
      lang: "de",
      expectedSubjectContains: "Aufgabe überfällig: Submit audit report",
    },
    {
      key: "task_overdue",
      data: {
        taskTitle: "Submit audit report",
        dueDate: "2026-03-01",
        daysOverdue: 5,
        taskUrl: "https://arctos.example.com/tasks/2",
      },
      lang: "en",
      expectedSubjectContains: "Task overdue: Submit audit report",
    },
    {
      key: "task_reminder",
      data: {
        taskTitle: "Update risk register",
        dueDate: "2026-04-10",
        taskUrl: "https://arctos.example.com/tasks/3",
      },
      lang: "de",
      expectedSubjectContains: "Erinnerung: Update risk register",
    },
    {
      key: "task_reminder",
      data: {
        taskTitle: "Update risk register",
        dueDate: "2026-04-10",
        taskUrl: "https://arctos.example.com/tasks/3",
      },
      lang: "en",
      expectedSubjectContains: "Reminder: Update risk register",
    },
    {
      key: "user_invited",
      data: {
        orgName: "Arctis",
        roleName: "risk_manager",
        inviterName: "Admin User",
        acceptUrl: "https://arctos.example.com/invite/token123",
      },
      lang: "de",
      expectedSubjectContains: "Einladung zu ARCTOS",
    },
    {
      key: "user_invited",
      data: {
        orgName: "Arctis",
        roleName: "risk_manager",
        inviterName: "Admin User",
        acceptUrl: "https://arctos.example.com/invite/token123",
      },
      lang: "en",
      expectedSubjectContains: "Invitation to ARCTOS",
    },
    {
      key: "notification_digest",
      data: {
        notifications: [
          {
            type: "task_assigned",
            title: "New task: Review",
            timestamp: "10:00",
          },
          {
            type: "task_overdue",
            title: "Overdue: Audit",
            timestamp: "11:00",
          },
        ],
        platformUrl: "https://arctos.example.com",
        digestDate: "25.03.2026",
      },
      lang: "de",
      expectedSubjectContains: "ARCTOS Tagesübersicht",
    },
    {
      key: "notification_digest",
      data: {
        notifications: [],
        platformUrl: "https://arctos.example.com",
        digestDate: "03/25/2026",
      },
      lang: "en",
      expectedSubjectContains: "ARCTOS Daily Digest",
    },
    {
      key: "dpo_assigned",
      data: {
        orgName: "Arctis",
        assignedBy: "Admin",
        platformUrl: "https://arctos.example.com",
      },
      lang: "de",
      expectedSubjectContains: "DPO-Zuweisung",
    },
    {
      key: "dpo_assigned",
      data: {
        orgName: "Arctis",
        assignedBy: "Admin",
        platformUrl: "https://arctos.example.com",
      },
      lang: "en",
      expectedSubjectContains: "DPO Assignment",
    },
    {
      key: "risk_owner_assigned",
      data: {
        riskTitle: "Data breach risk",
        assigneeName: "Max",
        dueDate: "2026-05-01",
        priority: "critical",
        riskUrl: "https://arctos.example.com/risks/1",
      },
      lang: "de",
      expectedSubjectContains: "Risiko zugewiesen: Data breach risk",
    },
    {
      key: "risk_owner_assigned",
      data: {
        riskTitle: "Data breach risk",
        assigneeName: "Max",
        dueDate: "2026-05-01",
        priority: "critical",
        riskUrl: "https://arctos.example.com/risks/1",
      },
      lang: "en",
      expectedSubjectContains: "Risk assigned: Data breach risk",
    },
  ];

  it.each(templateTestCases)(
    'should render "$key" template in "$lang" with correct subject',
    ({ key, data, lang, expectedSubjectContains }) => {
      const result = renderTemplate(key, data, lang);

      expect(result.subject).toContain(expectedSubjectContains);
      expect(result.component).toBeDefined();
      expect(result.component).toHaveProperty("type");
      expect(result.component).toHaveProperty("props");
    },
  );

  it("should throw for unknown template key", () => {
    expect(() =>
      renderTemplate("nonexistent" as EmailTemplateKey, {}, "en"),
    ).toThrow("Unknown email template key");
  });
});
