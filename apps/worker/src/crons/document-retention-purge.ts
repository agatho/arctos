// Cron Job: Document Retention Purge (DMS Paket D3)
//
// Hard-deletes documents whose retention deadline has passed:
//   retention_until < now AND legal_hold = false AND
//   status IN ('archived', 'expired')
// (selection rule shared with the unit tests via @grc/shared
// isRetentionPurgeEligible).
//
// Order of operations per document:
//   1. audit_log entry (BEFORE deletion, so the purge is traceable)
//   2. DB hard delete — document row; versions, acknowledgments,
//      entity links, approval steps and file rows go via FK cascade
//   3. physical files via the FileStorage abstraction (after commit —
//      a failed delete must not resurrect the DB rows). Local FS or
//      S3, depending on STORAGE_BACKEND (keys = file_path column).

import { db, document, documentFile } from "@grc/db";
import { and, isNotNull, inArray, eq, sql } from "drizzle-orm";
import { isRetentionPurgeEligible } from "@grc/shared";
import { getFileStorage } from "@grc/shared/lib/file-storage";
import { withCronInstrumentation } from "../lib/cron-instrument";

import { log } from "../lib/logger";
interface DocumentRetentionPurgeResult {
  scanned: number;
  purged: number;
  filesDeleted: number;
  filesFailed: number;
  auditEntriesRedacted: number;
  redactionFailures: number;
  purgeFailures: number;
}

