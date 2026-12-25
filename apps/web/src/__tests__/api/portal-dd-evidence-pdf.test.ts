// [OP-475] Supplier DD portal, token-authenticated:
//   POST   /api/v1/portal/dd/:token/evidence              (multipart upload)
//   DELETE /api/v1/portal/dd/:token/evidence/:evidenceId
//   GET    /api/v1/portal/dd/:token/pdf
//   GET    /api/v1/portal/dd/:token/summary

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, getMockDb, resetMockDb } from "./helpers/db-proxy";
import { makeParams, makeRequest } from "./helpers/mock-context";

const validateDdTokenMock = vi.fn();
const scanMock = vi.fn();
const putMock = vi.fn();
const existsMock = vi.fn();
const deleteMock = vi.fn();
const clamRequiredMock = vi.fn();
const clamFailClosedMock = vi.fn();

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("./helpers/db-proxy");
  return dbMockFactory();
});

// api-wrapper imports PaginationError from @/lib/api, which would pull in
// next-auth; the portal routes themselves never call withAuth.
vi.mock("@/lib/api", () => ({
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@/lib/portal-auth", () => ({
  validateDdToken: (...args: unknown[]) => validateDdTokenMock(...args),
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
    orgScopedStorage: (_inner: unknown, orgId: string) => ({
      put: (key: string, data: Buffer) => {
        if (!key.startsWith(`${orgId}/`))
          throw new CrossTenantStorageKeyError();
        return putMock(key, data);
      },
      exists: (key: string) => existsMock(key),
      delete: (key: string) => deleteMock(key),
      get: vi.fn(),
    }),
  };
});

const TOKEN = "t".repeat(48);
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const QUESTION_ID = "66666666-6666-4666-8666-666666666666";
const EVIDENCE_ID = "44444444-4444-4444-8444-444444444444";

const SESSION = {
  id: SESSION_ID,
  orgId: ORG_ID,
  vendorId: "v-1",
  templateId: "t-1",
  status: "in_progress",
  language: "de",
  supplierName: "Supplier contact",
  submittedAt: null,
  createdBy: "u-1",
};

/** A minimal but genuine PDF header — enough for the magic-byte check. */
const PDF_BYTES = Buffer.from(
  "%PDF-1.7\n%\xE2\xE3\xCF\xD3\n1 0 obj\n<<>>\nendobj\n",
);

function queueSelects(results: unknown[][]) {
  let i = 0;
  getMockDb().select.mockImplementation(() => chainable(results[i++] ?? []));
}

beforeEach(() => {
  resetMockDb();
  vi.clearAllMocks();
  validateDdTokenMock.mockResolvedValue({ session: SESSION, orgId: ORG_ID });
  scanMock.mockResolvedValue({ status: "clean" });
  clamRequiredMock.mockReturnValue(false);
  clamFailClosedMock.mockReturnValue(true);
  putMock.mockResolvedValue(undefined);
  existsMock.mockResolvedValue(true);
  deleteMock.mockResolvedValue(true);
});

function uploadRequest(file?: File, questionId?: string): Request {
  const fd = new FormData();
  if (file) fd.append("file", file);
  if (questionId) fd.append("questionId", questionId);
  return new Request(`http://localhost/api/v1/portal/dd/${TOKEN}/evidence`, {
    method: "POST",
    body: fd,
  });
}

async function upload(req: Request) {
  const { POST } =
    await import("@/app/api/v1/portal/dd/[token]/evidence/route");
  return (await POST(req, {
    params: makeParams({ token: TOKEN }),
  })) as Response;
}

