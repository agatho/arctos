// [OP-498] Real route-chain test for the audit checklist workflow under
// grc_app: import from a framework catalog, add an item by hand, evaluate it
// with evidence, raise a finding from it.
//
// THE DEFECT. The execution page imported framework items by posting
// `{ question, reference }` to POST .../checklists, which expects
// `{ name, sourceType }`; every request was refused with 422 and the page
// reported "0 items imported". There was no way to add a single item, an
// evidence id of any tenant was stored on an item unchecked, and a finding
// could be linked to another organisation's risk.
//
// WHAT THIS TEST PROVES, through the real routes:
//   * the import contract is validated (body shape, one selection mode,
//     catalog available to the org);
//   * an import creates one checklist linked to the catalog, items linked to
//     their entries, texts in the chosen language, counts maintained;
//   * a re-import adds nothing and reports the skipped entries;
//   * org B neither sees org A's catalog activation nor reaches A's audit or
//     checklist (RLS + org filter);
//   * add item → evaluate with evidence → create finding works, and foreign
//     evidence and foreign risks are refused.
//
// Runs under APP_DATABASE_URL (grc_app, RLS live) — see vitest.rls.config.ts.

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import postgres from "postgres";

import {
  db,
  requestClient,
  requestDbStorage,
  baseDb,
  type RequestDbStore,
} from "@grc/db";

const h = vi.hoisted(() => ({
  sessionUserId: "",
  sessionEmail: "" as string | null,
  sessionName: "" as string | null,
  currentOrgId: "" as string | null,
  roles: [] as Array<{ orgId: string; role: string }>,
  afterCbs: [] as Array<() => unknown | Promise<unknown>>,
}));