export const processDocumentRetentionPurge = withCronInstrumentation(
  "document-retention-purge",
  async (): Promise<DocumentRetentionPurgeResult> => {
    const now = new Date();
    let purged = 0;
    let filesDeleted = 0;
    let filesFailed = 0;
    let auditEntriesRedacted = 0;
    let redactionFailures = 0;
    let purgeFailures = 0;

    const candidates = await db
      .select()
      .from(document)
      .where(
        and(
          isNotNull(document.retentionUntil),
          eq(document.legalHold, false),
          inArray(document.status, ["archived", "expired"]),
          sql`${document.retentionUntil} < NOW()`,
        ),
      );

    for (const doc of candidates) {
      // Defense in depth: re-check the shared eligibility rule in JS
      // so the SQL filter and the tested logic can never drift apart.
      if (
        !isRetentionPurgeEligible(
          {
            retentionUntil: doc.retentionUntil,
            legalHold: doc.legalHold,
            status: doc.status,
          },
          now,
        )
      ) {
        continue;
      }

      try {
        // Collect physical file paths before the rows disappear
        const fileRows = await db
          .select({ filePath: documentFile.filePath })
          .from(documentFile)
          .where(
            and(
              eq(documentFile.documentId, doc.id),
              eq(documentFile.orgId, doc.orgId),
            ),
          );
        const filePaths = new Set<string>(fileRows.map((f) => f.filePath));
        if (doc.filePath) filePaths.add(doc.filePath);

        await db.transaction(async (tx) => {
          // 1. Audit-log entry BEFORE deletion.
          //
          // [ARCTOS-FULL-2026-08-31 / WP4 · S03-05 — audit call only;
          //  this cron belongs to WP7/WP8]
          // The comment that used to stand here said the chain was
          // "assigned by DB defaults + triggers". It was not: audit_log
          // carried exactly one trigger, a BEFORE UPDATE guard, and the
          // column defaults left entry_hash NULL, previous_hash_scope
          // NULL and hash_version 1. Every hard-deleted document's
          // retention record therefore sat outside the hash chain and
          // outside the external anchor — the record of what was deleted
          // was the least protected record in the system.
          //
          // Migration 0401 makes the comment true: audit_log now carries
          // a BEFORE INSERT trigger that assigns scope, previous_hash,
          // the content commitment and entry_hash for every insert,
          // whatever wrote it.
          //
          // [WP8 · S07-15] Two changes to exactly this statement:
          //
          //  (a) `purgedFiles` — the file paths, which contain the original
          //      FILE NAME — stood in `metadata`. Under v4, `metadata`
          //      is a direct input of `compute_audit_hash_v4()` and thus
          //      the only PII-bearing column that a later Art. 17
          //      redaction can NOT touch without breaking the chain. They
          //      move to `changes`, which goes through the content
          //      commitment and is redactable. Only counts remain in
          //      `metadata`.
          //
          //  (b) `entity_title` carried the document title (for an HR
          //      document regularly a real name). The column has been
          //      redactable since migration 0428; the title stays here
          //      because the deletion would not be traceable without it,
          //      and is tombstoned below together with the rest as soon
          //      as the retention of the EVIDENCE has expired.
          await tx.execute(sql`
            INSERT INTO audit_log
              (org_id, user_id, user_email, user_name,
               entity_type, entity_id, entity_title,
               action, action_detail, changes, metadata)
            VALUES
              (${doc.orgId}, NULL, NULL, 'system:document-retention-purge',
               'document', ${doc.id}, ${doc.title},
               'delete', 'retention_purge',
               ${JSON.stringify({
                 purged: {
                   title: doc.title,
                   files: [...filePaths],
                 },
               })}::jsonb,
               ${JSON.stringify({
                 reason: "Retention period elapsed",
                 retentionUntil: doc.retentionUntil,
                 retentionPolicyId: doc.retentionPolicyId,
                 status: doc.status,
                 currentVersion: doc.currentVersion,
                 purgedFileCount: filePaths.size,
               })}::jsonb)
          `);

          // 2. Hard delete (versions/acks/links/steps/files cascade)
          await tx.execute(sql`
            SELECT set_config('app.current_org_id', ${doc.orgId}, true)
          `);
          await tx.delete(document).where(eq(document.id, doc.id));

          if (doc.workItemId) {
            await tx.execute(sql`
              UPDATE work_item
              SET deleted_at = NOW(), updated_at = NOW()
              WHERE id = ${doc.workItemId} AND deleted_at IS NULL
            `);
          }
        });

        purged++;

        // 3. [WP8 · S07-15] The trade-off in its general form:
        //    the DELETE on `document` creates, via the generic
        //    `audit_trigger`, a COMPLETE copy of the deleted row in
        //    `audit_log.changes` — and there it is append-only. The
        //    retention period thereby cancelled itself out: only the
        //    original row was deleted, the content remained.
        //
        //    Resolution: the audit trail keeps THAT and WHEN something was
        //    deleted (row, timestamp, action and chain position stay
        //    unchanged); the CONTENT is redacted. The content
        //    commitment from WP4 is preserved, and the chain still
        //    verifies afterwards. `tombstone_audit_entries_for_entity` is
        //    the bulk entry point from migration 0428.
        try {
          const redacted = await db.execute(sql`
            SELECT public.tombstone_audit_entries_for_entity(
              ${doc.orgId}::uuid, 'document', ${doc.id}::uuid, 'retention_purge'
            ) AS n
          `);
          const list = (
            Array.isArray(redacted)
              ? redacted
              : ((redacted as unknown as { rows?: unknown[] }).rows ?? [])
          ) as { n: number }[];
          auditEntriesRedacted += Number(list[0]?.n ?? 0);
        } catch (err) {
          log.error("[document-retention-purge] audit redaction failed", {
            documentId: doc.id,
            err,
          });
          redactionFailures++;
        }

        // 4. Physical files (best effort, after commit)
        const storage = getFileStorage();
        for (const relPath of filePaths) {
          try {
            if (await storage.delete(relPath)) {
              filesDeleted++;
            }
          } catch (err) {
            // #WP8-S07-15 (secondary finding): the empty `catch` left
            // behind a file that, once the DB row was gone, could neither
            // be found nor deleted — a file without an owner and without a
            // deletion path. It is now counted and reported.
            filesFailed++;
            log.error("[document-retention-purge] file could not be deleted", {
              relPath,
              err,
            });
          }
        }
      } catch (err) {
        // #WP8 (S10-11 class): the empty `catch` let a failed purge
        // pass as a success. The run now counts it and reports it at
        // the end.
        purgeFailures++;
        log.error("[document-retention-purge] purge failed", {
          documentId: doc.id,
          err,
        });
      }
    }

    if (purgeFailures > 0 || filesFailed > 0) {
      log.error(
        "[document-retention-purge] purge failure(s), file(s) left behind in object storage",
        { purgeFailures, filesFailed },
      );
    }

    if (redactionFailures > 0) {
      // A copy that has not been redacted is a deletion not carried out.
      throw new Error(
        `document-retention-purge: ${redactionFailures} document(s) purged but their audit copies could not be redacted`,
      );
    }

    return {
      scanned: candidates.length,
      purged,
      filesDeleted,
      filesFailed,
      auditEntriesRedacted,
      redactionFailures,
      purgeFailures,
    };
  },
);