describe("POST /portal/dd/:token/evidence", () => {
  it("stores the file under the org prefix and records key, size and hash", async () => {
    queueSelects([[{ id: QUESTION_ID }], [{ total: 0 }]]);
    const inserted: unknown[] = [];
    getMockDb().insert.mockImplementation(() => {
      const chain = chainable([
        {
          id: EVIDENCE_ID,
          questionId: QUESTION_ID,
          fileName: "cert.pdf",
          fileSize: PDF_BYTES.length,
          fileType: "application/pdf",
          virusScanStatus: "clean",
          uploadedAt: new Date(),
        },
      ]);
      (chain.values as ReturnType<typeof vi.fn>).mockImplementation((v) => {
        inserted.push(v);
        return chain;
      });
      return chain;
    });

    const res = await upload(
      uploadRequest(
        new File([PDF_BYTES], "cert.pdf", { type: "application/pdf" }),
        QUESTION_ID,
      ),
    );
    expect(res.status).toBe(201);
    expect(putMock).toHaveBeenCalledTimes(1);
    const [key, data] = putMock.mock.calls[0] as [string, Buffer];
    expect(key.startsWith(`${ORG_ID}/dd/${SESSION_ID}/`)).toBe(true);
    expect(key.endsWith(".pdf")).toBe(true);
    expect(key).not.toContain("cert");
    expect(Buffer.compare(data, PDF_BYTES)).toBe(0);
    expect(inserted[0]).toMatchObject({
      sessionId: SESSION_ID,
      questionId: QUESTION_ID,
      storagePath: key,
      fileSize: PDF_BYTES.length,
      virusScanStatus: "clean",
    });
    expect((inserted[0] as { sha256: string }).sha256).toMatch(
      /^[0-9a-f]{64}$/,
    );
    const json = (await res.json()) as { data: { id: string } };
    expect(json.data.id).toBe(EVIDENCE_ID);
  });

  it("answers 422 without a file and for a disallowed type", async () => {
    expect((await upload(uploadRequest())).status).toBe(422);
    const html = new File(["<html></html>"], "x.html", { type: "text/html" });
    expect((await upload(uploadRequest(html))).status).toBe(422);
    expect(putMock).not.toHaveBeenCalled();
  });

  it("rejects a question that is not part of the questionnaire", async () => {
    queueSelects([[]]);
    const res = await upload(
      uploadRequest(
        new File([PDF_BYTES], "cert.pdf", { type: "application/pdf" }),
        QUESTION_ID,
      ),
    );
    expect(res.status).toBe(422);
  });

  it("keeps the 100 MB session limit", async () => {
    queueSelects([[{ total: 100 * 1024 * 1024 - 10 }]]);
    const res = await upload(
      uploadRequest(
        new File([PDF_BYTES], "c.pdf", { type: "application/pdf" }),
      ),
    );
    expect(res.status).toBe(413);
    expect(putMock).not.toHaveBeenCalled();
  });

  it("rejects content that does not match the declared type", async () => {
    queueSelects([[{ total: 0 }]]);
    const fake = new File(["MZ\x90\x00 not a pdf"], "c.pdf", {
      type: "application/pdf",
    });
    expect((await upload(uploadRequest(fake))).status).toBe(415);
    expect(putMock).not.toHaveBeenCalled();
  });

  it("rejects an infected file and does not store it", async () => {
    queueSelects([[{ total: 0 }]]);
    scanMock.mockResolvedValue({ status: "infected", signature: "Eicar" });
    const res = await upload(
      uploadRequest(
        new File([PDF_BYTES], "c.pdf", { type: "application/pdf" }),
      ),
    );
    expect(res.status).toBe(422);
    expect(putMock).not.toHaveBeenCalled();
  });

  it("fails closed when the scanner errors", async () => {
    queueSelects([[{ total: 0 }]]);
    scanMock.mockResolvedValue({ status: "error", error: "down" });
    const res = await upload(
      uploadRequest(
        new File([PDF_BYTES], "c.pdf", { type: "application/pdf" }),
      ),
    );
    expect(res.status).toBe(503);
  });

  it("answers 502 and writes no row when the object is not stored", async () => {
    queueSelects([[{ total: 0 }]]);
    existsMock.mockResolvedValue(false);
    const res = await upload(
      uploadRequest(
        new File([PDF_BYTES], "c.pdf", { type: "application/pdf" }),
      ),
    );
    expect(res.status).toBe(502);
    expect(getMockDb().insert).not.toHaveBeenCalled();
  });

  it("passes a token refusal through", async () => {
    validateDdTokenMock.mockResolvedValue(
      Response.json({ error: "Already submitted" }, { status: 403 }),
    );
    expect((await upload(uploadRequest())).status).toBe(403);
  });
});