vi.mock("@/auth", () => ({
  auth: async () =>
    h.sessionUserId
      ? {
          user: {
            id: h.sessionUserId,
            email: h.sessionEmail,
            name: h.sessionName,
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

vi.mock("next/server", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      h.afterCbs.push(fn);
    },
  };
});

const SU_URL = process.env.DATABASE_URL!; // [OP-170] setup-require-roles.ts enforces it
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
const SOURCE = `op498_test_${suffix}`;

interface Party {
  orgId: string;
  userId: string;
  email: string;
  auditId: string;
}
const A: Party = { orgId: "", userId: "", email: "", auditId: "" };
const B: Party = { orgId: "", userId: "", email: "", auditId: "" };
let secondAuditA = "";
let catalogId = "";
const entry: Record<string, string> = {};
let evidenceA = "";
let evidenceB = "";
let riskA = "";
let riskB = "";

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

async function drainAfterCallbacks(): Promise<void> {
  const cbs = h.afterCbs.splice(0);
  for (const cb of cbs) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
}

function actAs(p: Party): void {
  h.sessionUserId = p.userId;
  h.sessionEmail = p.email;
  h.sessionName = "OP498 Auditor";
  h.currentOrgId = p.orgId;
  h.roles = [{ orgId: p.orgId, role: "auditor" }];
}

async function one<T>(sqlText: string): Promise<T> {
  const rows = await suClient.unsafe<T[]>(sqlText);
  return rows[0]!;
}

async function setupParty(p: Party, tag: string): Promise<void> {
  p.orgId = (
    await one<{ id: string }>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP498 ${tag} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    )
  ).id;
  p.email = `op498-${tag}-${suffix}@test.dev`;
  p.userId = (
    await one<{ id: string }>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('${p.email}', 'OP498 ${tag}', 'x') RETURNING id`,
    )
  ).id;
  await suClient.unsafe(`
    INSERT INTO user_organization_role (user_id, org_id, role)
    VALUES ('${p.userId}', '${p.orgId}', 'auditor');
    INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
    VALUES ('${p.orgId}', 'audit', 'enabled', true);`);
  p.auditId = (
    await one<{ id: string }>(
      `INSERT INTO audit (org_id, title) VALUES ('${p.orgId}', 'OP498 audit ${tag}') RETURNING id`,
    )
  ).id;
}

type Json = Record<string, unknown>;

async function call(
  method: "GET" | "POST" | "PUT",
  modulePath: string,
  url: string,
  params: Record<string, string>,
  body?: unknown,
  rawBody?: string,
): Promise<{ status: number; json: Json }> {
  const mod = (await import(modulePath)) as Record<
    string,
    (req: Request, ctx?: unknown) => Promise<Response>
  >;
  const req = new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body:
      method === "GET" ? undefined : (rawBody ?? JSON.stringify(body ?? {})),
  });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(req, { params: Promise.resolve(params) }),
  )) as Response;
  const json = (await res.json()) as Json;
  await drainAfterCallbacks();
  return { status: res.status, json };
}

const BASE = "http://localhost/api/v1/audit-mgmt/audits";
const IMPORT = "@/app/api/v1/audit-mgmt/audits/[id]/checklists/import/route";
const ITEMS =
  "@/app/api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items/route";
const ITEM =
  "@/app/api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items/[itemId]/route";
const FINDING =
  "@/app/api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items/[itemId]/create-finding/route";

function importAs(p: Party, body: unknown, auditId = p.auditId) {
  actAs(p);
  return call(
    "POST",
    IMPORT,
    `${BASE}/${auditId}/checklists/import`,
    { id: auditId },
    body,
  );
}

describe("OP-498 audit checklist import and workflow under grc_app", () => {
  beforeAll(async () => {
    await suClient.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
      -- Same restore as the other files in this directory: the blanket GRANT
      -- above would otherwise lift the deny-all on the Auth.js token tables
      -- (0392) and the materialized views (0393).
      REVOKE ALL ON public.session, public.account, public.verification_token
        FROM grc_app;
      DO $revoke_mv$ DECLARE r record; BEGIN
        FOR r IN SELECT c.relname FROM pg_class c
                   JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relkind = 'm' LOOP
          EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', r.relname);
        END LOOP;
      END $revoke_mv$;
    `);
    await suClient.unsafe(`
      INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order)
      VALUES ('audit', 'Audit', 'Audit', 5) ON CONFLICT DO NOTHING`);

    await setupParty(A, "a");
    await setupParty(B, "b");
    secondAuditA = (
      await one<{ id: string }>(
        `INSERT INTO audit (org_id, title) VALUES ('${A.orgId}', 'OP498 second audit') RETURNING id`,
      )
    ).id;

    // A small catalog with two sections: S1 holds R1 and R2, S2 holds R3
    // (flagged for CIS implementation group 1).
    catalogId = (
      await one<{ id: string }>(
        `INSERT INTO catalog (name, catalog_type, scope, source, version, language)
         VALUES ('OP498 Test Framework', 'control', 'platform', '${SOURCE}', '1', 'de')
         RETURNING id`,
      )
    ).id;
    const add = async (
      key: string,
      code: string,
      name: string,
      nameDe: string,
      parent: string | null,
      sort: number,
      metadata = "null",
    ) => {
      entry[key] = (
        await one<{ id: string }>(
          `INSERT INTO catalog_entry (catalog_id, parent_entry_id, code, name, name_de,
                                      description, description_de, level, sort_order, metadata)
           VALUES ('${catalogId}', ${parent ? `'${parent}'` : "NULL"}, '${code}',
                   '${name}', '${nameDe}', '${name} (description)', '${nameDe} (Beschreibung)',
                   ${parent ? 1 : 0}, ${sort}, ${metadata}::jsonb)
           RETURNING id`,
        )
      ).id;
    };
    await add("S1", "T.1", "Access control", "Zugriffssteuerung", null, 10);
    await add(
      "R1",
      "T.1.1",
      "Access policy",
      "Zugriffsrichtlinie",
      entry.S1!,
      11,
    );
    await add(
      "R2",
      "T.1.2",
      "Access review",
      "Überprüfung der Zugriffe",
      entry.S1!,
      12,
    );
    await add("S2", "T.2", "Operations", "Betrieb", null, 20);
    await add(
      "R3",
      "T.2.1",
      "Backups",
      "Datensicherung",
      entry.S2!,
      21,
      `'{"ig1": true}'`,
    );
    // Activated for org A only.
    await suClient.unsafe(`
      INSERT INTO org_active_catalog (org_id, catalog_type, catalog_id)
      VALUES ('${A.orgId}', 'control', '${catalogId}')`);

    evidenceA = (
      await one<{ id: string }>(
        `INSERT INTO evidence (org_id, entity_type, entity_id, file_name, file_path, uploaded_by)
         VALUES ('${A.orgId}', 'audit', '${A.auditId}', 'policy-a.pdf', 'dms://a', '${A.userId}')
         RETURNING id`,
      )
    ).id;
    evidenceB = (
      await one<{ id: string }>(
        `INSERT INTO evidence (org_id, entity_type, entity_id, file_name, file_path, uploaded_by)
         VALUES ('${B.orgId}', 'audit', '${B.auditId}', 'policy-b.pdf', 'dms://b', '${B.userId}')
         RETURNING id`,
      )
    ).id;
    riskA = (
      await one<{ id: string }>(
        `INSERT INTO risk (org_id, title, risk_category, risk_source)
         VALUES ('${A.orgId}', 'OP498 risk A', 'operational', 'erm') RETURNING id`,
      )
    ).id;
    riskB = (
      await one<{ id: string }>(
        `INSERT INTO risk (org_id, title, risk_category, risk_source)
         VALUES ('${B.orgId}', 'OP498 risk B', 'operational', 'erm') RETURNING id`,
      )
    ).id;
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const p of [A, B]) {
      if (!p.orgId) continue;
      await suClient.unsafe(`
        DELETE FROM finding WHERE org_id = '${p.orgId}';
        DELETE FROM work_item WHERE org_id = '${p.orgId}';
        DELETE FROM audit_checklist_item WHERE org_id = '${p.orgId}';
        DELETE FROM audit_checklist WHERE org_id = '${p.orgId}';
        DELETE FROM evidence WHERE org_id = '${p.orgId}';
        DELETE FROM risk WHERE org_id = '${p.orgId}';
        DELETE FROM audit WHERE org_id = '${p.orgId}';
        DELETE FROM org_active_catalog WHERE org_id = '${p.orgId}';
        DELETE FROM module_config WHERE org_id = '${p.orgId}';
        DELETE FROM user_organization_role WHERE org_id = '${p.orgId}';
        DELETE FROM audit_log WHERE org_id = '${p.orgId}';
        DELETE FROM organization WHERE id = '${p.orgId}';`);
      if (p.userId)
        await suClient.unsafe(`DELETE FROM "user" WHERE id = '${p.userId}'`);
    }
    if (catalogId)
      await suClient.unsafe(`DELETE FROM catalog WHERE id = '${catalogId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("validates the import contract", async () => {
    const badBodies: unknown[] = [
      {},
      { catalogId, language: "fr" },
      {
        catalogId,
        language: "de",
        entryIds: [entry.R1],
        sectionIds: [entry.S1],
      },
      // the body the page used to send
      { question: "legacy body", reference: "A.5.1" },
      { catalogId, language: "de", question: "unknown key" },
      {
        catalogId,
        language: "de",
        entryIds: Array.from({ length: 101 }, () => entry.R1),
      },
    ];
    for (const body of badBodies) {
      const r = await importAs(A, body);
      expect(r.status, JSON.stringify(r.json)).toBe(422);
    }

    actAs(A);
    const notJson = await call(
      "POST",
      IMPORT,
      `${BASE}/${A.auditId}/checklists/import`,
      { id: A.auditId },
      undefined,
      "{not json",
    );
    expect(notJson.status).toBe(400);

    // A section is not a requirement, a requirement is not a section.
    const wrongKind = await importAs(A, {
      catalogId,
      language: "de",
      entryIds: [entry.S1],
    });
    expect(wrongKind.status).toBe(422);
    expect(wrongKind.json.unknownEntryIds).toEqual([entry.S1]);
    const wrongSection = await importAs(A, {
      catalogId,
      language: "de",
      sectionIds: [entry.R1],
    });
    expect(wrongSection.status).toBe(422);
  });

  it("imports the whole catalog with the entry linked and the texts in the chosen language", async () => {
    actAs(A);
    const listed = await call(
      "GET",
      IMPORT,
      `${BASE}/${A.auditId}/checklists/import`,
      { id: A.auditId },
    );
    expect(listed.status).toBe(200);
    const catalogs = (listed.json.data as { catalogs: Json[] }).catalogs;
    expect(catalogs.find((c) => c.id === catalogId)?.kind).toBe("active");

    const res = await importAs(A, { catalogId, language: "de" });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const data = res.json.data as {
      checklist: Json;
      created: number;
      skipped: number;
      checklistCreated: boolean;
    };
    expect(data.created).toBe(3);
    expect(data.skipped).toBe(0);
    expect(data.checklist.sourceCatalogId).toBe(catalogId);
    expect(data.checklist.totalItems).toBe(3);
    expect(data.checklist.sourceType).toBe("template");

    const items = await suClient.unsafe<
      {
        question: string;
        catalog_entry_id: string;
        criterion_reference: string;
        expected_evidence: string;
      }[]
    >(
      `SELECT question, catalog_entry_id, criterion_reference, expected_evidence
       FROM audit_checklist_item WHERE checklist_id = '${data.checklist.id as string}'
       ORDER BY sort_order`,
    );
    expect(items.map((i) => i.question)).toEqual([
      "T.1.1 — Zugriffsrichtlinie",
      "T.1.2 — Überprüfung der Zugriffe",
      "T.2.1 — Datensicherung",
    ]);
    expect(items.map((i) => i.catalog_entry_id)).toEqual([
      entry.R1,
      entry.R2,
      entry.R3,
    ]);
    expect(items[0]!.criterion_reference).toBe("T.1.1");
    expect(items[0]!.expected_evidence).toBe(
      "Zugriffsrichtlinie (Beschreibung)",
    );

    // The entry listing marks what the checklist already holds.
    const entries = await call(
      "GET",
      IMPORT,
      `${BASE}/${A.auditId}/checklists/import?catalogId=${catalogId}&language=en`,
      { id: A.auditId },
    );
    expect(entries.status).toBe(200);
    const ed = entries.json.data as {
      entries: Array<{ id: string; title: string; isSection: boolean }>;
      importedEntryIds: string[];
      checklistId: string;
    };
    expect(ed.checklistId).toBe(data.checklist.id);
    expect(ed.entries.find((e) => e.id === entry.S1)?.isSection).toBe(true);
    expect(ed.entries.find((e) => e.id === entry.R1)?.title).toBe(
      "Access policy",
    );
    expect([...ed.importedEntryIds].sort()).toEqual(
      [entry.R1, entry.R2, entry.R3].sort(),
    );
  });

  it("skips what is already there on re-import", async () => {
    const again = await importAs(A, { catalogId, language: "de" });
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    const data = again.json.data as {
      checklist: Json;
      created: number;
      skipped: number;
    };
    expect(data.created).toBe(0);
    expect(data.skipped).toBe(3);
    expect(data.checklist.totalItems).toBe(3);

    const [{ n }] = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM audit_checklist WHERE audit_id = '${A.auditId}'`,
    );
    expect(n).toBe(1);
  });

  it("imports sections or an implementation group in English into another audit", async () => {
    const bySection = await importAs(
      A,
      { catalogId, language: "en", sectionIds: [entry.S1] },
      secondAuditA,
    );
    expect(bySection.status, JSON.stringify(bySection.json)).toBe(201);
    const cl = (bySection.json.data as { checklist: Json }).checklist;
    expect((bySection.json.data as { created: number }).created).toBe(2);

    const byGroup = await importAs(
      A,
      { catalogId, language: "en", implementationGroup: "ig1" },
      secondAuditA,
    );
    expect(byGroup.status).toBe(200);
    expect((byGroup.json.data as { created: number }).created).toBe(1);

    const questions = await suClient.unsafe<{ question: string }[]>(
      `SELECT question FROM audit_checklist_item
       WHERE checklist_id = '${cl.id as string}' ORDER BY sort_order`,
    );
    expect(questions.map((q) => q.question)).toEqual([
      "T.1.1 — Access policy",
      "T.1.2 — Access review",
      "T.2.1 — Backups",
    ]);
  });

  it("keeps org B out: no catalog activation, no access to A's audit or checklist", async () => {
    actAs(B);
    const listed = await call(
      "GET",
      IMPORT,
      `${BASE}/${B.auditId}/checklists/import`,
      { id: B.auditId },
    );
    expect(listed.status).toBe(200);
    const catalogs = (listed.json.data as { catalogs: Json[] }).catalogs;
    expect(catalogs.some((c) => c.id === catalogId)).toBe(false);

    const own = await importAs(B, { catalogId, language: "de" });
    expect(own.status).toBe(422);

    const intoA = await importAs(B, { catalogId, language: "de" }, A.auditId);
    expect(intoA.status).toBe(404);

    const [clA] = await suClient.unsafe<{ id: string }[]>(
      `SELECT id FROM audit_checklist WHERE audit_id = '${A.auditId}'`,
    );
    actAs(B);
    const readA = await call(
      "GET",
      ITEMS,
      `${BASE}/${A.auditId}/checklists/${clA!.id}/items`,
      { id: A.auditId, checklistId: clA!.id },
    );
    expect(readA.status).toBe(404);
    const writeA = await call(
      "POST",
      ITEMS,
      `${BASE}/${A.auditId}/checklists/${clA!.id}/items`,
      { id: A.auditId, checklistId: clA!.id },
      { question: "Injected by B" },
    );
    expect(writeA.status).toBe(404);

    // Under grc_app with B's org context, none of A's rows are visible.
    const appUrl = process.env.APP_DATABASE_URL!;
    const app = postgres(appUrl, { max: 1 });
    try {
      const rows = await app.begin(async (tx) => {
        await tx`SELECT set_config('app.current_org_id', ${B.orgId}, true)`;
        return tx<{ n: number }[]>`
          SELECT count(*)::int AS n FROM audit_checklist_item
          WHERE checklist_id = ${clA!.id}`;
      });
      expect(rows[0]!.n).toBe(0);
    } finally {
      await app.end();
    }
  });

  it("adds an item by hand, evaluates it with evidence and raises a finding", async () => {
    const [cl] = await suClient.unsafe<{ id: string }[]>(
      `SELECT id FROM audit_checklist WHERE audit_id = '${A.auditId}'`,
    );
    const checklistId = cl!.id;
    const params = { id: A.auditId, checklistId };
    actAs(A);

    const invalid = await call(
      "POST",
      ITEMS,
      `${BASE}/${A.auditId}/checklists/${checklistId}/items`,
      params,
      { question: "   " },
    );
    expect(invalid.status).toBe(422);

    const added = await call(
      "POST",
      ITEMS,
      `${BASE}/${A.auditId}/checklists/${checklistId}/items`,
      params,
      {
        question: "Werden Notfallübungen protokolliert?",
        expectedEvidence: "Übungsprotokoll",
        criterionReference: "ISO 22301 8.5",
      },
    );
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    const item = added.json.data as Json;
    expect(item.sortOrder).toBe(4);
    expect(item.catalogEntryId).toBeNull();

    const itemParams = { ...params, itemId: item.id as string };
    const itemUrl = `${BASE}/${A.auditId}/checklists/${checklistId}/items/${item.id as string}`;

    const foreignEvidence = await call("PUT", ITEM, itemUrl, itemParams, {
      result: "minor_nonconformity",
      evidenceIds: [evidenceB],
    });
    expect(foreignEvidence.status).toBe(422);
    expect(foreignEvidence.json.unknownEvidenceIds).toEqual([evidenceB]);

    const evaluated = await call("PUT", ITEM, itemUrl, itemParams, {
      result: "minor_nonconformity",
      notes: "Protokolle fehlen für Q2.",
      evidenceIds: [evidenceA],
    });
    expect(evaluated.status, JSON.stringify(evaluated.json)).toBe(200);
    expect((evaluated.json.data as Json).result).toBe("minor_nonconformity");
    expect((evaluated.json.data as Json).evidenceIds).toEqual([evidenceA]);

    const observation = await call("PUT", ITEM, itemUrl, itemParams, {
      result: "observation",
      evidenceIds: [evidenceA],
    });
    expect(observation.status).toBe(200);

    const [counts] = await suClient.unsafe<
      { total_items: number; completed_items: number }[]
    >(
      `SELECT total_items, completed_items FROM audit_checklist WHERE id = '${checklistId}'`,
    );
    expect(counts).toEqual({ total_items: 4, completed_items: 1 });

    const findingUrl = `${itemUrl}/create-finding`;
    const foreignRisk = await call("POST", FINDING, findingUrl, itemParams, {
      title: "Notfallübungen nicht protokolliert",
      severity: "observation",
      riskId: riskB,
    });
    expect(foreignRisk.status).toBe(422);

    const finding = await call("POST", FINDING, findingUrl, itemParams, {
      title: "Notfallübungen nicht protokolliert",
      severity: "observation",
      riskId: riskA,
    });
    expect(finding.status, JSON.stringify(finding.json)).toBe(201);
    const f = finding.json.data as Json;
    expect(f.auditId).toBe(A.auditId);
    expect(f.riskId).toBe(riskA);
    expect(f.source).toBe("audit");
    expect(String(f.elementId)).toMatch(/^FND/);
  });
});
