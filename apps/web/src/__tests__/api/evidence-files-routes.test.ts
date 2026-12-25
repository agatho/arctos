// [OP-495] ICS evidence files:
//   POST /api/v1/evidence               (multipart upload + JSON reference)
//   GET  /api/v1/evidence               (list with resolved objects)
//   GET  /api/v1/evidence/:id           (detail with object and permissions)
//   GET  /api/v1/evidence/:id/download  (authorised download)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { createHash } from "crypto";
import { chainable, getMockDb, resetMockDb } from "./helpers/db-proxy";
import { makeParams, makeRequest } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();
const logExportMock = vi.fn();
const scanMock = vi.fn();
const clamRequiredMock = vi.fn();
const clamFailClosedMock = vi.fn();
const putMock = vi.fn();
const getMock = vi.fn();
const existsMock = vi.fn();
const deleteMock = vi.fn();

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("./helpers/db-proxy");
  return dbMockFactory();
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

// A 1 KB limit keeps the size test cheap; everything else is the real
// shared module (schemas, MIME allow-list, magic-byte check).
vi.mock("@grc/shared", async (orig) => ({
  ...((await orig()) as Record<string, unknown>),
  EVIDENCE_MAX_FILE_SIZE: 1024,
}));

vi.mock("@/lib/api", async () => {
  const { getMockDb: current } = await import("./helpers/db-proxy");
  return {
    get withAuth() {
      return withAuthMock;
    },
    withAuditContext: vi.fn(
      async (_ctx: unknown, fn: (tx: unknown) => unknown) => fn(current()),
    ),
    paginate: (req: Request) => ({
      page: 1,
      limit: 100,
      offset: 0,
      searchParams: new URL(req.url).searchParams,
    }),
    paginatedResponse: (
      data: unknown[],
      total: number,
      page: number,
      limit: number,
    ) => Response.json({ data, pagination: { page, limit, total } }),
    PaginationError: class PaginationError extends Error {},
  };
});

vi.mock("@/lib/export-audit", () => ({
  get logExportOrThrow() {
    return logExportMock;
  },
  clientIpForAudit: () => null,
}));

vi.mock("@grc/shared/lib/clamav", () => ({
  scanBuffer: (b: Buffer) => scanMock(b),
  isClamAvRequired: () => clamRequiredMock(),
  isClamAvFailClosed: () => clamFailClosedMock(),
}));

vi.mock("@grc/shared/lib/file-storage", () => {
  class FileNotFoundInStorageError extends Error {}
  class CrossTenantStorageKeyError extends Error {}
  return {
    FileNotFoundInStorageError,
    CrossTenantStorageKeyError,
    getFileStorage: () => ({}),
    // Mirrors the real wrapper: a key outside the org prefix is refused.
    orgScopedStorage: (_inner: unknown, orgId: string) => {
      const guard = (key: string) => {
        if (!key.startsWith(`${orgId}/`)) {
          throw new CrossTenantStorageKeyError(key);
        }
      };
      return {
        put: (key: string, data: Buffer) => {
          guard(key);
          return putMock(key, data);
        },
        get: (key: string) => {
          guard(key);
          return getMock(key);
        },
        exists: (key: string) => existsMock(key),
        delete: (key: string) => deleteMock(key),
      };
    },
  };
});

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "99999999-9999-4999-8999-999999999999";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CONTROL_ID = "33333333-3333-4333-8333-333333333333";
const EVIDENCE_ID = "44444444-4444-4444-8444-444444444444";
const TEST_ID = "55555555-5555-4555-8555-555555555555";

function auth(roles: string[] = ["control_owner"]) {
  return {
    session: { user: { id: USER_ID, email: "c@example.com" } },
    orgId: ORG_ID,
    userId: USER_ID,
    roles,
  };
}

