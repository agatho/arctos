// [OP-475] The reviewer side of a due-diligence session:
//   POST /api/v1/dd-sessions/:id/accept
//   GET  /api/v1/dd-sessions/:id/export-pdf
//   GET  /api/v1/dd-sessions/:id/evidence/:evidenceId

import { describe, it, expect, beforeEach, vi } from "vitest";
import { chainable, getMockDb, resetMockDb } from "./helpers/db-proxy";
import { makeParams, makeRequest } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();
const logExportMock = vi.fn();
const storageGetMock = vi.fn();

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("./helpers/db-proxy");
  return dbMockFactory();
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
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
    PaginationError: class PaginationError extends Error {},
  };
});

vi.mock("@/lib/export-audit", () => ({
  get logExportOrThrow() {
    return logExportMock;
  },
  clientIpForAudit: () => null,
}));

vi.mock("@grc/shared/lib/file-storage", () => {
  class FileNotFoundInStorageError extends Error {}
  class CrossTenantStorageKeyError extends Error {}
  return {
    FileNotFoundInStorageError,
    CrossTenantStorageKeyError,
    getFileStorage: () => ({}),
    orgScopedStorage: () => ({
      get: (key: string) => storageGetMock(key),
      put: vi.fn(),
      delete: vi.fn(),
      exists: vi.fn(),
    }),
  };
});

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const EVIDENCE_ID = "44444444-4444-4444-8444-444444444444";
const DD_ID = "55555555-5555-4555-8555-555555555555";
const AUTH = {
  session: { user: { id: USER_ID, email: "r@example.com" } },
  orgId: ORG_ID,
  userId: USER_ID,
};

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    orgId: ORG_ID,
    vendorId: "v-1",
    templateId: "t-1",
    dueDiligenceId: DD_ID,
    status: "submitted",
    language: "en",
    submittedAt: new Date("2026-10-01T00:00:00Z"),
    acceptedAt: null,
    acceptedBy: null,
    acceptanceComment: null,
    supplierName: "Supplier contact",
    ...overrides,
  };
}

function setFindFirst(row: unknown) {
  const db = getMockDb();
  db.query = {
    ddSession: {
      findFirst: vi.fn().mockResolvedValue(row),
      findMany: vi.fn(),
    },
  } as never;
}

/** Each select() call answers the next queued result. */
function queueSelects(results: unknown[][]) {
  let i = 0;
  getMockDb().select.mockImplementation(() => chainable(results[i++] ?? []));
}

beforeEach(() => {
  resetMockDb();
  vi.clearAllMocks();
  withAuthMock.mockResolvedValue(AUTH);
  requireModuleMock.mockResolvedValue(null);
  logExportMock.mockResolvedValue(undefined);
});

// ── accept ──────────────────────────────────────────────────────

async function accept(body?: unknown, id = SESSION_ID) {
  const { POST } = await import("@/app/api/v1/dd-sessions/[id]/accept/route");
  return (await POST(
    makeRequest(`http://localhost/api/v1/dd-sessions/${id}/accept`, {
      method: "POST",
      body,
    }),
    { params: makeParams({ id }) },
  )) as Response;
}

