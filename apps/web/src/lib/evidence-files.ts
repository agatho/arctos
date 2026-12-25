// [OP-495] Files behind ICS evidence (`evidence` table, migration 0516).
//
// Until OP-495 the evidence routes stored metadata with a free-text
// `file_path` and never a byte. Uploaded evidence is now written through the
// FileStorage abstraction (local volume or S3) under the org's prefix:
//
//   {orgId}/evidence/{uuid}{ext}
//
// The uploader's file name is never part of the key — only the extension
// that belongs to the verified MIME type — so a crafted name cannot leave the
// prefix. Every access goes through `orgScopedStorage` (S06-10): a key that
// does not start with the caller's org is refused before the backend is
// touched. The original name lives only in `evidence.file_name`.
//
// Rows of kind "reference" (all rows written before 0516, and evidence kept
// in another system on purpose) have no object; they are never looked up.

import { control, controlTest, db, evidence, finding, user } from "@grc/db";
import type { EvidenceEntityRef } from "@grc/shared";
import {
  CrossTenantStorageKeyError,
  FileNotFoundInStorageError,
  getFileStorage,
  orgScopedStorage,
  type FileStorage,
} from "@grc/shared/lib/file-storage";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "crypto";

/** Roles that may add evidence (same set as before OP-495). */
export const EVIDENCE_WRITE_ROLES = [
  "admin",
  "risk_manager",
  "control_owner",
  "auditor",
] as const;

/** Roles that may delete evidence. */
export const EVIDENCE_DELETE_ROLES = [
  "admin",
  "risk_manager",
  "auditor",
] as const;

/**
 * The columns evidence responses carry: never the storage key. Select with
 * `.leftJoin(user, eq(evidence.uploadedBy, user.id))`.
 */
export function evidenceColumns() {
  return {
    id: evidence.id,
    orgId: evidence.orgId,
    entityType: evidence.entityType,
    entityId: evidence.entityId,
    category: evidence.category,
    kind: evidence.kind,
    fileName: evidence.fileName,
    filePath: evidence.filePath,
    fileSize: evidence.fileSize,
    mimeType: evidence.mimeType,
    sha256: evidence.sha256,
    scanStatus: evidence.scanStatus,
    description: evidence.description,
    uploadedBy: evidence.uploadedBy,
    uploaderName: user.name,
    createdAt: evidence.createdAt,
  };
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    ".pptx",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "text/plain": ".txt",
  "text/csv": ".csv",
  "application/json": ".json",
  "application/xml": ".xml",
  "text/xml": ".xml",
  "message/rfc822": ".eml",
};

/** Storage key for a new evidence object. */
export function buildEvidenceKey(orgId: string, mimeType: string): string {
  return `${orgId}/evidence/${randomUUID()}${EXTENSION_BY_MIME[mimeType] ?? ".bin"}`;
}

/** Storage restricted to one org's prefix. */
export function evidenceStorage(orgId: string): FileStorage {
  return orgScopedStorage(getFileStorage(), orgId);
}

type EvidenceReadResult =
  { ok: true; buffer: Buffer } | { ok: false; reason: "not_stored" };

/**
 * Read an evidence object. A missing object and a key outside the org both
 * answer `not_stored`; any other backend error is thrown.
 */