const PDF_BYTES = Buffer.from(
  "%PDF-1.7\n%\xE2\xE3\xCF\xD3\n1 0 obj\n<<>>\nendobj\n",
);
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
]);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Each select() call answers the next queued result. */
function queueSelects(results: unknown[][]) {
  let i = 0;
  getMockDb().select.mockImplementation(() => chainable(results[i++] ?? []));
}

function captureInsert(returned: unknown[]): unknown[] {
  const inserted: unknown[] = [];
  getMockDb().insert.mockImplementation(() => {
    const chain = chainable(returned);
    (chain.values as ReturnType<typeof vi.fn>).mockImplementation((v) => {
      inserted.push(v);
      return chain;
    });
    return chain;
  });
  return inserted;
}

beforeEach(() => {
  resetMockDb();
  vi.clearAllMocks();
  withAuthMock.mockResolvedValue(auth());
  requireModuleMock.mockResolvedValue(null);
  logExportMock.mockResolvedValue(undefined);
  scanMock.mockResolvedValue({ status: "clean" });
  clamRequiredMock.mockReturnValue(false);
  clamFailClosedMock.mockReturnValue(true);
  putMock.mockResolvedValue(undefined);
  existsMock.mockResolvedValue(true);
  deleteMock.mockResolvedValue(true);
});

// ── upload ──────────────────────────────────────────────────────

function uploadRequest(
  file?: File,
  fields: Record<string, string> = {
    entityType: "control",
    entityId: CONTROL_ID,
    category: "document",
  },
): Request {
  const fd = new FormData();
  if (file) fd.append("file", file);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return new Request("http://localhost/api/v1/evidence", {
    method: "POST",
    body: fd,
  });
}

async function post(req: Request) {
  const { POST } = await import("@/app/api/v1/evidence/route");
  return (await POST(req, { params: makeParams({}) })) as Response;
}

const pdf = () =>
  new File([PDF_BYTES], "access-review.pdf", { type: "application/pdf" });

