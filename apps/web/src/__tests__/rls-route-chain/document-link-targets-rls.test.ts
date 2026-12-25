// [OP-530] Real route-chain test, under the runtime role grc_app, for the
// document links tab.
//
// THE RULES.
//   A. GET /documents/link-targets searches the records of one type by title
//      or id, for the roles that may link documents. An auditor without
//      another linking role searches audit records only, and among findings
//      only those raised in an audit. Another organisation's records and
//      deleted records are never offered.
//   B. GET /documents/:id/entity-links returns each linked record's title and
//      whether the caller may remove the link -- the rule DELETE applies, so
//      an auditor sees "removable" on links to audit records only, and on a
//      finding only when it was raised in an audit.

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
            email: null,
            name: "OP530 User",
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

// Entity events race the connection release; every emitter is a no-op here.
vi.mock("@/lib/entity-events", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(actual).map((k) => [
      k,
      typeof actual[k] === "function" ? () => undefined : actual[k],
    ]),
  );
});

vi.mock("next/server", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      h.afterCbs.push(fn);
    },
  };
});

const SU_URL = process.env.DATABASE_URL!; // [OP-170] enforced by setup-require-roles.ts
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
let orgId = "";
let otherOrgId = "";
const users: Record<string, string> = {};
let documentId = "";
let auditId = "";
let checklistId = "";
let controlFinding = "";
let auditFinding = "";
let riskId = "";
let deletedRiskId = "";
const links: Record<string, string> = {};

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

async function drainAfterCallbacks(): Promise<void> {
  for (const cb of h.afterCbs.splice(0)) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
}

function as(key: string, ...roles: string[]) {
  h.sessionUserId = users[key]!;
  h.currentOrgId = orgId;
  h.roles = roles.map((role) => ({ orgId, role }));
}

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

const ROLE_OF: Record<string, string> = {
  auditor: "auditor",
  manager: "risk_manager",
  viewer: "viewer",
};

interface Target {
  id: string;
  title: string;
  auditTitle: string | null;
}

async function targets(
  entityType: string,
  search = "",
): Promise<{ status: number; data: Target[]; body: unknown }> {
  const { GET } = await import("@/app/api/v1/documents/link-targets/route");
  const qs = new URLSearchParams({ entityType, search });
  const res = await call(() =>
    GET(
      new Request(`http://localhost/api/v1/documents/link-targets?${qs}`, {
        method: "GET",
      }),
    ),
  );
  const body = (await res.json()) as { data?: Target[] };
  return { status: res.status, data: body.data ?? [], body };
}

interface LinkRow {
  id: string;
  entityTitle: string | null;
  removable: boolean;
}

async function listLinks(): Promise<LinkRow[]> {
  const { GET } =
    await import("@/app/api/v1/documents/[id]/entity-links/route");
  const res = await call(() =>
    GET(
      new Request(
        `http://localhost/api/v1/documents/${documentId}/entity-links`,
        { method: "GET" },
      ),
      { params: Promise.resolve({ id: documentId }) },
    ),
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { data: LinkRow[] }).data;
}

