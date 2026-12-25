import { db, evidence, user } from "@grc/db";
import {
  createEvidenceSchema,
  evidenceMimeFor,
  evidenceUploadSchema,
  EVIDENCE_ALLOWED_MIMES,
  EVIDENCE_MAX_FILE_SIZE,
  verifyUploadSignature,
} from "@grc/shared";
import {
  scanBuffer,
  isClamAvFailClosed,
  isClamAvRequired,
} from "@grc/shared/lib/clamav";
import { requireModule } from "@grc/auth";
import { eq, and, isNull, count, desc, asc, inArray } from "drizzle-orm";
import { createHash } from "crypto";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
  type ApiContext,
} from "@/lib/api";
import type { SQL } from "drizzle-orm";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";
import {
  buildEvidenceKey,
  evidenceColumns,
  evidenceEntityExists,
  evidenceStorage,
  withEvidenceEntities,
  EVIDENCE_WRITE_ROLES,
} from "@/lib/evidence-files";

/** Legacy Office binaries (.doc/.xls/.ppt) sniff as an OLE2 container. */
const OLE2_DECLARED_MIMES = new Set([
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
]);

function entityNotFound() {
  return Response.json(
    {
      error: "The object the evidence is attached to does not exist",
      code: "entity_not_found",
    },
    { status: 422 },
  );
}

// POST /api/v1/evidence — Add evidence
//
// [OP-495] Two kinds:
//   multipart/form-data — an uploaded file (`file` plus the fields entityType,
//     entityId, category, description). Follows the DMS upload
//     (documents/[id]/upload) and the supplier evidence upload (OP-475):
//       1. size (50 MB) and type (allow-list; the extension decides only when
//          the browser sent no specific type),
//       2. the object it is attached to must exist in the caller's org,
//       3. magic bytes must agree with the declared type (S04-06 / S06-21),
//       4. ClamAV scan; infected → 422, scanner missing where it is required
//          or failing under CLAMAV_FAIL_CLOSED → 503,
//       5. stored through the FileStorage abstraction under the org's prefix
//          and verified to exist; only then recorded with key, size and
//          SHA-256. If the insert fails, the object is removed again.
//   application/json — a reference to evidence kept elsewhere (`filePath`
//     holds the URL or location); nothing is stored and nothing can be
//     downloaded.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth(...EVIDENCE_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.toLowerCase().startsWith("multipart/form-data")) {
    return uploadEvidenceFile(req, ctx);
  }

  const raw: unknown = await req.json().catch(() => undefined);
  const body = createEvidenceSchema.safeParse(raw);
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  if (
    !(await evidenceEntityExists(
      ctx.orgId,
      body.data.entityType,
      body.data.entityId,
    ))
  ) {
    return entityNotFound();
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(evidence)
      .values({
        orgId: ctx.orgId,
        entityType: body.data.entityType,
        entityId: body.data.entityId,
        category: body.data.category,
        kind: "reference",
        fileName: body.data.fileName,
        filePath: body.data.filePath,
        fileSize: body.data.fileSize,
        mimeType: body.data.mimeType,
        description: body.data.description,
        uploadedBy: ctx.userId,
      })
      .returning({ id: evidence.id, kind: evidence.kind });
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});

function formString(form: FormData, key: string): string | undefined {
  const v = form.get(key);
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined;
}

