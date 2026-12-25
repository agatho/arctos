// [OP-475] Storage of supplier due-diligence evidence.
//
// Keys follow the DMS layout `{orgId}/…` so every access can go through
// `orgScopedStorage` (S06-10): a key that does not start with the session's
// org is refused before the backend is touched. The supplier's file name is
// never part of the key — only an allow-listed extension is — so a crafted
// name cannot traverse out of the prefix. The original name lives only in
// `dd_evidence.file_name`.
//
// Rows written before OP-475 carry a `dd/{orgId}/…` path with no object
// behind it (the old route stored metadata only). They are reported as
// "not stored" instead of being looked up.

import {
  FileNotFoundInStorageError,
  CrossTenantStorageKeyError,
  getFileStorage,
  orgScopedStorage,
  type FileStorage,
} from "@grc/shared/lib/file-storage";
import { randomUUID } from "crypto";
import { extname } from "path";

const EXTENSION_BY_MIME: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "image/png": ".png",
  "image/jpeg": ".jpg",
};

/** Storage key for a new evidence object. */
export function buildDdEvidenceKey(
  orgId: string,
  sessionId: string,
  mimeType: string,
  fileName: string,
): string {
  const ext =
    EXTENSION_BY_MIME[mimeType] ??
    (/^\.[a-z0-9]{1,5}$/.test(extname(fileName).toLowerCase())
      ? extname(fileName).toLowerCase()
      : ".bin");
  return `${orgId}/dd/${sessionId}/${randomUUID()}${ext}`;
}

/** Storage restricted to one org's prefix. */
export function ddEvidenceStorage(orgId: string): FileStorage {
  return orgScopedStorage(getFileStorage(), orgId);
}

type DdEvidenceReadResult =
  { ok: true; buffer: Buffer } | { ok: false; reason: "not_stored" };

/**
 * Read an evidence object. A legacy metadata-only row, a key outside the org
 * and a missing object all answer `not_stored`; any other backend error is
 * thrown to the caller's error handler.
 */
export async function readDdEvidence(
  orgId: string,
  storagePath: string,
): Promise<DdEvidenceReadResult> {
  try {
    const buffer = await ddEvidenceStorage(orgId).get(storagePath);
    return { ok: true, buffer };
  } catch (err) {
    if (
      err instanceof FileNotFoundInStorageError ||
      err instanceof CrossTenantStorageKeyError
    ) {
      return { ok: false, reason: "not_stored" };
    }
    throw err;
  }
}

/** Response headers for handing an evidence file to a browser. */
export function evidenceDownloadHeaders(
  fileName: string,
  fileType: string,
  size: number,
  sha256: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": fileType || "application/octet-stream",
    "Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"`,
    "Content-Length": String(size),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  };
  if (sha256) headers["X-File-SHA256"] = sha256;
  return headers;
}
