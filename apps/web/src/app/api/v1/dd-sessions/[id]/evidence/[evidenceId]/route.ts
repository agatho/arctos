import { db, ddEvidence, ddSession } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import { clientIpForAudit, logExportOrThrow } from "@/lib/export-audit";
import {
  evidenceDownloadHeaders,
  readDdEvidence,
} from "@/lib/tprm/dd-evidence-storage";

interface RouteParams {
  params: Promise<{ id: string; evidenceId: string }>;
}

// GET /api/v1/dd-sessions/:id/evidence/:evidenceId — Download supplier evidence
//
// [OP-475] Reads the file the supplier uploaded back from the FileStorage
// abstraction (org-scoped: a key outside the session's org is refused). The
// session is matched on the caller's org and the evidence on that session, so
// an id from another org answers 404. Served as an attachment with nosniff
// and the stored SHA-256. A row written before uploads stored files has no
// object and answers 404 `not_stored`. Infected files are never stored (the
// upload refuses them), but a row flagged 'infected' is refused anyway.
// The download is recorded as an evidence_download export.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "vendor_manager",
    "compliance_officer",
    "auditor",
    "ciso",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("tprm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const p = await params;
  const id = requireUuidParam(p.id);
  const evidenceId = requireUuidParam(p.evidenceId, "evidenceId");

  const [row] = await db
    .select({ evidence: ddEvidence })
    .from(ddEvidence)
    .innerJoin(ddSession, eq(ddEvidence.sessionId, ddSession.id))
    .where(
      and(
        eq(ddEvidence.id, evidenceId),
        eq(ddEvidence.sessionId, id),
        eq(ddSession.orgId, ctx.orgId),
      ),
    );
  if (!row) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const evidence = row.evidence;

  if (evidence.virusScanStatus === "infected") {
    return Response.json(
      {
        error: "The file was flagged as infected",
        detailCode: "upload_malware",
        code: "infected",
      },
      { status: 409 },
    );
  }

  const file = await readDdEvidence(ctx.orgId, evidence.storagePath);
  if (!file.ok) {
    return Response.json(
      {
        error:
          "No file is stored for this evidence record (it was recorded before uploads were stored).",
        detailCode: "not_stored",
        code: "not_stored",
      },
      { status: 404 },
    );
  }

  await logExportOrThrow({
    orgId: ctx.orgId,
    userId: ctx.userId,
    exportType: "evidence_download",
    entityType: "dd_evidence",
    description: `Due diligence evidence download (${evidence.fileName})`,
    recordCount: 1,
    containsPersonalData: true,
    fileName: evidence.fileName,
    ipAddress: clientIpForAudit(req),
  });

  return new Response(new Uint8Array(file.buffer), {
    headers: evidenceDownloadHeaders(
      evidence.fileName,
      evidence.fileType,
      file.buffer.length,
      evidence.sha256,
    ),
  });
});
