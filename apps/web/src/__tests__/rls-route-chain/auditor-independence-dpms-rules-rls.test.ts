// [OP-523] Real route-chain test, under the runtime role grc_app, for the
// owner's decisions on third-line independence and the data protection
// status rules.
//
// THE RULES.
//   A. The auditor (third line) no longer approves, rejects or sends back a
//      process; it links documents only to audit records; it reads the
//      access log, policy distributions and the risk appetite, but writes
//      none of them.
//   B. A breach is closed straight from the assessment only with a written
//      reason (Art. 33(5) GDPR); a DSR is rejected only with a reason and a
//      recorded notice to the data subject (Art. 12(4) GDPR) and can be
//      reopened; a DPIA in progress leaves only for the DPO's review.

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
            name: "OP523 User",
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
const users: Record<string, string> = {};
let processId = "";
let documentId = "";
let auditId = "";
let controlFinding = "";
let auditFinding = "";
let riskLink = "";
let breachId = "";
let dsrId = "";
let dpiaId = "";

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

const json = (method: string, body?: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

const ROLE_OF: Record<string, string> = {
  admin: "admin",
  auditor: "auditor",
  manager: "risk_manager",
  compliance: "compliance_officer",
  dpo: "dpo",
};

describe("OP-523 auditor independence and DPMS status rules under grc_app", () => {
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
      VALUES ('bpm', 'BPM', 'BPM', 3), ('dms', 'DMS', 'DMS', 5),
             ('erm', 'ERM', 'ERM', 1), ('dpms', 'DSMS', 'DPMS', 7),
             ('audit', 'Audit', 'Audit', 8)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP523 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    for (const key of Object.keys(ROLE_OF)) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op523-${key}-${suffix}@test.dev', 'OP523 ${key}', 'x') RETURNING id`,
      );
      users[key] = u!.id;
      await suClient.unsafe(
        `INSERT INTO user_organization_role (user_id, org_id, role)
         VALUES ('${u!.id}', '${orgId}', '${ROLE_OF[key]}')`,
      );
    }
    await suClient.unsafe(`
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'bpm', 'enabled', true),
        ('${orgId}', 'dms', 'enabled', true),
        ('${orgId}', 'erm', 'enabled', true),
        ('${orgId}', 'dpms', 'enabled', true),
        ('${orgId}', 'audit', 'enabled', true);`);

    // The auditor is the designated reviewer: even so it may not decide.
    const [p] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO process (org_id, name, status, reviewer_id, process_owner_id)
       VALUES ('${orgId}', 'Purchasing', 'in_review', '${users.auditor}', '${users.admin}')
       RETURNING id`,
    );
    processId = p!.id;

    const [d] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO document (org_id, title) VALUES ('${orgId}', 'Audit report') RETURNING id`,
    );
    documentId = d!.id;
    const [a] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO audit (org_id, title) VALUES ('${orgId}', 'IT audit') RETURNING id`,
    );
    auditId = a!.id;
    const findings = await suClient.unsafe<{ id: string; title: string }[]>(`
      INSERT INTO finding (org_id, title, severity, status, source, audit_id) VALUES
        ('${orgId}', 'Control gap', 'minor_nonconformity', 'identified', 'control_test', NULL),
        ('${orgId}', 'Audit gap', 'minor_nonconformity', 'identified', 'audit', '${auditId}')
      RETURNING id, title`);
    controlFinding = findings.find((f) => f.title === "Control gap")!.id;
    auditFinding = findings.find((f) => f.title === "Audit gap")!.id;
    const [risk] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO risk (org_id, title, risk_category, risk_source)
       VALUES ('${orgId}', 'Supplier risk', 'operational', 'erm') RETURNING id`,
    );
    const [l] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO document_entity_link (org_id, document_id, entity_type, entity_id)
       VALUES ('${orgId}', '${documentId}', 'risk', '${risk!.id}') RETURNING id`,
    );
    riskLink = l!.id;

    const [b] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO data_breach (org_id, title, detected_at, status)
       VALUES ('${orgId}', 'Lost laptop', now(), 'assessing') RETURNING id`,
    );
    breachId = b!.id;
    const [r] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO dsr (org_id, request_type, subject_name, deadline, status)
       VALUES ('${orgId}', 'access', 'Jane Example', now() + interval '30 days', 'received')
       RETURNING id`,
    );
    dsrId = r!.id;
    const [dp] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO dpia (org_id, title, status)
       VALUES ('${orgId}', 'Video surveillance', 'in_progress') RETURNING id`,
    );
    dpiaId = dp!.id;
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
    if (orgId) {
      for (const table of [
        "dsr_activity",
        "dsr",
        "data_breach",
        "dpia",
        "document_entity_link",
        "document",
        "finding",
        "audit",
        "risk",
        "process_version",
        "process",
        "notification",
        "work_item",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
      }
      await suClient.unsafe(
        `DELETE FROM role_permission WHERE role_id IN
           (SELECT id FROM custom_role WHERE org_id = '${orgId}')`,
      );
      await suClient.unsafe(
        `DELETE FROM custom_role WHERE org_id = '${orgId}'`,
      );
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${orgId}'`);
    }
    for (const id of Object.values(users)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("refuses the auditor every process decision, even as designated reviewer", async () => {
    const { PUT } = await import("@/app/api/v1/processes/[id]/status/route");
    as("auditor", "auditor");
    for (const status of ["approved", "draft"]) {
      const res = await call(() =>
        PUT(json("PUT", { status, comment: "Looks fine" }), {
          params: Promise.resolve({ id: processId }),
        }),
      );
      expect(res.status, status).toBe(403);
    }
  });

  it("lets the second line reject and approve a process", async () => {
    const { PUT } = await import("@/app/api/v1/processes/[id]/status/route");
    as("manager", "risk_manager");
    const reject = await call(() =>
      PUT(json("PUT", { status: "draft", comment: "Steps missing" }), {
        params: Promise.resolve({ id: processId }),
      }),
    );
    expect(reject.status, await reject.clone().text()).toBe(200);

    await suClient.unsafe(
      `UPDATE process SET status = 'in_review' WHERE id = '${processId}'`,
    );
    as("compliance", "compliance_officer");
    const approve = await call(() =>
      PUT(json("PUT", { status: "approved", comment: "Reviewed" }), {
        params: Promise.resolve({ id: processId }),
      }),
    );
    expect(approve.status, await approve.clone().text()).toBe(200);
  });

  it("lets the auditor link documents to audit records only", async () => {
    const { POST } =
      await import("@/app/api/v1/documents/[id]/entity-links/route");
    as("auditor", "auditor");
    const link = (entityType: string, entityId: string) =>
      call(() =>
        POST(json("POST", { documentId, entityType, entityId }), {
          params: Promise.resolve({ id: documentId }),
        }),
      );

    const toRisk = await link("risk", controlFinding);
    expect(toRisk.status).toBe(403);
    expect(await toRisk.json()).toMatchObject({
      detailCode: "auditor_link_audit_records_only",
    });

    const toControlFinding = await link("finding", controlFinding);
    expect(toControlFinding.status).toBe(403);

    const toAudit = await link("audit", auditId);
    expect(toAudit.status, await toAudit.clone().text()).toBe(201);
    const toAuditFinding = await link("finding", auditFinding);
    expect(toAuditFinding.status).toBe(201);

    as("manager", "risk_manager");
    const byManager = await link("finding", controlFinding);
    expect(byManager.status).toBe(201);
  });

  it("lets the auditor remove links to audit records only", async () => {
    const { DELETE } =
      await import("@/app/api/v1/documents/[id]/entity-links/[linkId]/route");
    const [auditLink] = await suClient.unsafe<{ id: string }[]>(
      `SELECT id FROM document_entity_link
        WHERE document_id = '${documentId}' AND entity_type = 'audit'`,
    );
    as("auditor", "auditor");
    const foreign = await call(() =>
      DELETE(json("DELETE"), {
        params: Promise.resolve({ id: documentId, linkId: riskLink }),
      }),
    );
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toMatchObject({
      detailCode: "auditor_link_audit_records_only",
    });
    const own = await call(() =>
      DELETE(json("DELETE"), {
        params: Promise.resolve({ id: documentId, linkId: auditLink!.id }),
      }),
    );
    expect(own.status, await own.clone().text()).toBe(200);
  });

  it("applies the same limit on the record-side link route", async () => {
    const { POST } = await import("@/app/api/v1/entity-documents/route");
    as("auditor", "auditor");
    const res = await call(() =>
      POST(
        json("POST", {
          documentId,
          entityType: "risk",
          entityId: controlFinding,
        }),
      ),
    );
    expect(res.status).toBe(403);
  });

  it("lets the auditor read access log, distributions and risk appetite, and write none", async () => {
    as("auditor", "auditor");
    const { GET: ACCESS } = await import("@/app/api/v1/access-log/route");
    const access = await call(() =>
      ACCESS(new Request("http://localhost/api/v1/access-log")),
    );
    expect(access.status, await access.clone().text()).toBe(200);

    const { GET: DIST, POST: DIST_POST } =
      await import("@/app/api/v1/policies/distributions/route");
    const dist = await call(() =>
      DIST(new Request("http://localhost/api/v1/policies/distributions")),
    );
    expect(dist.status, await dist.clone().text()).toBe(200);
    const distPost = await call(() => DIST_POST(json("POST", {})));
    expect(distPost.status).toBe(403);

    const { GET: APPETITE, POST: APPETITE_POST } =
      await import("@/app/api/v1/erm/risk-appetite/route");
    const appetite = await call(() =>
      APPETITE(new Request("http://localhost/api/v1/erm/risk-appetite")),
    );
    expect(appetite.status, await appetite.clone().text()).toBe(200);
    const appetitePost = await call(() => APPETITE_POST(json("POST", {})));
    expect(appetitePost.status).toBe(403);

    const { GET: DASH } =
      await import("@/app/api/v1/erm/risk-appetite/dashboard/route");
    const dash = await call(() =>
      DASH(new Request("http://localhost/api/v1/erm/risk-appetite/dashboard")),
    );
    expect(dash.status, await dash.clone().text()).toBe(200);
    const { GET: BREACHES } =
      await import("@/app/api/v1/erm/risk-appetite/breaches/route");
    const breaches = await call(() =>
      BREACHES(
        new Request("http://localhost/api/v1/erm/risk-appetite/breaches"),
      ),
    );
    expect(breaches.status, await breaches.clone().text()).toBe(200);
  });

  it("closes a breach from the assessment only with a written reason", async () => {
    const { POST } =
      await import("@/app/api/v1/dpms/breaches/[id]/transition/route");
    as("dpo", "dpo");
    const bare = await call(() =>
      POST(json("POST", { targetStatus: "closed" }), {
        params: Promise.resolve({ id: breachId }),
      }),
    );
    expect(bare.status).toBe(422);
    expect(await bare.json()).toMatchObject({
      detailCode: "breach_closure_reason_required",
    });

    const reasoned = await call(() =>
      POST(
        json("POST", {
          targetStatus: "closed",
          closureReason: "Encrypted device, key not compromised.",
        }),
        { params: Promise.resolve({ id: breachId }) },
      ),
    );
    expect(reasoned.status, await reasoned.clone().text()).toBe(200);
    const [row] = await suClient.unsafe<
      { status: string; closure_reason: string | null }[]
    >(
      `SELECT status, closure_reason FROM data_breach WHERE id = '${breachId}'`,
    );
    expect(row).toEqual({
      status: "closed",
      closure_reason: "Encrypted device, key not compromised.",
    });
  });

  it("rejects a DSR only with reason and notice, and reopens it", async () => {
    const { POST } =
      await import("@/app/api/v1/dpms/dsr/[id]/transition/route");
    as("dpo", "dpo");
    const send = (body: Record<string, unknown>) =>
      call(() =>
        POST(json("POST", body), { params: Promise.resolve({ id: dsrId }) }),
      );

    const noReason = await send({
      targetStatus: "rejected",
      subjectNotified: true,
    });
    expect(noReason.status).toBe(422);
    expect(await noReason.json()).toMatchObject({
      detailCode: "dsr_rejection_reason_required",
    });

    const noNotice = await send({
      targetStatus: "rejected",
      rejectionReason: "Identity could not be verified",
    });
    expect(noNotice.status).toBe(422);
    expect(await noNotice.json()).toMatchObject({
      detailCode: "dsr_rejection_notice_required",
    });

    const rejected = await send({
      targetStatus: "rejected",
      rejectionReason: "Identity could not be verified",
      subjectNotified: true,
    });
    expect(rejected.status, await rejected.clone().text()).toBe(200);
    const [row] = await suClient.unsafe<
      {
        status: string;
        rejection_reason: string | null;
        notified: boolean;
      }[]
    >(
      `SELECT status, rejection_reason,
              rejection_notified_at IS NOT NULL AS notified
         FROM dsr WHERE id = '${dsrId}'`,
    );
    expect(row).toEqual({
      status: "rejected",
      rejection_reason: "Identity could not be verified",
      notified: true,
    });
    const notices = await suClient.unsafe<{ details: string }[]>(
      `SELECT details FROM dsr_activity
        WHERE dsr_id = '${dsrId}' AND activity_type = 'response_sent'`,
    );
    expect(notices.map((n) => n.details)).toEqual([
      "Identity could not be verified",
    ]);

    const reopened = await send({ targetStatus: "received" });
    expect(reopened.status, await reopened.clone().text()).toBe(200);
    const [after] = await suClient.unsafe<
      { status: string; rejection_reason: string | null }[]
    >(`SELECT status, rejection_reason FROM dsr WHERE id = '${dsrId}'`);
    expect(after).toEqual({ status: "received", rejection_reason: null });
  });

  it("sends a DPIA in progress only to the DPO review", async () => {
    const { POST } =
      await import("@/app/api/v1/dpms/dpia/[id]/transition/route");
    as("dpo", "dpo");
    const res = await call(() =>
      POST(json("POST", { targetStatus: "completed" }), {
        params: Promise.resolve({ id: dpiaId }),
      }),
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { blockers: Array<{ code: string }> };
    expect(body.blockers.map((b) => b.code)).toEqual(["invalid_transition"]);
  });
});
