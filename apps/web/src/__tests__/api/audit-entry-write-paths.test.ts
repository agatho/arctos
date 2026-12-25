// [ARCTOS-FULL-2026-08-31 · OP-047] The four `audit_log` write paths without a test.
//
// What was. `E2E-TRIAGE-4.md` §9 found eight places that wrote to the audit
// trail directly with `tx.insert(auditLog)`. Migration
// `0407_audit_grants_and_migration_anchor.sql` revokes exactly this right from
// the runtime role `grc_app` (`GRANT SELECT`, then an explicit
// `REVOKE INSERT/UPDATE/DELETE`) and points to the SECURITY DEFINER function
// `write_audit_entry()`. The eight paths had been dead since 0407: they answered
// `42501 permission denied for table audit_log`, the call ended in a 500, and
// the events — who obtained a controlled copy, who erased under Art. 17
// GDPR, whether an integrity check passed, which bulk change to processes
// ran — were entirely missing from the trail. This was only measured when a
// skipped E2E file actually ran for the first time.
//
// Why this file is needed. After the repair, six write paths go through
// `writeAuditEntry()`. Two of them are pinned:
// `document-signature-requests.test.ts` (signature-provider) and
// `documents-upload-immutability.test.ts` (upload). The remaining **four** were
// covered by nobody:
//
//   * `lib/documents/controlled-copy.ts`  — every release from the DMS
//   * `documents/[id]/erase`              — the GDPR erasure with its justification
//   * `documents/[id]/verify-integrity`   — the result of the hash check
//   * `processes/bulk`                    — the bulk change
//
// `documents-controlled-copy.test.ts` covers the download's content, but mocks
// `drizzle-orm.sql` as `noop` and `recordControlledCopyDownload` away entirely
// — the audit write path is invisible there by construction. That is exactly
// how the defect could go unnoticed for eight months.
//
// What is checked here, and why in this form. The proof has to hit two things
// at once, because the defect arose from their interplay:
//
//   1. the row goes through `write_audit_entry(...)` — i.e. via the function
//      the runtime role has EXECUTE on, not via `INSERT INTO audit_log`;
//   2. it runs inside `withAuditContext`, because the BEFORE INSERT trigger
//      from `0401` reads `app.current_org_id` / `app.current_user_id` from
//      exactly this connection to set the chain and the scope.
//
// That is why the `drizzle-orm` mock here — unlike in
// `documents-controlled-copy.test.ts` — keeps its `sql` template: only then is
// the issued function call readable in the test at all.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";

// ── Recording of what happens on the transaction ───────────────────────────
/** Raw statements on the transaction — this is where `write_audit_entry` lands. */
const executed: Array<{ text: string; values: unknown[] }> = [];
/** Direct ORM inserts. Must ALWAYS stay empty for `audit_log` (0407). */
const inserted: Array<{ table: string; values: unknown }> = [];
const updated: Array<{ table: string; values: unknown }> = [];
const deleted: string[] = [];
/** The annotation `withAuditContext` was called with. */
const auditContextCalls: unknown[] = [];

function tableName(t: unknown): string {
  return (t as { __name?: string })?.__name ?? "unknown";
}

const tx = {
  select: () => ({
    from: () => ({ where: () => Promise.resolve([]) }),
  }),
  insert: (t: unknown) => ({
    values: (v: unknown) => {
      inserted.push({ table: tableName(t), values: v });
      return { returning: () => Promise.resolve([{ id: "row-1" }]) };
    },
  }),
  update: (t: unknown) => ({
    set: (v: unknown) => {
      updated.push({ table: tableName(t), values: v });
      return {
        where: () => Promise.resolve(undefined),
      };
    },
  }),
  delete: (t: unknown) => ({
    where: () => {
      deleted.push(tableName(t));
      return Promise.resolve(undefined);
    },
  }),
  execute: async (q: unknown) => {
    executed.push(q as { text: string; values: unknown[] });
    return [];
  },
};

/** The `write_audit_entry(...)` call, or `undefined`. */
function auditEntryCall(): { text: string; values: unknown[] } | undefined {
  return executed.find((q) => q?.text?.includes("write_audit_entry"));
}

/** All `write_audit_entry(...)` calls (bulk writes exactly one). */
function auditEntryCalls(): Array<{ text: string; values: unknown[] }> {
  return executed.filter((q) => q?.text?.includes("write_audit_entry"));
}

// ── Module boundaries ──────────────────────────────────────────────────────
const selectQueue: unknown[][] = [];