describe("POST /evidence (multipart upload)", () => {
  it("stores the file under the org prefix and records kind, key, size and hash", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    const inserted = captureInsert([{ id: EVIDENCE_ID, kind: "file" }]);

    const res = await post(uploadRequest(pdf()));
    expect(res.status).toBe(201);

    expect(putMock).toHaveBeenCalledTimes(1);
    const [key, data] = putMock.mock.calls[0] as [string, Buffer];
    expect(key.startsWith(`${ORG_ID}/evidence/`)).toBe(true);
    expect(key.endsWith(".pdf")).toBe(true);
    expect(key).not.toContain("access-review");
    expect(Buffer.compare(data, PDF_BYTES)).toBe(0);
    expect(inserted[0]).toMatchObject({
      orgId: ORG_ID,
      entityType: "control",
      entityId: CONTROL_ID,
      category: "document",
      kind: "file",
      fileName: "access-review.pdf",
      filePath: null,
      storageKey: key,
      sha256: sha(PDF_BYTES),
      scanStatus: "clean",
      fileSize: PDF_BYTES.length,
      mimeType: "application/pdf",
      uploadedBy: USER_ID,
    });

    const json = (await res.json()) as { data: Record<string, unknown> };
    expect(json.data).toMatchObject({ id: EVIDENCE_ID, kind: "file" });
    expect(json.data).not.toHaveProperty("storageKey");
  });

  it("accepts a log export the browser sent without a type, as text/plain", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    const inserted = captureInsert([{ id: EVIDENCE_ID, kind: "file" }]);
    const log = new File(["2026-10-01 login ok\n"], "auth.log", { type: "" });
    const res = await post(uploadRequest(log));
    expect(res.status).toBe(201);
    expect(inserted[0]).toMatchObject({ mimeType: "text/plain" });
    expect((putMock.mock.calls[0] as [string])[0].endsWith(".txt")).toBe(true);
  });

  it("answers 422 without a file and for an unknown object type", async () => {
    const noFile = await post(uploadRequest());
    expect(noFile.status).toBe(422);
    expect(((await noFile.json()) as { code: string }).code).toBe(
      "file_missing",
    );
    const badType = await post(
      uploadRequest(pdf(), { entityType: "vendor", entityId: CONTROL_ID }),
    );
    expect(badType.status).toBe(422);
    expect(putMock).not.toHaveBeenCalled();
  });

  it("refuses an object of another organisation (422 entity_not_found)", async () => {
    // The org-scoped lookup finds nothing: the control belongs elsewhere.
    queueSelects([[]]);
    const res = await post(uploadRequest(pdf()));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { code: string }).code).toBe(
      "entity_not_found",
    );
    expect(putMock).not.toHaveBeenCalled();
    expect(getMockDb().insert).not.toHaveBeenCalled();
  });

  it("refuses a file above the size limit with 413", async () => {
    const big = new File([Buffer.alloc(2048, 0x41)], "big.txt", {
      type: "text/plain",
    });
    const res = await post(uploadRequest(big));
    expect(res.status).toBe(413);
    expect(((await res.json()) as { code: string }).code).toBe(
      "file_too_large",
    );
    expect(putMock).not.toHaveBeenCalled();
  });

  it("refuses a type outside the allow-list with 415", async () => {
    const html = new File(["<html></html>"], "x.html", { type: "text/html" });
    const res = await post(uploadRequest(html));
    expect(res.status).toBe(415);
    expect(((await res.json()) as { code: string }).code).toBe(
      "file_type_not_allowed",
    );
    const exe = new File(["MZ\x90\x00"], "tool.exe", { type: "" });
    expect((await post(uploadRequest(exe))).status).toBe(415);
    expect(putMock).not.toHaveBeenCalled();
  });

  it("refuses content that does not match the declared type with 415", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    const fake = new File([PNG_BYTES], "report.pdf", {
      type: "application/pdf",
    });
    const res = await post(uploadRequest(fake));
    expect(res.status).toBe(415);
    expect(((await res.json()) as { code: string }).code).toBe(
      "content_type_mismatch",
    );
    expect(putMock).not.toHaveBeenCalled();
  });

  it("refuses an infected file and does not store it", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    scanMock.mockResolvedValue({ status: "infected", signature: "Eicar" });
    const res = await post(uploadRequest(pdf()));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { code: string }).code).toBe(
      "malware_detected",
    );
    expect(putMock).not.toHaveBeenCalled();
  });

  it("answers 503 when a scanner is required but not configured", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    scanMock.mockResolvedValue({ status: "skipped" });
    clamRequiredMock.mockReturnValue(true);
    expect((await post(uploadRequest(pdf()))).status).toBe(503);
    expect(putMock).not.toHaveBeenCalled();
  });

  it("answers 502 and writes no row when the object is not stored", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    existsMock.mockResolvedValue(false);
    const res = await post(uploadRequest(pdf()));
    expect(res.status).toBe(502);
    expect(getMockDb().insert).not.toHaveBeenCalled();
  });

  it("removes the stored object again when the row cannot be written", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    getMockDb().insert.mockImplementation(() => {
      throw new Error("insert failed");
    });
    const res = await post(uploadRequest(pdf()));
    expect(res.status).toBe(500);
    expect(deleteMock).toHaveBeenCalledWith(
      (putMock.mock.calls[0] as [string])[0],
    );
  });

  it("attaches to a control test after checking it in the org", async () => {
    queueSelects([
      [{ id: TEST_ID, controlId: CONTROL_ID, title: "Access review" }],
    ]);
    const inserted = captureInsert([{ id: EVIDENCE_ID, kind: "file" }]);
    const res = await post(
      uploadRequest(pdf(), { entityType: "control_test", entityId: TEST_ID }),
    );
    expect(res.status).toBe(201);
    expect(inserted[0]).toMatchObject({
      entityType: "control_test",
      entityId: TEST_ID,
      category: "other",
    });
  });

  it("passes the role refusal and the module guard through", async () => {
    withAuthMock.mockResolvedValueOnce(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    expect((await post(uploadRequest(pdf()))).status).toBe(403);
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module disabled" }, { status: 404 }),
    );
    expect((await post(uploadRequest(pdf()))).status).toBe(404);
    expect(putMock).not.toHaveBeenCalled();
  });
});

