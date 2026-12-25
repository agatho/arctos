import { db, evidence } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { clientIpForAudit, logExportOrThrow } from "@/lib/export-audit";
import { verifyStoredBytes } from "@/lib/documents/download-policy";
import {
  evidenceDownloadHeaders,
  readEvidenceFile,
} from "@/lib/evidence-files";

// GET /api/v1/evidence/:id/download — Download an uploaded evidence file
//
// [OP-495] The row is matched on the caller's org (and RLS), so an id from
// another org answers 404. The file is read back through the FileStorage
// abstraction, restricted to the org's key prefix, and its bytes are
// re-hashed against the SHA-256 recorded at upload before anything is
// served (as the DMS download does, S06-09). Served as an attachment with
// nosniff and the hash in X-File-SHA256. Every download is recorded as an
// evidence_download export.
//
//   404 not_found          — no such evidence in this org (or deleted)
//   409 reference_only     — the evidence points elsewhere; no file stored
//   404 not_stored         — the object is missing from the storage
//   409 storage_integrity_mismatch — the stored bytes were changed
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);

  const [row] = await db
    .select({
      id: evidence.id,
      kind: evidence.kind,
      fileName: evidence.fileName,
      mimeType: evidence.mimeType,
      storageKey: evidence.storageKey,
      sha256: evidence.sha256,
    })
    .from(evidence)
    .where(
      and(
        eq(evidence.id, id),
        eq(evidence.orgId, ctx.orgId),
        isNull(evidence.deletedAt),
      ),
    );

  if (!row) {
    return Response.json(
      { error: "Not found", code: "not_found" },
      { status: 404 },
    );
  }

  if (row.kind !== "file" || !row.storageKey) {
    return Response.json(
      {
        error:
          "This evidence is a reference to a location outside the platform; no file is stored for it.",
        code: "reference_only",
      },
      { status: 409 },
    );
  }

  const file = await readEvidenceFile(ctx.orgId, row.storageKey);
  if (!file.ok) {
    return Response.json(
      {
        error: "The file of this evidence is missing from the storage.",
        code: "not_stored",
      },
      { status: 404 },
    );
  }

  const integrity = verifyStoredBytes(file.buffer, row.sha256);
  if (!integrity.ok) {
    return Response.json(
      {
        error:
          "Stored file does not match the recorded SHA-256 — the object was modified outside the application. Download refused.",
        code: "storage_integrity_mismatch",
      },
      { status: 409 },
    );
  }

  await logExportOrThrow({
    orgId: ctx.orgId,
    userId: ctx.userId,
    exportType: "evidence_download",
    entityType: "evidence",
    description: `ICS evidence download (${row.fileName})`,
    recordCount: 1,
    containsPersonalData: true,
    fileName: row.fileName,
    ipAddress: clientIpForAudit(req),
  });

  return new Response(new Uint8Array(file.buffer), {
    headers: evidenceDownloadHeaders(
      row.fileName,
      row.mimeType,
      file.buffer.length,
      row.sha256,
    ),
  });
});