vi.mock("@grc/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => Promise.resolve(selectQueue.shift() ?? []),
      }),
    }),
  },
  document: { __name: "document" },
  documentFile: { __name: "document_file" },
  documentVersion: { __name: "document_version" },
  workItem: { __name: "work_item" },
  process: { __name: "process" },
  userOrganizationRole: { __name: "user_organization_role" },
  auditLog: { __name: "audit_log" },
}));

vi.mock("drizzle-orm", () => {
  const noop = () => ({}) as unknown;
  // The `sql` template is kept: otherwise the function call that 0407
  // prescribes cannot be told apart from an arbitrary `execute` in the
  // test — and the whole point of this file is to see it.
  const sqlTag = (strings: TemplateStringsArray, ...values: unknown[]) => ({
    text: Array.isArray(strings) ? strings.join("?") : String(strings),
    values,
  });
  return { eq: noop, and: noop, isNull: noop, inArray: noop, sql: sqlTag };
});

vi.mock("@grc/auth", () => ({
  requireModule: vi.fn(async () => undefined),
}));

const ctx = {
  session: {
    user: {
      id: "user-1",
      name: "Max Mustermann",
      email: "max@example.com",
      roles: [{ orgId: "org-1", role: "admin" }],
    },
  },
  orgId: "org-1",
  userId: "user-1",
};

vi.mock("@/lib/api", () => ({
  withAuth: vi.fn(async () => ctx),
  withAuditContext: vi.fn(
    async (
      _ctx: unknown,
      fn: (t: unknown) => Promise<unknown>,
      annotation?: unknown,
    ) => {
      auditContextCalls.push(annotation ?? null);
      return fn(tx);
    },
  ),
}));

const storageDelete = vi.fn(async () => undefined);
const storageGet = vi.fn(async () => Buffer.from("inhalt"));
vi.mock("@grc/shared/lib/file-storage", async () => {
  const actual = await vi.importActual<
    typeof import("@grc/shared/lib/file-storage")
  >("@grc/shared/lib/file-storage");
  return {
    ...actual,
    getFileStorage: () => ({
      put: vi.fn(),
      get: storageGet,
      delete: storageDelete,
      exists: vi.fn(),
    }),
  };
});

import { recordControlledCopyDownload } from "@/lib/documents/controlled-copy";
import { DELETE as ERASE } from "../../app/api/v1/documents/[id]/erase/route";
import { GET as VERIFY } from "../../app/api/v1/documents/[id]/verify-integrity/route";
import { POST as BULK } from "../../app/api/v1/processes/bulk/route";

beforeEach(() => {
  executed.length = 0;
  inserted.length = 0;
  updated.length = 0;
  deleted.length = 0;
  auditContextCalls.length = 0;
  selectQueue.length = 0;
  storageDelete.mockClear();
  storageGet.mockClear();
});

/**
 * The shared assertion of all four paths. It lives here once so that a new
 * write path can adopt it in a single line — and so that the two halves of
 * the finding are never again checked separately.
 */
function expectChainedAuditEntry(actionDetail: string): void {
  const call = auditEntryCall();
  expect(
    call,
    `The row must go through write_audit_entry(): the runtime role has only ` +
      `SELECT on audit_log (migration 0407). Executed instead: ` +
      JSON.stringify(executed.map((e) => e.text.slice(0, 60))),
  ).toBeDefined();
  expect(call!.values).toContain(actionDetail);
  // The second part of the finding: without `withAuditContext`,
  // `app.current_org_id`/`app.current_user_id` are missing on the connection,
  // and the chain trigger from 0401 does not set the scope and `previous_hash`.
  expect(
    auditContextCalls.length,
    "the write path must run inside withAuditContext",
  ).toBeGreaterThan(0);
  // And never again the direct path.
  expect(
    inserted.filter((i) => i.table === "audit_log"),
    "no direct INSERT INTO audit_log — exactly what broke the eight paths",
  ).toEqual([]);
}