describe("POST /dd-sessions/:id/accept", () => {
  it("records the acceptance and closes the linked due-diligence record", async () => {
    setFindFirst(session());
    const updates: unknown[] = [];
    const db = getMockDb();
    db.update.mockImplementation(() => {
      const chain = chainable([
        { ...session(), acceptedAt: new Date(), acceptedBy: USER_ID },
      ]);
      (chain.set as ReturnType<typeof vi.fn>).mockImplementation((v) => {
        updates.push(v);
        return chain;
      });
      return chain;
    });

    const res = await accept({ comment: "Looks complete" });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { acceptedBy: string } };
    expect(json.data.acceptedBy).toBe(USER_ID);
    expect(updates).toHaveLength(3);
    expect(updates[0]).toMatchObject({
      acceptedBy: USER_ID,
      acceptanceComment: "Looks complete",
    });
    expect(updates[1]).toMatchObject({
      status: "completed",
      reviewedBy: USER_ID,
    });
  });

  // [OP-491] The vendor overview showed no last assessment after acceptance.
  it.each([
    ["critical", 1],
    ["standard", 2],
    ["low_risk", 3],
  ])(
    "records the assessment on a %s vendor, next one in %i year(s)",
    async (tier, years) => {
      setFindFirst(session());
      queueSelects([[{ tier }]]);
      const updates: Array<Record<string, unknown>> = [];
      getMockDb().update.mockImplementation(() => {
        const chain = chainable([
          { ...session(), acceptedAt: new Date(), acceptedBy: USER_ID },
        ]);
        (chain.set as ReturnType<typeof vi.fn>).mockImplementation((v) => {
          updates.push(v as Record<string, unknown>);
          return chain;
        });
        return chain;
      });

      expect((await accept()).status).toBe(200);
      const vendorUpdate = updates[updates.length - 1]!;
      const today = new Date().toISOString().slice(0, 10);
      expect(vendorUpdate.lastAssessmentDate).toBe(today);
      expect(vendorUpdate.updatedBy).toBe(USER_ID);
      const next = String(vendorUpdate.nextAssessmentDate);
      expect(Number(next.slice(0, 4)) - Number(today.slice(0, 4))).toBe(years);
    },
  );

  it("does not touch the vendor when the acceptance lost the race", async () => {
    setFindFirst(session());
    getMockDb().update.mockImplementation(() => chainable([]));
    expect((await accept()).status).toBe(409);
    expect(getMockDb().update).toHaveBeenCalledTimes(1);
  });

  it("accepts an empty POST body", async () => {
    setFindFirst(session({ dueDiligenceId: null }));
    getMockDb().update.mockImplementation(() =>
      chainable([{ ...session(), acceptedAt: new Date() }]),
    );
    const res = await accept();
    expect(res.status).toBe(200);
  });

  it("refuses a session that is not submitted with 409", async () => {
    setFindFirst(session({ status: "in_progress", submittedAt: null }));
    const res = await accept();
    expect(res.status).toBe(409);
    expect(getMockDb().update).not.toHaveBeenCalled();
  });

  it("refuses a second acceptance with 409", async () => {
    setFindFirst(session({ acceptedAt: new Date() }));
    const res = await accept();
    expect(res.status).toBe(409);
  });

  it("answers 409 when a concurrent accept won the conditional update", async () => {
    setFindFirst(session());
    getMockDb().update.mockImplementation(() => chainable([]));
    const res = await accept();
    expect(res.status).toBe(409);
  });

  it("validates the body (422)", async () => {
    setFindFirst(session());
    expect((await accept({ comment: "x".repeat(2001) })).status).toBe(422);
    expect((await accept("{not json")).status).toBe(422);
  });

  it("answers 404 for an unknown session and 422 for a malformed id", async () => {
    setFindFirst(undefined);
    expect((await accept()).status).toBe(404);
    expect((await accept(undefined, "not-a-uuid")).status).toBe(422);
  });

  it("passes the role refusal and the module guard through", async () => {
    withAuthMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await accept()).status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "vendor_manager",
    );
    requireModuleMock.mockResolvedValueOnce(
      new Response(null, { status: 404 }),
    );
    expect((await accept()).status).toBe(404);
  });
});

// ── export-pdf ──────────────────────────────────────────────────

async function exportPdf(query = "", id = SESSION_ID) {
  const { GET } =
    await import("@/app/api/v1/dd-sessions/[id]/export-pdf/route");
  return (await GET(
    makeRequest(`http://localhost/api/v1/dd-sessions/${id}/export-pdf${query}`),
    { params: makeParams({ id }) },
  )) as Response;
}

