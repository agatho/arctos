// [OP-357] Attachments in the mail outbox: the row stores storage keys, the
// dispatcher loads the bytes inside the row's organisation and hands them to
// the provider; a file that is gone fails the row for good. enqueueEmail
// refuses keys outside the organisation and mails above the size cap.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db, emailDelivery } from "@grc/db";
import { MemoryProvider } from "@grc/email";
import { eq, sql } from "drizzle-orm";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getFileStorage } from "@grc/shared/lib/file-storage";
import { enqueueEmail, MAIL_ATTACHMENT_MAX_BYTES } from "../../src/enqueue";
import { dispatchOnce } from "../../src/dispatch";
import { MAIL_PRIORITY } from "../../src/priority";

const suffix = Date.now();
let orgId = "";
let otherOrgId = "";
let uploadDir = "";
const PDF = Buffer.from("%PDF-1.4 OP-357 attachment");

async function org(name: string): Promise<string> {
  const rows = (await db.execute(sql`
    INSERT INTO organization (name) VALUES (${name}) RETURNING id`)) as unknown as {
    id: string;
  }[];
  return rows[0]!.id;
}

function ref(key: string, size = PDF.length) {
  return {
    storageKey: key,
    filename: "report.pdf",
    contentType: "application/pdf",
    size,
  };
}

async function enqueue(key: string, attachments: ReturnType<typeof ref>[]) {
  return enqueueEmail({
    to: `att-${key}-${suffix}@example.com`,
    templateKey: "task_reminder",
    data: { notificationTitle: "T", notificationMessage: "M" },
    priority: MAIL_PRIORITY.operational,
    orgId,
    idempotencyKey: `att-${key}-${suffix}`,
    attachments,
  });
}

describe("mail attachments (OP-357)", () => {
  beforeAll(async () => {
    uploadDir = mkdtempSync(join(tmpdir(), "op357-mail-"));
    process.env.UPLOAD_DIR = uploadDir;
    process.env.STORAGE_BACKEND = "local";
    orgId = await org(`OP357 mail org ${suffix}`);
    otherOrgId = await org(`OP357 other org ${suffix}`);
    await getFileStorage().put(`${orgId}/bi-reports/ok.pdf`, PDF);
  });

  afterAll(async () => {
    await db.execute(sql`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      await db.execute(sql`DELETE FROM email_delivery WHERE org_id = ${id}`);
      await db.execute(sql`DELETE FROM audit_log WHERE org_id = ${id}`);
      await db.execute(sql`DELETE FROM organization WHERE id = ${id}`);
    }
    await db.execute(sql`SET session_replication_role = 'origin'`);
    rmSync(uploadDir, { recursive: true, force: true });
  });

  it("refuses a key outside the organisation", async () => {
    await expect(
      enqueue("foreign", [ref(`${otherOrgId}/bi-reports/ok.pdf`)]),
    ).rejects.toThrow(/does not belong/);
  });

  it("refuses attachments above the cap", async () => {
    await expect(
      enqueue("big", [
        ref(`${orgId}/bi-reports/ok.pdf`, MAIL_ATTACHMENT_MAX_BYTES + 1),
      ]),
    ).rejects.toThrow(/limit/);
  });

  it("stores the reference and sends the bytes", async () => {
    const result = await enqueue("ok", [ref(`${orgId}/bi-reports/ok.pdf`)]);
    expect(result.enqueued).toBe(true);
    const id = (result as { id: string }).id;

    const [stored] = await db
      .select({ attachments: emailDelivery.attachments })
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(stored!.attachments).toEqual([ref(`${orgId}/bi-reports/ok.pdf`)]);

    const provider = new MemoryProvider();
    await dispatchOnce({ provider, workerId: "att-1", onlyId: id });
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]!.attachments).toEqual([
      { filename: "report.pdf", content: PDF, contentType: "application/pdf" },
    ]);
    const [row] = await db
      .select({ status: emailDelivery.status })
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row!.status).toBe("sent");
  });

  it("fails the row for good when the file is gone", async () => {
    const result = await enqueue("gone", [
      ref(`${orgId}/bi-reports/missing.pdf`),
    ]);
    const id = (result as { id: string }).id;
    const provider = new MemoryProvider();
    const report = await dispatchOnce({
      provider,
      workerId: "att-2",
      onlyId: id,
    });
    expect(provider.sent).toHaveLength(0);
    expect(report.failedPermanent).toBe(1);
    const [row] = await db
      .select({
        status: emailDelivery.status,
        failureReason: emailDelivery.failureReason,
        code: emailDelivery.providerErrorCode,
      })
      .from(emailDelivery)
      .where(eq(emailDelivery.id, id));
    expect(row).toEqual({
      status: "failed",
      failureReason: "rejected",
      code: "attachment_unavailable",
    });
  });
});
