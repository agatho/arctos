import {
  db,
  ddEvidence,
  questionnaireQuestion,
  questionnaireSection,
  runWithRequestContext,
} from "@grc/db";
import {
  portalEvidenceUploadSchema,
  PORTAL_EVIDENCE_ALLOWED_MIMES,
  PORTAL_EVIDENCE_SESSION_LIMIT,
  verifyUploadSignature,
} from "@grc/shared";
import {
  scanBuffer,
  isClamAvFailClosed,
  isClamAvRequired,
} from "@grc/shared/lib/clamav";
import { and, eq, sql } from "drizzle-orm";
import { createHash } from "crypto";
import { validateDdToken } from "@/lib/portal-auth";
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";
import {
  buildDdEvidenceKey,
  ddEvidenceStorage,
} from "@/lib/tprm/dd-evidence-storage";

interface RouteParams {
  params: Promise<{ token: string }>;
}

/** Legacy Office binaries (.doc/.xls) sniff as an OLE2 container. */
const OLE2_DECLARED_MIMES = new Set([
  "application/msword",
  "application/vnd.ms-excel",
]);

// POST /api/v1/portal/dd/:token/evidence — Upload an evidence file
//
// [OP-475] The portal posts multipart/form-data (`file` + `questionId`). This
// route used to parse a JSON body with the file's metadata and never stored a
// byte: the supplier saw the upload succeed, the reviewer found a row with
// nothing behind it. It now follows the DMS upload (documents/[id]/upload):
//
//   1. declared type + size checked against the shared schema
//      (portalEvidenceUploadSchema: 7 MIME types, 25 MB per file),
//   2. the question must belong to the session's questionnaire,
//   3. 100 MB total per session,
//   4. magic bytes must agree with the declared type (S04-06 / S06-21),
//   5. ClamAV scan; infected → 422, scanner missing where it is required or
//      failing under CLAMAV_FAIL_CLOSED → 503,
//   6. stored through the FileStorage abstraction under the org's prefix,
//      verified to exist, and only then recorded in dd_evidence with the real
//      key, size and SHA-256. If the insert fails, the object is removed.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { token } = await params;
  const result = await validateDdToken(token, req);
  if (result instanceof Response) return result;
  // #WP3-S02-05 — the handler is anonymous by design; the org comes from the
  // resolved token and is pinned for the rest of the handler.
  return runWithRequestContext(
    { orgId: result.orgId, userId: "" },
    async () => {
      const session = result.session;

      const formData = await req.formData().catch(() => null);
      const file = formData?.get("file");
      if (!file || typeof file === "string") {
        return Response.json(
          {
            error: "Validation failed",
            details: { fieldErrors: { file: ["No file provided"] } },
          },
          { status: 422 },
        );
      }
      const rawQuestionId = formData?.get("questionId");

      const meta = portalEvidenceUploadSchema.safeParse({
        questionId:
          typeof rawQuestionId === "string" && rawQuestionId.length > 0
            ? rawQuestionId
            : undefined,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
      });
      if (!meta.success) {
        return Response.json(
          { error: "Validation failed", details: meta.error.flatten() },
          { status: 422 },
        );
      }

      // The FK on dd_evidence.question_id is not RLS-checked, so without this
      // a row could point at another questionnaire's question.
      if (meta.data.questionId) {
        const [question] = await db
          .select({ id: questionnaireQuestion.id })
          .from(questionnaireQuestion)
          .innerJoin(
            questionnaireSection,
            eq(questionnaireQuestion.sectionId, questionnaireSection.id),
          )
          .where(
            and(
              eq(questionnaireQuestion.id, meta.data.questionId),
              eq(questionnaireSection.templateId, session.templateId),
            ),
          );
        if (!question) {
          return Response.json(
            { error: "Question is not part of this questionnaire" },
            { status: 422 },
          );
        }
      }

      const [existing] = await db
        .select({
          total: sql<number>`COALESCE(SUM(${ddEvidence.fileSize}), 0)::int`,
        })
        .from(ddEvidence)
        .where(eq(ddEvidence.sessionId, session.id));
      const currentTotal = Number(existing?.total ?? 0);
      if (currentTotal + meta.data.fileSize > PORTAL_EVIDENCE_SESSION_LIMIT) {
        return Response.json(
          { error: "Total upload limit (100MB) exceeded" },
          { status: 413 },
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const sha256 = createHash("sha256").update(buffer).digest("hex");

      const signature = verifyUploadSignature(buffer, {
        allowedMimes: PORTAL_EVIDENCE_ALLOWED_MIMES,
        declaredMime: meta.data.fileType,
      });
      const detected =
        signature.detectedMime === "application/x-ole-storage" &&
        OLE2_DECLARED_MIMES.has(meta.data.fileType)
          ? meta.data.fileType
          : signature.detectedMime;
      if (!signature.ok || detected !== meta.data.fileType) {
        return Response.json(
          {
            error:
              signature.reason ??
              `File content is ${detected ?? "unknown"} but was declared as ${meta.data.fileType}.`,
            code: "content_type_mismatch",
          },
          { status: 415 },
        );
      }

      const scan = await scanBuffer(buffer);
      if (scan.status === "skipped" && isClamAvRequired()) {
        log.error(
          "[portal/dd/evidence] ClamAV is not configured but required — upload rejected",
        );
        return Response.json(
          {
            error:
              "Malware scanning is mandatory but no scanner is configured — upload rejected.",
            code: "scan_unavailable",
          },
          { status: 503 },
        );
      }
      if (scan.status === "infected") {
        log.warn("[portal/dd/evidence] infected upload rejected", {
          sessionId: session.id,
          sha256,
          signature: scan.signature,
        });
        return Response.json(
          {
            error: "Upload rejected: malware detected",
            code: "malware_detected",
          },
          { status: 422 },
        );
      }
      if (scan.status === "error") {
        if (isClamAvFailClosed()) {
          log.error("[portal/dd/evidence] ClamAV scan failed (fail-closed)", {
            scanError: scan.error,
          });
          return Response.json(
            {
              error: "Malware scan unavailable — upload rejected",
              code: "scan_unavailable",
            },
            { status: 503 },
          );
        }
        log.warn("[portal/dd/evidence] ClamAV scan failed (fail-open)", {
          scanError: scan.error,
        });
      }

      const storageKey = buildDdEvidenceKey(
        session.orgId,
        session.id,
        meta.data.fileType,
        meta.data.fileName,
      );
      const storage = ddEvidenceStorage(session.orgId);
      try {
        await storage.put(storageKey, buffer, {
          contentType: meta.data.fileType,
        });
      } catch (err) {
        log.error("[portal/dd/evidence] storage write failed", { err });
        return Response.json(
          { error: "The file could not be stored. Please try again." },
          { status: 502 },
        );
      }
      const stored = await storage.exists(storageKey).catch(() => false);
      if (!stored) {
        log.error(
          "[portal/dd/evidence] storage reported success but the object is absent",
          { storageKey },
        );
        return Response.json(
          { error: "The file could not be stored. Please try again." },
          { status: 502 },
        );
      }

      let evidence: typeof ddEvidence.$inferSelect | undefined;
      try {
        [evidence] = await db
          .insert(ddEvidence)
          .values({
            sessionId: session.id,
            questionId: meta.data.questionId ?? null,
            fileName: meta.data.fileName,
            fileSize: buffer.length,
            fileType: meta.data.fileType,
            storagePath: storageKey,
            sha256,
            virusScanStatus: scan.status,
          })
          .returning();
      } catch (err) {
        await storage.delete(storageKey).catch(() => {
          log.error("[portal/dd/evidence] orphaned object not removed", {
            storageKey,
          });
          return false;
        });
        throw err;
      }

      return Response.json(
        {
          data: {
            id: evidence!.id,
            questionId: evidence!.questionId,
            fileName: evidence!.fileName,
            fileSize: evidence!.fileSize,
            fileType: evidence!.fileType,
            virusScanStatus: evidence!.virusScanStatus,
            uploadedAt: evidence!.uploadedAt,
          },
        },
        { status: 201 },
      );
    },
  );
});