// ───────────────────────────────────────────────────────────────────────────
describe("OP-047 · controlled-copy — every release from the DMS", () => {
  const info = {
    documentId: "doc-1",
    title: "IS-Richtlinie",
    fileName: "richtlinie.pdf",
    versionLabel: "2.0",
    sha256: "a".repeat(64),
    fileId: "file-1",
    documentStatus: "approved",
  };

  it("writes the stamped copy via write_audit_entry()", async () => {
    await recordControlledCopyDownload(ctx as never, {
      ...info,
      outcome: "watermarked",
    });
    expectChainedAuditEntry("controlled_copy_download");
  });

  // #S06-08: the uncontrolled retrieval is the forensically more valuable one.
  // Before the repair it was the only one that was NOT logged AT ALL — the
  // evidence situation was inverted.
  it("also writes the ?raw=1 retrieval — with its own actionDetail", async () => {
    await recordControlledCopyDownload(ctx as never, {
      ...info,
      outcome: "uncontrolled_raw",
    });
    expectChainedAuditEntry("uncontrolled_copy_download");
    const call = auditEntryCall()!;
    const metadata = call.values.find(
      (v): v is string => typeof v === "string" && v.startsWith("{"),
    );
    expect(JSON.parse(metadata!)).toMatchObject({
      outcome: "uncontrolled_raw",
      watermarked: false,
      served: true,
    });
  });

  // A refused release is an event, not a non-event: it must be in the trail
  // and carry `served: false`, otherwise a later analysis sees a gap instead
  // of a refusal.
  it("writes the refused release with served=false", async () => {
    await recordControlledCopyDownload(ctx as never, {
      ...info,
      outcome: "watermark_failed",
      failureReason: "encrypted",
    });
    expectChainedAuditEntry("controlled_copy_watermark_failed");
    const metadata = auditEntryCall()!.values.find(
      (v): v is string => typeof v === "string" && v.startsWith("{"),
    );
    expect(JSON.parse(metadata!)).toMatchObject({
      served: false,
      failureReason: "encrypted",
    });
  });
});

// ───────────────────────────────────────────────────────────────────────────
describe("OP-047 · DELETE /documents/:id/erase — Art. 17 GDPR", () => {
  function docRow(over: Record<string, unknown> = {}) {
    return {
      id: "doc-1",
      orgId: "org-1",
      title: "Bewerbungsunterlagen",
      category: "hr",
      status: "approved",
      currentVersion: 2,
      legalHold: false,
      filePath: "org-1/doc-1/v2.pdf",
      workItemId: null,
      deletedAt: null,
      ...over,
    };
  }

  async function callErase(reason: string) {
    return ERASE(
      new Request("http://localhost/api/v1/documents/doc-1/erase", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason }),
      }),
      { params: Promise.resolve({ id: "doc-1" }) },
    );
  }

  it("writes the erasure BEFORE the hard DELETE", async () => {
    selectQueue.push([docRow()]);
    selectQueue.push([{ filePath: "org-1/doc-1/v2.pdf" }]);

    const res = await callErase(
      "Betroffenenanfrage nach Art. 17 DSGVO, Ticket DSB-2026-114",
    );
    expect(res.status).toBe(200);
    expectChainedAuditEntry("gdpr_erasure");

    // The order is the point here: after the DELETE, the row whose erasure
    // is to be justified no longer exists.
    const auditIndex = executed.findIndex((e) =>
      e.text.includes("write_audit_entry"),
    );
    const purgeIndex = executed.findIndex((e) =>
      e.text.includes("app.dms_signature_purge"),
    );
    expect(auditIndex).toBeGreaterThanOrEqual(0);
    expect(purgeIndex).toBeGreaterThan(auditIndex);
    expect(deleted).toContain("document");
  });

  it("puts the reason and the file list into the row", async () => {
    selectQueue.push([docRow()]);
    selectQueue.push([
      { filePath: "org-1/doc-1/v1.pdf" },
      { filePath: "org-1/doc-1/v2.pdf" },
    ]);

    await callErase("Loeschersuchen der betroffenen Person vom 2026-08-30");

    const metadata = auditEntryCall()!.values.find(
      (v): v is string => typeof v === "string" && v.includes("erasedFiles"),
    );
    const parsed = JSON.parse(metadata!) as {
      reason: string;
      erasedFiles: string[];
    };
    expect(parsed.reason).toBe(
      "Loeschersuchen der betroffenen Person vom 2026-08-30",
    );
    expect(parsed.erasedFiles.sort()).toEqual([
      "org-1/doc-1/v1.pdf",
      "org-1/doc-1/v2.pdf",
    ]);
    // And the annotation goes along — `app.audit_reason` is the only
    // entry point for the justification (OP-124).
    expect(auditContextCalls[0]).toMatchObject({
      actionDetail: "gdpr_erasure",
    });
  });

  // The counter-check to the assertion: where nothing is erased, no erasure
  // may appear in the trail either. A guard that always writes proves nothing.
  it("writes NOTHING when a legal hold refuses the erasure", async () => {
    selectQueue.push([docRow({ legalHold: true })]);
    const res = await callErase("Versuch trotz laufendem Rechtsstreit");
    expect(res.status).toBe(422);
    expect(auditEntryCalls()).toEqual([]);
    expect(deleted).toEqual([]);
  });
});