describe("GET /dd-sessions/:id/export-pdf", () => {
  it("renders a real PDF and records the export first", async () => {
    setFindFirst(session());
    queueSelects([
      [{ name: "Security questionnaire" }], // template
      [{ name: "Acme Hosting" }], // vendor
      [{ name: "Example Org" }], // organization
      [{ id: "s-1", titleDe: "Zugang", titleEn: "Access", sortOrder: 0 }],
      [
        {
          id: "q-1",
          sectionId: "s-1",
          questionType: "yes_no",
          questionDe: "MFA?",
          questionEn: "MFA in place?",
          options: [],
          maxScore: 10,
        },
      ],
      [{ questionId: "q-1", answerBoolean: true, score: 10 }],
      [],
    ]);

    const res = await exportPdf("?lang=en");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    expect(logExportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        exportType: "pdf_report",
        entityType: "dd_session",
        orgId: ORG_ID,
      }),
    );
  });

  it("rejects an unknown language with 422", async () => {
    setFindFirst(session());
    expect((await exportPdf("?lang=fr")).status).toBe(422);
  });

  it("answers 404 for a session of another org", async () => {
    setFindFirst(undefined);
    expect((await exportPdf()).status).toBe(404);
    expect(logExportMock).not.toHaveBeenCalled();
  });

  it("passes the module guard through", async () => {
    requireModuleMock.mockResolvedValueOnce(
      new Response(null, { status: 404 }),
    );
    expect((await exportPdf()).status).toBe(404);
  });
});

// ── evidence download ───────────────────────────────────────────

async function download(evidenceId = EVIDENCE_ID) {
  const { GET } =
    await import("@/app/api/v1/dd-sessions/[id]/evidence/[evidenceId]/route");
  return (await GET(
    makeRequest(
      `http://localhost/api/v1/dd-sessions/${SESSION_ID}/evidence/${evidenceId}`,
    ),
    { params: makeParams({ id: SESSION_ID, evidenceId }) },
  )) as Response;
}

const EVIDENCE_ROW = {
  id: EVIDENCE_ID,
  sessionId: SESSION_ID,
  fileName: "iso cert.pdf",
  fileType: "application/pdf",
  fileSize: 4,
  storagePath: `${ORG_ID}/dd/${SESSION_ID}/abc.pdf`,
  sha256: "f".repeat(64),
  virusScanStatus: "clean",
};

describe("GET /dd-sessions/:id/evidence/:evidenceId", () => {
  it("streams the stored file as an attachment", async () => {
    queueSelects([[{ evidence: EVIDENCE_ROW }]]);
    storageGetMock.mockResolvedValue(Buffer.from("%PDF"));
    const res = await download();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-file-sha256")).toBe("f".repeat(64));
    expect(await res.text()).toBe("%PDF");
    expect(storageGetMock).toHaveBeenCalledWith(EVIDENCE_ROW.storagePath);
    expect(logExportMock).toHaveBeenCalledWith(
      expect.objectContaining({ exportType: "evidence_download" }),
    );
  });

  it("answers 404 when the evidence is not in this org's session", async () => {
    queueSelects([[]]);
    expect((await download()).status).toBe(404);
    expect(storageGetMock).not.toHaveBeenCalled();
  });

  it("answers 404 not_stored for a legacy metadata-only row", async () => {
    const { FileNotFoundInStorageError } =
      await import("@grc/shared/lib/file-storage");
    queueSelects([[{ evidence: { ...EVIDENCE_ROW, sha256: null } }]]);
    storageGetMock.mockRejectedValue(new FileNotFoundInStorageError("k"));
    const res = await download();
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("not_stored");
  });

  it("refuses a file flagged as infected", async () => {
    queueSelects([
      [{ evidence: { ...EVIDENCE_ROW, virusScanStatus: "infected" } }],
    ]);
    expect((await download()).status).toBe(409);
  });

  it("rejects a malformed evidence id with 422", async () => {
    expect((await download("nope")).status).toBe(422);
  });
});
