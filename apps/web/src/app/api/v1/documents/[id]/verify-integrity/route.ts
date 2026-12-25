import { db, document } from "@grc/db";
import { writeAuditEntry } from "@/lib/audit-entry";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { getFileStorage, orgScopedStorage } from "@grc/shared/lib/file-storage";
import { createHash } from "crypto";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/documents/:id/verify-integrity — Recompute the SHA-256
// of the stored file and compare it with the hash captured at upload
// time (D3). The verification result is written to the audit log.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("dms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [doc] = await db
    .select()
    .from(document)
    .where(
      and(
        eq(document.id, id),
        eq(document.orgId, ctx.orgId),
        isNull(document.deletedAt),
      ),
    );

  if (!doc) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  if (!doc.filePath) {
    return Response.json(
      { error: "No file attached to this document" },
      { status: 404 },
    );
  }

  if (!doc.fileSha256) {
    return Response.json(
      {
        error:
          "No stored hash available — file was uploaded before integrity hashing was introduced",
        detailCode: "integrity_hash_missing",
      },
      { status: 422 },
    );
  }

  let actual: string | null = null;
  let fileMissing = false;
  try {
    const buffer = await orgScopedStorage(getFileStorage(), ctx.orgId).get(
      doc.filePath,
    );
    actual = createHash("sha256").update(buffer).digest("hex");
  } catch {
    fileMissing = true;
  }

  const valid = !fileMissing && actual === doc.fileSha256;

  // Audit trail: integrity verifications are compliance-relevant events
  await withAuditContext(ctx, async (tx) => {
    // S03-05: chained by the BEFORE INSERT trigger on audit_log
    // (migration 0401). Before that, integrity-verification events were
    // themselves written outside the integrity chain.
    await writeAuditEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      userEmail: ctx.session.user.email,
      userName: ctx.session.user.name,
      entityType: "document",
      entityId: id,
      entityTitle: doc.title,
      action: "update",
      actionDetail: valid
        ? "integrity_check_passed"
        : fileMissing
          ? "integrity_check_file_missing"
          : "integrity_check_failed",
      metadata: {
        fileName: doc.fileName,
        expectedSha256: doc.fileSha256,
        actualSha256: actual,
        valid,
        fileMissing,
      },
    });
  });

  return Response.json({
    data: {
      valid,
      fileMissing,
      fileName: doc.fileName,
      expectedSha256: doc.fileSha256,
      actualSha256: actual,
      checkedAt: new Date().toISOString(),
    },
  });
});