export async function readEvidenceFile(
  orgId: string,
  storageKey: string,
): Promise<EvidenceReadResult> {
  try {
    return { ok: true, buffer: await evidenceStorage(orgId).get(storageKey) };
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

/**
 * `Content-Disposition` for a user-supplied file name: an ASCII fallback with
 * every unsafe character replaced, plus the exact name as RFC 5987
 * `filename*`.
 */
function attachmentDisposition(fileName: string): string {
  const ascii =
    fileName.replace(/[^\x20-\x7e]|["\\;]/g, "_").trim() || "evidence";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Response headers for handing an evidence file to a browser. */
export function evidenceDownloadHeaders(
  fileName: string,
  mimeType: string | null,
  size: number,
  sha256: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": mimeType || "application/octet-stream",
    "Content-Disposition": attachmentDisposition(fileName),
    "Content-Length": String(size),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  };
  if (sha256) headers["X-File-SHA256"] = sha256;
  return headers;
}

/** Does the object evidence is to be attached to exist in this org? */
export async function evidenceEntityExists(
  orgId: string,
  entityType: string,
  entityId: string,
): Promise<boolean> {
  const refs = await resolveEvidenceEntities(orgId, [{ entityType, entityId }]);
  return refs.get(entityRefKey(entityType, entityId))?.href != null;
}

function entityRefKey(entityType: string, entityId: string): string {
  return `${entityType}:${entityId}`;
}

/** Link target of a control test: its control's tests tab, anchored. */
function controlTestHref(controlId: string, testId: string): string {
  return `/controls/${controlId}?tab=tests#test-${testId}`;
}

/**
 * Resolve the objects a list of evidence rows is attached to — title and
 * in-app link — in one query per entity type. Types without a page (rows
 * written by older clients with other values) and objects that no longer
 * exist resolve to `href: null`.
 */
async function resolveEvidenceEntities(
  orgId: string,
  rows: ReadonlyArray<{ entityType: string; entityId: string }>,
): Promise<Map<string, EvidenceEntityRef>> {
  const idsOf = (type: string) => [
    ...new Set(
      rows.filter((r) => r.entityType === type).map((r) => r.entityId),
    ),
  ];
  const controlIds = idsOf("control");
  const testIds = idsOf("control_test");
  const findingIds = idsOf("finding");

  const [controls, tests, findings] = await Promise.all([
    controlIds.length
      ? db
          .select({ id: control.id, title: control.title })
          .from(control)
          .where(
            and(
              eq(control.orgId, orgId),
              inArray(control.id, controlIds),
              isNull(control.deletedAt),
            ),
          )
      : Promise.resolve([]),
    testIds.length
      ? db
          .select({
            id: controlTest.id,
            controlId: controlTest.controlId,
            title: control.title,
          })
          .from(controlTest)
          .innerJoin(control, eq(controlTest.controlId, control.id))
          .where(
            and(
              eq(controlTest.orgId, orgId),
              inArray(controlTest.id, testIds),
              isNull(controlTest.deletedAt),
            ),
          )
      : Promise.resolve([]),
    findingIds.length
      ? db
          .select({ id: finding.id, title: finding.title })
          .from(finding)
          .where(
            and(
              eq(finding.orgId, orgId),
              inArray(finding.id, findingIds),
              isNull(finding.deletedAt),
            ),
          )
      : Promise.resolve([]),
  ]);

  const out = new Map<string, EvidenceEntityRef>();
  for (const r of rows) {
    out.set(entityRefKey(r.entityType, r.entityId), {
      type: r.entityType,
      id: r.entityId,
      title: null,
      href: null,
    });
  }
  for (const c of controls) {
    out.set(entityRefKey("control", c.id), {
      type: "control",
      id: c.id,
      title: c.title,
      href: `/controls/${c.id}`,
    });
  }
  for (const t of tests) {
    out.set(entityRefKey("control_test", t.id), {
      type: "control_test",
      id: t.id,
      title: t.title,
      href: controlTestHref(t.controlId, t.id),
    });
  }
  for (const f of findings) {
    out.set(entityRefKey("finding", f.id), {
      type: "finding",
      id: f.id,
      title: f.title,
      href: `/controls/findings/${f.id}`,
    });
  }
  return out;
}

/** Attach the resolved entity to each row. */
export async function withEvidenceEntities<
  T extends { entityType: string; entityId: string },
>(orgId: string, rows: T[]): Promise<Array<T & { entity: EvidenceEntityRef }>> {
  const refs = await resolveEvidenceEntities(orgId, rows);
  return rows.map((r) => ({
    ...r,
    entity: refs.get(entityRefKey(r.entityType, r.entityId))!,
  }));
}