async function remove(evidenceId = EVIDENCE_ID) {
  const { DELETE } =
    await import("@/app/api/v1/portal/dd/[token]/evidence/[evidenceId]/route");
  return (await DELETE(
    makeRequest(
      `http://localhost/api/v1/portal/dd/${TOKEN}/evidence/${evidenceId}`,
      { method: "DELETE" },
    ),
    { params: makeParams({ token: TOKEN, evidenceId }) },
  )) as Response;
}

describe("DELETE /portal/dd/:token/evidence/:evidenceId", () => {
  it("deletes the session's row and the stored object", async () => {
    getMockDb().delete.mockImplementation(() =>
      chainable([
        {
          id: EVIDENCE_ID,
          storagePath: `${ORG_ID}/dd/${SESSION_ID}/x.pdf`,
          sha256: "a".repeat(64),
        },
      ]),
    );
    const res = await remove();
    expect(res.status).toBe(200);
    expect(deleteMock).toHaveBeenCalledWith(`${ORG_ID}/dd/${SESSION_ID}/x.pdf`);
  });

  it("does not touch storage for a legacy metadata-only row", async () => {
    getMockDb().delete.mockImplementation(() =>
      chainable([{ id: EVIDENCE_ID, storagePath: "dd/x", sha256: null }]),
    );
    expect((await remove()).status).toBe(200);
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it("answers 404 for evidence of another session", async () => {
    getMockDb().delete.mockImplementation(() => chainable([]));
    expect((await remove()).status).toBe(404);
  });

  it("answers 422 for a malformed id and passes a token refusal through", async () => {
    expect((await remove("x")).status).toBe(422);
    validateDdTokenMock.mockResolvedValue(
      Response.json({ error: "Token revoked" }, { status: 403 }),
    );
    expect((await remove()).status).toBe(403);
  });
});

describe("GET /portal/dd/:token/pdf", () => {
  async function pdf(query = "") {
    const { GET } = await import("@/app/api/v1/portal/dd/[token]/pdf/route");
    return (await GET(
      makeRequest(`http://localhost/api/v1/portal/dd/${TOKEN}/pdf${query}`),
      { params: makeParams({ token: TOKEN }) },
    )) as Response;
  }

  it("serves the supplier's PDF for a submitted session", async () => {
    validateDdTokenMock.mockResolvedValue({
      session: { ...SESSION, status: "submitted", submittedAt: new Date() },
      orgId: ORG_ID,
    });
    queueSelects([
      [{ name: "Q" }],
      [{ name: "Vendor" }],
      [{ name: "Org" }],
      [],
      [],
      [],
    ]);
    const res = await pdf();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(validateDdTokenMock).toHaveBeenCalledWith(TOKEN, expect.anything(), {
      allowSubmitted: true,
    });
  });

  it("rejects an unknown language and passes token refusals through", async () => {
    expect((await pdf("?lang=xx")).status).toBe(422);
    validateDdTokenMock.mockResolvedValue(
      Response.json({ error: "Invalid token" }, { status: 401 }),
    );
    expect((await pdf()).status).toBe(401);
  });
});

describe("GET /portal/dd/:token/summary", () => {
  it("returns the completion card for a submitted session", async () => {
    validateDdTokenMock.mockResolvedValue({
      session: { ...SESSION, status: "submitted", submittedAt: new Date() },
      orgId: ORG_ID,
    });
    queueSelects([
      [{ name: "Security questionnaire" }],
      [{ name: "Example Org" }],
      [{ name: "Example Hosting GmbH" }], // vendor (OP-491)
      [{ value: 3 }],
      [{ value: 12 }],
      [{ value: 11 }],
      [{ value: 2 }],
      [{ email: "buyer@example.com" }],
    ]);
    const { GET } =
      await import("@/app/api/v1/portal/dd/[token]/summary/route");
    const res = (await GET(
      makeRequest(`http://localhost/api/v1/portal/dd/${TOKEN}/summary`),
      { params: makeParams({ token: TOKEN }) },
    )) as Response;
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: Record<string, unknown> };
    expect(json.data).toMatchObject({
      templateName: "Security questionnaire",
      orgName: "Example Org",
      sectionCount: 3,
      totalQuestions: 12,
      answeredQuestions: 11,
      evidenceCount: 2,
      contactEmail: "buyer@example.com",
      // [OP-491] The vendor's name, not the invited contact's.
      vendorName: "Example Hosting GmbH",
      contactName: "Supplier contact",
    });
  });
});