describe("POST /evidence (JSON reference)", () => {
  function jsonRequest(body: unknown) {
    return makeRequest("http://localhost/api/v1/evidence", {
      method: "POST",
      body,
    });
  }

  it("records a reference without storing anything", async () => {
    queueSelects([[{ id: CONTROL_ID, title: "Access review" }]]);
    const inserted = captureInsert([{ id: EVIDENCE_ID, kind: "reference" }]);
    const res = await post(
      jsonRequest({
        entityType: "control",
        entityId: CONTROL_ID,
        fileName: "Ticket export",
        filePath: "https://tickets.example.com/browse/SEC-12",
      }),
    );
    expect(res.status).toBe(201);
    expect(inserted[0]).toMatchObject({
      kind: "reference",
      filePath: "https://tickets.example.com/browse/SEC-12",
    });
    expect(putMock).not.toHaveBeenCalled();
  });

  it("validates the body (422)", async () => {
    expect(
      (
        await post(
          jsonRequest({
            entityType: "control",
            entityId: CONTROL_ID,
            fileName: "x",
          }),
        )
      ).status,
    ).toBe(422);
    expect((await post(jsonRequest("{not json"))).status).toBe(422);
  });
});

// ── list and detail ─────────────────────────────────────────────

const ROW = {
  id: EVIDENCE_ID,
  orgId: ORG_ID,
  entityType: "control_test",
  entityId: TEST_ID,
  category: "document",
  kind: "file",
  fileName: "access-review.pdf",
  filePath: null,
  fileSize: PDF_BYTES.length,
  mimeType: "application/pdf",
  sha256: sha(PDF_BYTES),
  scanStatus: "clean",
  description: null,
  uploadedBy: USER_ID,
  uploaderName: "Control Owner",
  createdAt: "2026-10-01T10:00:00Z",
};

describe("GET /evidence", () => {
  it("resolves the object of each row to a title and a link", async () => {
    queueSelects([
      [ROW],
      [{ value: 1 }],
      [{ id: TEST_ID, controlId: CONTROL_ID, title: "Access review" }],
    ]);
    const { GET } = await import("@/app/api/v1/evidence/route");
    const res = (await GET(makeRequest("http://localhost/api/v1/evidence"), {
      params: makeParams({}),
    })) as Response;
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: Array<{ entity: Record<string, unknown> }>;
    };
    expect(json.data[0]!.entity).toEqual({
      type: "control_test",
      id: TEST_ID,
      title: "Access review",
      href: `/controls/${CONTROL_ID}?tab=tests#test-${TEST_ID}`,
    });
  });
});

async function detail(id = EVIDENCE_ID) {
  const { GET } = await import("@/app/api/v1/evidence/[id]/route");
  return (await GET(makeRequest(`http://localhost/api/v1/evidence/${id}`), {
    params: makeParams({ id }),
  })) as Response;
}

describe("GET /evidence/:id", () => {
  it("returns the evidence with its object and what the caller may do", async () => {
    queueSelects([
      [{ ...ROW, entityType: "finding", entityId: CONTROL_ID }],
      [{ id: CONTROL_ID, title: "Missing review" }],
    ]);
    const res = await detail();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: {
        entity: { href: string };
        permissions: { canDownload: boolean; canDelete: boolean };
      };
    };
    expect(json.data.entity.href).toBe(`/controls/findings/${CONTROL_ID}`);
    expect(json.data.permissions).toEqual({
      canDownload: true,
      canDelete: false,
    });
  });

  it("lets an auditor delete and marks a reference as not downloadable", async () => {
    withAuthMock.mockResolvedValue(auth(["auditor"]));
    queueSelects([
      [{ ...ROW, kind: "reference", filePath: "\\\\share\\audit\\log.txt" }],
      [],
    ]);
    const json = (await (await detail()).json()) as {
      data: {
        entity: { href: string | null };
        permissions: { canDownload: boolean; canDelete: boolean };
      };
    };
    expect(json.data.permissions).toEqual({
      canDownload: false,
      canDelete: true,
    });
    // The test no longer exists: no link.
    expect(json.data.entity.href).toBeNull();
  });

  it("answers 404 for evidence of another org and 422 for a malformed id", async () => {
    queueSelects([[]]);
    expect((await detail()).status).toBe(404);
    expect((await detail("nope")).status).toBe(422);
  });
});