async function uploadEvidenceFile(
  req: Request,
  ctx: ApiContext,
): Promise<Response> {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !file || typeof file === "string") {
    return Response.json(
      {
        error: "Validation failed",
        code: "file_missing",
        details: { fieldErrors: { file: ["No file provided"] } },
      },
      { status: 422 },
    );
  }

  if (file.size > EVIDENCE_MAX_FILE_SIZE) {
    return Response.json(
      { error: "File too large (max 50 MB)", code: "file_too_large" },
      { status: 413 },
    );
  }

  const fileType = evidenceMimeFor(file.name, file.type);
  if (!(EVIDENCE_ALLOWED_MIMES as readonly string[]).includes(fileType)) {
    return Response.json(
      {
        error: `File type not allowed: ${fileType || "unknown"}`,
        code: "file_type_not_allowed",
      },
      { status: 415 },
    );
  }

  const meta = evidenceUploadSchema.safeParse({
    entityType: formString(form, "entityType"),
    entityId: formString(form, "entityId"),
    category: formString(form, "category"),
    description: formString(form, "description"),
    fileName: file.name,
    fileType,
    fileSize: file.size,
  });
  if (!meta.success) {
    return Response.json(
      { error: "Validation failed", details: meta.error.flatten() },
      { status: 422 },
    );
  }

  if (
    !(await evidenceEntityExists(
      ctx.orgId,
      meta.data.entityType,
      meta.data.entityId,
    ))
  ) {
    return entityNotFound();
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const sha256 = createHash("sha256").update(buffer).digest("hex");

  // The declared type only pre-filters; the leading bytes decide. Text
  // formats have no magic bytes and pass when the content is text.
  const signature = verifyUploadSignature(buffer, {
    allowedMimes: EVIDENCE_ALLOWED_MIMES,
    declaredMime: fileType,
    allowUnknownForText: true,
  });
  const detected =
    signature.detectedMime === "application/x-ole-storage" &&
    OLE2_DECLARED_MIMES.has(fileType)
      ? fileType
      : signature.detectedMime;
  if (!signature.ok || detected !== fileType) {
    return Response.json(
      {
        error:
          signature.reason ??
          `File content is ${detected ?? "unknown"} but was declared as ${fileType}.`,
        code: "content_type_mismatch",
      },
      { status: 415 },
    );
  }

  const scan = await scanBuffer(buffer);
  if (scan.status === "skipped" && isClamAvRequired()) {
    log.error(
      "[evidence/upload] ClamAV is not configured but required — upload rejected",
    );
    return Response.json(
      {
        error:
          "Malware scanning is mandatory in this environment but no scanner is configured — upload rejected.",
        code: "scan_unavailable",
      },
      { status: 503 },
    );
  }
  if (scan.status === "infected") {
    log.warn("[evidence/upload] infected upload rejected", {
      orgId: ctx.orgId,
      sha256,
      signature: scan.signature,
    });
    return Response.json(
      { error: "Upload rejected: malware detected", code: "malware_detected" },
      { status: 422 },
    );
  }
  if (scan.status === "error") {
    if (isClamAvFailClosed()) {
      log.error("[evidence/upload] ClamAV scan failed (fail-closed)", {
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
    log.warn("[evidence/upload] ClamAV scan failed (fail-open)", {
      scanError: scan.error,
    });
  }

  const storageKey = buildEvidenceKey(ctx.orgId, fileType);
  const storage = evidenceStorage(ctx.orgId);
  try {
    await storage.put(storageKey, buffer, { contentType: fileType });
  } catch (err) {
    log.error("[evidence/upload] storage write failed", { err });
    return Response.json(
      {
        error: "The file could not be stored. Please try again.",
        code: "storage_failed",
      },
      { status: 502 },
    );
  }
  const stored = await storage.exists(storageKey).catch(() => false);
  if (!stored) {
    log.error(
      "[evidence/upload] storage reported success but the object is absent",
      { storageKey },
    );
    return Response.json(
      {
        error: "The file could not be stored. Please try again.",
        code: "storage_failed",
      },
      { status: 502 },
    );
  }

  let created: { id: string; kind: string } | undefined;
  try {
    created = await withAuditContext(
      ctx,
      async (tx) => {
        const [row] = await tx
          .insert(evidence)
          .values({
            orgId: ctx.orgId,
            entityType: meta.data.entityType,
            entityId: meta.data.entityId,
            category: meta.data.category,
            kind: "file",
            fileName: meta.data.fileName,
            filePath: null,
            storageKey,
            sha256,
            scanStatus: scan.status,
            fileSize: buffer.length,
            mimeType: fileType,
            description: meta.data.description,
            uploadedBy: ctx.userId,
          })
          .returning({ id: evidence.id, kind: evidence.kind });
        return row;
      },
      { actionDetail: "evidence_file_uploaded" },
    );
  } catch (err) {
    await storage.delete(storageKey).catch(() => {
      log.error("[evidence/upload] orphaned object not removed", {
        storageKey,
      });
      return false;
    });
    throw err;
  }

  return Response.json(
    {
      data: {
        ...created,
        fileName: meta.data.fileName,
        fileSize: buffer.length,
        mimeType: fileType,
        sha256,
        scanStatus: scan.status,
      },
    },
    { status: 201 },
  );
}

// GET /api/v1/evidence — List evidence, each row with the object it is
// attached to (title and in-app link).
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);

  const conditions: SQL[] = [
    eq(evidence.orgId, ctx.orgId),
    isNull(evidence.deletedAt),
  ];

  // Entity type filter
  const entityType = searchParams.get("entityType");
  if (entityType) {
    conditions.push(eq(evidence.entityType, entityType));
  }

  // Entity ID filter
  const entityId = searchParams.get("entityId");
  if (entityId) {
    conditions.push(eq(evidence.entityId, entityId));
  }

  // Category filter
  const categoryParam = searchParams.get("category");
  if (categoryParam) {
    const categories = categoryParam.split(",") as Array<
      | "screenshot"
      | "document"
      | "log_export"
      | "email"
      | "certificate"
      | "report"
      | "photo"
      | "config_export"
      | "other"
    >;
    conditions.push(inArray(evidence.category, categories));
  }

  const where = and(...conditions);

  const sortDir = searchParams.get("sortDir") === "asc" ? asc : desc;

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select(evidenceColumns())
      .from(evidence)
      .leftJoin(user, eq(evidence.uploadedBy, user.id))
      .where(where)
      .orderBy(sortDir(evidence.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(evidence).where(where),
  ]);

  return paginatedResponse(
    await withEvidenceEntities(ctx.orgId, items),
    total,
    page,
    limit,
  );
});