describe("OP-530 document link targets and removability under grc_app", () => {
  beforeAll(async () => {
    await suClient.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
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
      VALUES ('dms', 'DMS', 'DMS', 5), ('erm', 'ERM', 'ERM', 1),
             ('audit', 'Audit', 'Audit', 8)
      ON CONFLICT DO NOTHING`);

    const orgs = await suClient.unsafe<{ id: string; name: string }[]>(
      `INSERT INTO organization (name, type, country) VALUES
         ('OP530 Org ${suffix}', 'subsidiary', 'DEU'),
         ('OP530 Other ${suffix}', 'subsidiary', 'DEU')
       RETURNING id, name`,
    );
    orgId = orgs.find((o) => o.name.startsWith("OP530 Org"))!.id;
    otherOrgId = orgs.find((o) => o.name.startsWith("OP530 Other"))!.id;
    for (const key of Object.keys(ROLE_OF)) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op530-${key}-${suffix}@test.dev', 'OP530 ${key}', 'x') RETURNING id`,
      );
      users[key] = u!.id;
      await suClient.unsafe(
        `INSERT INTO user_organization_role (user_id, org_id, role)
         VALUES ('${u!.id}', '${orgId}', '${ROLE_OF[key]}')`,
      );
    }
    for (const org of [orgId, otherOrgId]) {
      await suClient.unsafe(`
        INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
          ('${org}', 'dms', 'enabled', true),
          ('${org}', 'erm', 'enabled', true),
          ('${org}', 'audit', 'enabled', true);`);
    }

    const [d] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO document (org_id, title) VALUES ('${orgId}', 'Audit report') RETURNING id`,
    );
    documentId = d!.id;
    const [a] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit (org_id, title) VALUES ('${orgId}', 'Network audit') RETURNING id`,
    );
    auditId = a!.id;
    const [c] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit_checklist (org_id, audit_id, name)
       VALUES ('${orgId}', '${auditId}', 'Firewall checklist') RETURNING id`,
    );
    checklistId = c!.id;
    const findings = await suClient.unsafe<{ id: string; title: string }[]>(`
      INSERT INTO finding (org_id, title, severity, status, source, audit_id) VALUES
        ('${orgId}', 'Firewall gap from a control test', 'minor_nonconformity', 'identified', 'control_test', NULL),
        ('${orgId}', 'Firewall gap from the audit', 'minor_nonconformity', 'identified', 'audit', '${auditId}')
      RETURNING id, title`);
    controlFinding = findings.find((f) => f.title.includes("control test"))!.id;
    auditFinding = findings.find((f) => f.title.includes("the audit"))!.id;
    const risks = await suClient.unsafe<{ id: string; title: string }[]>(`
      INSERT INTO risk (org_id, title, risk_category, risk_source, deleted_at) VALUES
        ('${orgId}', 'Firewall misconfiguration', 'operational', 'erm', NULL),
        ('${orgId}', 'Firewall retired', 'operational', 'erm', now()),
        ('${otherOrgId}', 'Firewall of the other organisation', 'operational', 'erm', NULL)
      RETURNING id, title`);
    riskId = risks.find((r) => r.title === "Firewall misconfiguration")!.id;
    deletedRiskId = risks.find((r) => r.title === "Firewall retired")!.id;

    const rows = await suClient.unsafe<{ id: string; key: string }[]>(`
      INSERT INTO document_entity_link (org_id, document_id, entity_type, entity_id, link_description) VALUES
        ('${orgId}', '${documentId}', 'risk', '${riskId}', 'risk'),
        ('${orgId}', '${documentId}', 'risk', '${deletedRiskId}', 'deletedRisk'),
        ('${orgId}', '${documentId}', 'audit', '${auditId}', 'audit'),
        ('${orgId}', '${documentId}', 'audit_checklist', '${checklistId}', 'checklist'),
        ('${orgId}', '${documentId}', 'finding', '${controlFinding}', 'controlFinding'),
        ('${orgId}', '${documentId}', 'finding', '${auditFinding}', 'auditFinding')
      RETURNING id, link_description AS key`);
    for (const r of rows) links[r.key] = r.id;
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    // The request connection is released fire-and-forget once a response
    // settles; give the last releases a moment before closing the pool, or
    // end() can wait on a release that started after it.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const org of [orgId, otherOrgId]) {
      if (!org) continue;
      for (const table of [
        "document_entity_link",
        "document",
        "finding",
        "audit_checklist",
        "audit",
        "risk",
        "work_item",
        "notification",
        "module_config",
        "user_organization_role",
        "audit_log",
        "access_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${org}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${org}'`);
    }
    for (const id of Object.values(users)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("searches records by title within the organisation, without deleted ones", async () => {
    as("manager", "risk_manager");
    const res = await targets("risk", "firewall");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.data.map((t) => t.title)).toEqual(["Firewall misconfiguration"]);
    expect(res.data[0]!.id).toBe(riskId);

    const byId = await targets("risk", riskId);
    expect(byId.data.map((t) => t.id)).toEqual([riskId]);

    const none = await targets("risk", "no such record");
    expect(none.status).toBe(200);
    expect(none.data).toEqual([]);

    // Wildcards in the search are literal characters.
    const wildcard = await targets("risk", "%");
    expect(wildcard.data).toEqual([]);
  });

  it("names the audit a checklist belongs to", async () => {
    as("manager", "risk_manager");
    const res = await targets("audit_checklist");
    expect(res.data).toEqual([
      {
        id: checklistId,
        title: "Firewall checklist",
        auditTitle: "Network audit",
      },
    ]);
  });

  it("offers the auditor audit records only, and audit findings only", async () => {
    as("auditor", "auditor");
    const risks = await targets("risk");
    expect(risks.status).toBe(403);
    expect(risks.body).toMatchObject({
      detailCode: "auditor_link_audit_records_only",
    });

    const findings = await targets("finding", "firewall");
    expect(findings.status).toBe(200);
    expect(findings.data.map((f) => f.id)).toEqual([auditFinding]);
    expect(findings.data[0]!.auditTitle).toBe("Network audit");

    as("manager", "risk_manager");
    const all = await targets("finding", "firewall");
    expect(all.data.map((f) => f.id).sort()).toEqual(
      [auditFinding, controlFinding].sort(),
    );
  });

  it("refuses a role that may not link, and an unknown record type", async () => {
    as("viewer", "viewer");
    expect((await targets("audit")).status).toBe(403);
    as("manager", "risk_manager");
    expect((await targets("organization")).status).toBe(422);
  });

  it("lists each link with its record title and the caller's right to remove it", async () => {
    as("auditor", "auditor");
    const byId = new Map((await listLinks()).map((l) => [l.id, l]));
    expect(byId.get(links.risk!)).toMatchObject({
      entityTitle: "Firewall misconfiguration",
      removable: false,
    });
    expect(byId.get(links.deletedRisk!)).toMatchObject({
      entityTitle: null,
      removable: false,
    });
    expect(byId.get(links.audit!)).toMatchObject({
      entityTitle: "Network audit",
      removable: true,
    });
    expect(byId.get(links.checklist!)).toMatchObject({
      entityTitle: "Firewall checklist",
      removable: true,
    });
    // Both are `finding` links; only the audit finding is the auditor's.
    expect(byId.get(links.controlFinding!)).toMatchObject({
      entityTitle: "Firewall gap from a control test",
      removable: false,
    });
    expect(byId.get(links.auditFinding!)).toMatchObject({
      entityTitle: "Firewall gap from the audit",
      removable: true,
    });

    // What the list promises is what DELETE does.
    const { DELETE } =
      await import("@/app/api/v1/documents/[id]/entity-links/[linkId]/route");
    const remove = (linkId: string) =>
      call(() =>
        DELETE(new Request("http://localhost/x", { method: "DELETE" }), {
          params: Promise.resolve({ id: documentId, linkId }),
        }),
      );
    expect((await remove(links.controlFinding!)).status).toBe(403);
    expect((await remove(links.auditFinding!)).status).toBe(200);

    as("manager", "risk_manager");
    const managerLinks = await listLinks();
    expect(managerLinks.length).toBe(5);
    expect(managerLinks.every((l) => l.removable)).toBe(true);

    as("viewer", "viewer");
    expect((await listLinks()).some((l) => l.removable)).toBe(false);
  });
});