// ── download ────────────────────────────────────────────────────

async function download(id = EVIDENCE_ID) {
  const { GET } = await import("@/app/api/v1/evidence/[id]/download/route");
  return (await GET(
    makeRequest(`http://localhost/api/v1/evidence/${id}/download`),
    { params: makeParams({ id }) },
  )) as Response;
}

const FILE_ROW = {
  id: EVIDENCE_ID,
  kind: "file",
  fileName: "Prüfbericht März.pdf",
  mimeType: "application/pdf",
  storageKey: `${ORG_ID}/evidence/abc.pdf`,
  sha256: sha(PDF_BYTES),
};

describe("GET /evidence/:id/download", () => {
  it("serves the stored bytes as an attachment and records the download", async () => {
    queueSelects([[FILE_ROW]]);
    getMock.mockResolvedValue(PDF_BYTES);
    const res = await download();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-File-SHA256")).toBe(sha(PDF_BYTES));
    const disposition = res.headers.get("Content-Disposition") ?? "";
    expect(disposition).toMatch(
      /^attachment; filename="Pr_fbericht M_rz\.pdf"/,
    );
    expect(disposition).toContain(
      `filename*=UTF-8''${encodeURIComponent("Prüfbericht März.pdf")}`,
    );
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF_BYTES)).toBe(true);
    expect(getMock).toHaveBeenCalledWith(FILE_ROW.storageKey);
    expect(logExportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG_ID,
        exportType: "evidence_download",
        entityType: "evidence",
        fileName: FILE_ROW.fileName,
      }),
    );
  });

  it("answers 404 for evidence of another org", async () => {
    queueSelects([[]]);
    const res = await download();
    expect(res.status).toBe(404);
    expect(getMock).not.toHaveBeenCalled();
  });

  it("answers 409 reference_only for evidence without a stored file", async () => {
    queueSelects([
      [{ ...FILE_ROW, kind: "reference", storageKey: null, sha256: null }],
    ]);
    const res = await download();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe(
      "reference_only",
    );
    expect(getMock).not.toHaveBeenCalled();
  });

  it("refuses a key outside the org prefix as not stored", async () => {
    queueSelects([
      [{ ...FILE_ROW, storageKey: `${OTHER_ORG}/evidence/abc.pdf` }],
    ]);
    const res = await download();
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("not_stored");
    expect(getMock).not.toHaveBeenCalled();
  });

  it("answers 404 not_stored when the object is missing", async () => {
    const { FileNotFoundInStorageError } =
      await import("@grc/shared/lib/file-storage");
    queueSelects([[FILE_ROW]]);
    getMock.mockRejectedValue(new FileNotFoundInStorageError("gone"));
    const res = await download();
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("not_stored");
  });

  it("refuses bytes that no longer match the recorded hash (409)", async () => {
    queueSelects([[FILE_ROW]]);
    getMock.mockResolvedValue(Buffer.from("tampered"));
    const res = await download();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe(
      "storage_integrity_mismatch",
    );
    expect(logExportMock).not.toHaveBeenCalled();
  });

  it("answers 422 for a malformed id and passes the module guard through", async () => {
    expect((await download("not-a-uuid")).status).toBe(422);
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module disabled" }, { status: 404 }),
    );
    expect((await download()).status).toBe(404);
  });
});