// ───────────────────────────────────────────────────────────────────────────
describe("OP-047 · GET /documents/:id/verify-integrity", () => {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");

  function docRow(over: Record<string, unknown> = {}) {
    return {
      id: "doc-1",
      orgId: "org-1",
      title: "Verfahrensanweisung",
      fileName: "va.pdf",
      filePath: "org-1/doc-1/va.pdf",
      fileSha256: sha("inhalt"),
      deletedAt: null,
      ...over,
    };
  }

  async function callVerify() {
    return VERIFY(
      new Request(
        "http://localhost/api/v1/documents/doc-1/verify-integrity",
        {},
      ),
      { params: Promise.resolve({ id: "doc-1" }) },
    );
  }

  it("records the passed check", async () => {
    selectQueue.push([docRow()]);
    const res = await callVerify();
    expect(res.status).toBe(200);
    expect((await res.json()).data.valid).toBe(true);
    expectChainedAuditEntry("integrity_check_passed");
  });

  // The case the route exists for. If of all things the failed integrity
  // check does not land in the trail, the route is a display instrument
  // without evidential value.
  it("records the FAILED check with both hashes", async () => {
    selectQueue.push([docRow({ fileSha256: "b".repeat(64) })]);
    const res = await callVerify();
    expect((await res.json()).data.valid).toBe(false);
    expectChainedAuditEntry("integrity_check_failed");
    const metadata = auditEntryCall()!.values.find(
      (v): v is string => typeof v === "string" && v.includes("expectedSha256"),
    );
    expect(JSON.parse(metadata!)).toMatchObject({
      expectedSha256: "b".repeat(64),
      actualSha256: sha("inhalt"),
      valid: false,
      fileMissing: false,
    });
  });

  it("records the missing file as its own outcome", async () => {
    selectQueue.push([docRow()]);
    storageGet.mockRejectedValueOnce(new Error("ENOENT"));
    const res = await callVerify();
    expect((await res.json()).data.fileMissing).toBe(true);
    expectChainedAuditEntry("integrity_check_file_missing");
  });
});

// ───────────────────────────────────────────────────────────────────────────
describe("OP-047 · POST /processes/bulk — the bulk change", () => {
  const P1 = "11111111-1111-4111-8111-111111111111";
  const P2 = "22222222-2222-4222-8222-222222222222";

  function procRow(id: string, status = "draft") {
    return {
      id,
      status,
      processOwnerId: null,
      name: `Prozess ${id}`,
    };
  }

  async function callBulk(body: unknown) {
    return BULK(
      new Request("http://localhost/api/v1/processes/bulk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  }

  it("writes exactly ONE entry for the whole operation", async () => {
    selectQueue.push([procRow(P1), procRow(P2)]);
    const res = await callBulk({
      action: "change_department",
      processIds: [P1, P2],
      department: "Einkauf",
    });
    expect(res.status).toBe(200);
    // The assertion is "one", not "at least one": a bulk operation is one
    // transaction with one identifier, not n transactions. One entry per
    // row would flood the trail and lose the fact that they belong together.
    expect(auditEntryCalls()).toHaveLength(1);
    expectChainedAuditEntry("bulk_change_department");
  });

  it("counts successes and failures in the same row", async () => {
    // Only one of the two processes exists in this organisation.
    selectQueue.push([procRow(P1)]);
    const ids = [P1, P2];
    const res = await callBulk({
      action: "delete",
      processIds: ids,
    });
    const body = (await res.json()) as {
      data: { succeeded: number; failed: number };
    };
    expect(body.data).toMatchObject({ succeeded: 1, failed: 1 });

    const metadata = auditEntryCall()!.values.find(
      (v): v is string =>
        typeof v === "string" && v.includes("bulk_operation_id"),
    );
    const parsed = JSON.parse(metadata!) as {
      succeeded: number;
      failed: number;
      processIds: string[];
      bulk_operation_id: string;
    };
    // The row must carry the ACTUAL outcome. If it held the number of
    // requested rows instead of changed rows, the trail would claim a change
    // that never happened.
    expect(parsed.succeeded).toBe(1);
    expect(parsed.failed).toBe(1);
    expect(parsed.processIds).toEqual(ids);
    expect(parsed.bulk_operation_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("writes even when NO row could be changed", async () => {
    // No process found: the operation still happened and the attempt
    // belongs in the trail. A trail that knows only successes is worthless
    // as evidence.
    selectQueue.push([]);
    const res = await callBulk({
      action: "change_status",
      processIds: [P1],
      status: "published",
    });
    expect(res.status).toBe(200);
    expectChainedAuditEntry("bulk_change_status");
    const metadata = auditEntryCall()!.values.find(
      (v): v is string => typeof v === "string" && v.includes("succeeded"),
    );
    expect(JSON.parse(metadata!)).toMatchObject({ succeeded: 0, failed: 1 });
  });
});
