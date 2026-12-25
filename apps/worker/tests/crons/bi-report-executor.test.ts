// [OP-357] bi-report-executor without a database: the control flow from
// claim to outcome to delivery. The database behaviour (SKIP LOCKED claim,
// RLS-scoped queries, stored file) is proven by bi-report-executor.db.test.ts.

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

const h = vi.hoisted(() => ({
  load: vi.fn(),
  render: vi.fn(),
  put: vi.fn(),
  enqueueEmail: vi.fn(),
  insertNotification: vi.fn(),
}));

vi.mock("@grc/reporting", () => {
  class BiReportRenderError extends Error {}
  return {
    BiReportRenderError,
    loadBiReportContent: h.load,
    renderBiReport: h.render,
  };
});

vi.mock("@grc/shared/lib/file-storage", () => ({
  getFileStorage: () => ({}),
  orgScopedStorage: () => ({ put: h.put }),
  storageKeyOrgPrefix: (orgId: string) => `${orgId}/`,
}));

vi.mock("@grc/mail", () => ({
  enqueueEmail: h.enqueueEmail,
  MAIL_PRIORITY: { operational: 50 },
  // Small, so the test can cross it with a few bytes.
  MAIL_ATTACHMENT_MAX_BYTES: 100,
}));

vi.mock("../../src/lib/notify", () => ({
  catalogueNotification: (bodyKey: string, bodyParams: object) => ({
    title: bodyKey,
    message: bodyKey,
    bodyKey,
    bodyParams,
  }),
  insertNotification: h.insertNotification,
}));

import { resetMockDb, getMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

const scheduledRun = {
  id: "run-1",
  org_id: "org-1",
  report_id: "rep-1",
  report_name: "Quarterly",
  output_format: "pdf",
  triggered_by: null,
  scheduled_report_id: "sch-1",
  schedule_name: "Weekly",
  schedule_created_by: "owner-1",
  recipient_emails: ["board@example.test", "board@example.test", "no-at"],
};

async function runJob(): Promise<Record<string, unknown>> {
  const { processBiReportExecutor } =
    await import("../../src/crons/bi-report-executor");
  return (await processBiReportExecutor()) as Record<string, unknown>;
}

describe("processBiReportExecutor", () => {
  beforeEach(() => {
    const m = resetMockDb();
    m.select.mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([]);
    for (const fn of Object.values(h)) fn.mockReset();
    h.enqueueEmail.mockResolvedValue({ enqueued: true, id: "mail-1" });
    h.render.mockResolvedValue({
      buffer: Buffer.from("%PDF-1.4"),
      contentType: "application/pdf",
      extension: "pdf",
    });
    h.load.mockResolvedValue({ name: "Quarterly", widgets: [] });
  });

  it("does nothing when no run is queued", async () => {
    const result = await runJob();
    expect(result).toMatchObject({ claimed: 0, runsCompleted: 0, ok: true });
    expect(h.load).not.toHaveBeenCalled();
  });

  it("completes a scheduled run, stores the file and mails each recipient once", async () => {
    const m = getMockDb();
    // claim → one run, then nothing; the claim's set_config returns [].
    m.execute
      .mockResolvedValueOnce([scheduledRun])
      .mockResolvedValueOnce([])
      .mockResolvedValue([]);
    const result = await runJob();
    expect(result).toMatchObject({
      claimed: 1,
      runsCompleted: 1,
      runsFailed: 0,
    });
    expect(h.put).toHaveBeenCalledWith(
      "org-1/bi-reports/run-1.pdf",
      expect.any(Buffer),
      { contentType: "application/pdf" },
    );
    expect(h.enqueueEmail).toHaveBeenCalledTimes(1);
    expect(h.enqueueEmail.mock.calls[0]![0]).toMatchObject({
      to: "board@example.test",
      templateKey: "bi_report_delivered",
      attachments: [
        {
          storageKey: "org-1/bi-reports/run-1.pdf",
          contentType: "application/pdf",
          size: 8,
          filename: expect.stringMatching(/^Quarterly_\d{4}-\d{2}-\d{2}\.pdf$/),
        },
      ],
      data: {
        bodyKey: "bi_report_delivered",
        bodyParams: { format: "PDF", scheduleName: "Weekly" },
      },
    });
    expect(result.mailsQueued).toBe(1);
    expect(result.sentAsLink).toBe(0);
  });

  it("sends a share link instead of a file above the attachment limit", async () => {
    h.render.mockResolvedValue({
      buffer: Buffer.alloc(101),
      contentType: "application/pdf",
      extension: "pdf",
    });
    const m = getMockDb();
    m.execute.mockResolvedValueOnce([scheduledRun]).mockResolvedValue([]);
    const result = await runJob();
    expect(result).toMatchObject({ runsCompleted: 1, sentAsLink: 1 });
    expect(m.insert).toHaveBeenCalled();
    const call = h.enqueueEmail.mock.calls[0]![0];
    expect(call.attachments).toBeUndefined();
    expect(call.data.bodyKey).toBe("bi_report_delivered_link");
    expect(call.data.bodyParams.days).toBe(7);
    expect(call.data.actionUrl).toMatch(/\/portal\/bi-share\/[0-9a-f]{96}$/);
  });

  it("fails a run the renderer refuses and tells the schedule owner", async () => {
    const { BiReportRenderError } = await import("@grc/reporting");
    h.render.mockRejectedValue(new BiReportRenderError("no renderer"));
    const m = getMockDb();
    m.execute.mockResolvedValueOnce([scheduledRun]).mockResolvedValue([]);
    const result = await runJob();
    expect(result).toMatchObject({ runsCompleted: 0, runsFailed: 1, ok: true });
    expect(h.put).not.toHaveBeenCalled();
    expect(h.enqueueEmail).not.toHaveBeenCalled();
    expect(h.insertNotification).toHaveBeenCalledTimes(1);
    expect(h.insertNotification.mock.calls[0]![0]).toMatchObject({
      userId: "owner-1",
      templateKey: "bi_report_failed",
      templateData: { bodyParams: { error: "no renderer" } },
    });
  });

  it("an unexpected error fails the run and the job", async () => {
    h.put.mockRejectedValue(new Error("disk full"));
    const m = getMockDb();
    m.execute
      .mockResolvedValueOnce([{ ...scheduledRun, triggered_by: "user-1" }])
      .mockResolvedValue([]);
    const result = await runJob();
    expect(result).toMatchObject({ runsFailed: 1, failed: 1, ok: false });
    expect(h.insertNotification.mock.calls[0]![0]).toMatchObject({
      userId: "user-1",
    });
  });

  it("notifies the user who started an on-demand run", async () => {
    const m = getMockDb();
    m.execute
      .mockResolvedValueOnce([
        {
          ...scheduledRun,
          scheduled_report_id: null,
          triggered_by: "user-1",
          output_format: "csv",
        },
      ])
      .mockResolvedValue([]);
    const result = await runJob();
    expect(result).toMatchObject({ runsCompleted: 1 });
    expect(h.enqueueEmail).not.toHaveBeenCalled();
    expect(h.insertNotification.mock.calls[0]![0]).toMatchObject({
      userId: "user-1",
      channel: "in_app",
      templateData: { bodyKey: "bi_report_ready" },
    });
  });

  it("fails runs an interrupted job left running", async () => {
    const m = getMockDb();
    m.select.mockReturnValueOnce(chainable([{ id: "old", orgId: "org-1" }]));
    const result = await runJob();
    expect(result).toMatchObject({ interrupted: 1, claimed: 0 });
    expect(m.update).toHaveBeenCalled();
  });
});
