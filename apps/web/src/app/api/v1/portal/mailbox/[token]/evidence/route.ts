// POST /api/v1/portal/mailbox/:token/evidence — Upload additional evidence (whistleblower)
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-20 (High) ─────────────────────
//
// Before: the route read the file, computed the SHA-256, assembled a
// `storagePath` — and discarded the buffer. A write operation did not
// exist anywhere in the file. The response was nevertheless 201 with
// file name, size and hash, `wb_case_evidence.is_immutable` was set to
// `true`, and the hash referred to content that nobody had any more
// afterwards. The whistleblower received an acknowledgement of receipt
// for a piece of evidence that does not exist; the reporting office
// later found a database entry without a file. This also violates the
// documentation duty under HinSchG §11.
//
// Second part of the same finding: `storagePath` interpolated
// `file.name` unfiltered — as soon as storage is implemented, that is a
// path traversal. The name is now no longer taken into the storage key
// at all; it is stored exclusively in the database column.
//
// Third part: the file name ended up in the org-wide `audit_log` via the
// generic `audit_trigger`. File names from the whistleblowing context
// ("Dismissal_Mueller_2026.pdf") are identifying. Since migration 0426
// the generic trigger is no longer on the wb tables (S07-01).
//
// Order from here on: store first, then write the row. If storing
// fails, there is neither a row nor a 201.

import {
  db,
  wbCase,
  wbReport,
  wbCaseEvidence,
  runWithRequestContext,
} from "@grc/db";
import { resolveWbMailboxToken } from "@grc/auth/anonymous-token";
import { getFileStorage } from "@grc/shared/lib/file-storage";
import { eq } from "drizzle-orm";
import { createHash, randomUUID } from "crypto";
import { extname } from "path";
import { log } from "@/lib/logger";
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ token: string }>;
}

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
];

const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".txt",
  ".csv",
]);

/**
 * The storage key contains NO caller-determined part except the
 * extension, and that comes from an allowlist. This closes the traversal
 * path before it can arise.
 */
function buildStorageKey(
  orgId: string,
  caseId: string,
  fileName: string,
): string {
  const ext = extname(fileName).toLowerCase();
  const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : ".bin";
  return `wb/${orgId}/${caseId}/${Date.now()}-${randomUUID()}${safeExt}`;
}

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return Response.json({ error: "Invalid token" }, { status: 401 });
  }

  // #WP3-S02-05: context-free token resolution via the narrow
  // SECURITY DEFINER resolver; after that an org-bound RLS context.
  const mailbox = await resolveWbMailboxToken(token);
  if (!mailbox || new Date() > new Date(mailbox.expiresAt)) {
    return Response.json(
      { error: "Invalid or expired token" },
      { status: 401 },
    );
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");

  if (!file || typeof file === "string") {
    return Response.json({ error: "No file provided" }, { status: 400 });
  }

  if (file.size === 0) {
    return Response.json({ error: "File is empty" }, { status: 400 });
  }

  if (file.size > MAX_FILE_SIZE) {
    return Response.json({ error: "File exceeds 50MB limit" }, { status: 413 });
  }

  if (!ALLOWED_TYPES.includes(file.type)) {
    return Response.json({ error: "File type not allowed" }, { status: 415 });
  }

  return runWithRequestContext(
    { orgId: mailbox.orgId, userId: "" },
    async () => {
      const report = await db.query.wbReport.findFirst({
        where: eq(wbReport.id, mailbox.reportId),
      });
      if (!report) {
        return Response.json({ error: "Report not found" }, { status: 404 });
      }

      const caseRow = await db.query.wbCase.findFirst({
        where: eq(wbCase.reportId, report.id),
      });
      if (!caseRow) {
        return Response.json({ error: "Case not found" }, { status: 404 });
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const sha256 = createHash("sha256").update(buffer).digest("hex");
      const storageKey = buildStorageKey(caseRow.orgId, caseRow.id, file.name);

      // 1. Store. Only once that has succeeded is a row created.
      const storage = getFileStorage();
      try {
        await storage.put(storageKey, buffer, { contentType: file.type });
      } catch (err) {
        log.error("[portal/mailbox/evidence] storage write failed", { err });
        // 502, not 201: the whistleblower must learn that their evidence
        // did NOT arrive.
        return Response.json(
          {
            error:
              "The evidence could not be stored. Please try again or contact the reporting office.",
          },
          { status: 502 },
        );
      }

      // 2. Verify that the object is really there. A backend that silently
      //    swallows `put` must not pass as a success.
      let stored = false;
      try {
        stored = await storage.exists(storageKey);
      } catch {
        stored = false;
      }
      if (!stored) {
        log.error(
          "[portal/mailbox/evidence] storage reported success but the object is absent",
          { storageKey },
        );
        return Response.json(
          { error: "The evidence could not be stored." },
          { status: 502 },
        );
      }

      const storedAt = new Date();

      try {
        const [evidence] = await db
          .insert(wbCaseEvidence)
          .values({
            caseId: caseRow.id,
            reportId: report.id,
            orgId: caseRow.orgId,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type,
            storagePath: storageKey,
            sha256Hash: sha256,
            uploadedBy: null, // anonymous
            uploadedAt: storedAt,
            storedAt,
            storageBackend: process.env.STORAGE_BACKEND ?? "local",
            isImmutable: true,
          })
          .returning();

        return Response.json(
          {
            data: {
              id: evidence!.id,
              fileName: evidence!.fileName,
              fileSize: evidence!.fileSize,
              sha256Hash: evidence!.sha256Hash,
              stored: true,
            },
          },
          { status: 201 },
        );
      } catch (err) {
        // The file is stored, the row is not — otherwise an unfindable
        // object would be left behind in storage (the same defect that
        // S07-15 describes for the document purge, only the other way round).
        try {
          await storage.delete(storageKey);
        } catch {
          log.error(
            "[portal/mailbox/evidence] orphaned object could not be removed",
            { storageKey },
          );
        }
        log.error("[portal/mailbox/evidence] insert failed", { err });
        return Response.json(
          { error: "The evidence could not be recorded." },
          { status: 502 },
        );
      }
    },
  );
});
