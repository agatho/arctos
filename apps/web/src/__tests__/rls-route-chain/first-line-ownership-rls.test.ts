// [OP-513] Real route-chain test, under the runtime role grc_app, for the
// limits of the first line and of sign-offs.
//
// THE DEFECTS. A control owner could edit and take over any control,
// re-score any risk, edit any treatment and record any control test; verify,
// accept and close findings, including their own; and any user could sign a
// vendor off "as admin", because the role came from the request body.
//
// WHAT THIS TEST PROVES: the first line acts on what it owns (and is
// refused with `not_owner` otherwise), final finding states need an
// oversight role, and a sign-off is only given in a role the signer holds.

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
            name: "OP513 User",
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
let ownControl = "";
let otherControl = "";
let otherRisk = "";
let otherTreatment = "";
let findingId = "";
let vendorId = "";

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

const json = (method: string, body: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

describe("OP-513 first line and sign-offs under grc_app", () => {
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
      VALUES ('ics', 'IKS', 'ICS', 4), ('erm', 'ERM', 'ERM', 1), ('tprm', 'TPRM', 'TPRM', 9)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP513 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    for (const key of ["owner", "other", "manager"]) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op513-${key}-${suffix}@test.dev', 'OP513 ${key}', 'x') RETURNING id`,
      );
      users[key] = u!.id;
    }
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${users.owner}', '${orgId}', 'control_owner'),
        ('${users.other}', '${orgId}', 'control_owner'),
        ('${users.manager}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'ics', 'enabled', true),
        ('${orgId}', 'erm', 'enabled', true),
        ('${orgId}', 'tprm', 'enabled', true);`);

    const controls = await suClient.unsafe<{ id: string; title: string }[]>(`
      INSERT INTO control (org_id, title, control_type, owner_id) VALUES
        ('${orgId}', 'Own control', 'preventive', '${users.owner}'),
        ('${orgId}', 'Other control', 'preventive', '${users.other}')
      RETURNING id, title`);
    ownControl = controls.find((c) => c.title === "Own control")!.id;
    otherControl = controls.find((c) => c.title === "Other control")!.id;

    const [r] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO risk (org_id, title, risk_category, risk_source, owner_id)
       VALUES ('${orgId}', 'Other risk', 'operational', 'erm', '${users.other}') RETURNING id`,
    );
    otherRisk = r!.id;
    const [t] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO risk_treatment (org_id, risk_id, description, status, responsible_id)
       VALUES ('${orgId}', '${otherRisk}', 'Patch', 'planned', '${users.other}') RETURNING id`,
    );
    otherTreatment = t!.id;
    const [f] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO finding (org_id, title, severity, status, source, control_id)
       VALUES ('${orgId}', 'Gap', 'minor_nonconformity', 'remediated', 'self_assessment', '${ownControl}')
       RETURNING id`,
    );
    findingId = f!.id;
    const [v] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO vendor (org_id, name) VALUES ('${orgId}', 'Cloud Host') RETURNING id`,
    );
    vendorId = v!.id;
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "vendor_sign_off",
        "vendor",
        "finding",
        "risk_treatment",
        "risk",
        "control",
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

  it("lets a control owner change only their own control and not hand it over", async () => {
    as("owner", "control_owner");
    const { PUT } = await import("@/app/api/v1/controls/[id]/route");
    const own = await call(() =>
      PUT(json("PUT", { title: "Own control, revised" }), {
        params: Promise.resolve({ id: ownControl }),
      }),
    );
    expect(own.status, await own.clone().text()).toBe(200);

    const foreign = await call(() =>
      PUT(json("PUT", { title: "Taken" }), {
        params: Promise.resolve({ id: otherControl }),
      }),
    );
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toMatchObject({ detailCode: "not_owner" });

    const handover = await call(() =>
      PUT(json("PUT", { ownerId: users.other }), {
        params: Promise.resolve({ id: ownControl }),
      }),
    );
    expect(handover.status).toBe(403);

    as("manager", "risk_manager");
    const byManager = await call(() =>
      PUT(json("PUT", { ownerId: users.owner }), {
        params: Promise.resolve({ id: otherControl }),
      }),
    );
    expect(byManager.status).toBe(200);
  });

  it("refuses the first line on risks and treatments it does not own", async () => {
    as("owner", "control_owner");
    const { PUT: TREATMENT } =
      await import("@/app/api/v1/risks/[id]/treatments/[treatmentId]/route");
    const res = await call(() =>
      TREATMENT(json("PUT", { status: "in_progress" }), {
        params: Promise.resolve({ id: otherRisk, treatmentId: otherTreatment }),
      }),
    );
    expect(res.status).toBe(403);

    const { PUT: ASSESS } =
      await import("@/app/api/v1/risks/[id]/assessment/route");
    const assess = await call(() =>
      ASSESS(json("PUT", { inherentLikelihood: 5, inherentImpact: 5 }), {
        params: Promise.resolve({ id: otherRisk }),
      }),
    );
    expect(assess.status).toBe(403);
  });

  it("keeps verifying a finding to an oversight role", async () => {
    const { PUT } = await import("@/app/api/v1/findings/[id]/status/route");
    as("owner", "control_owner");
    const byOwner = await call(() =>
      PUT(json("PUT", { status: "verified" }), {
        params: Promise.resolve({ id: findingId }),
      }),
    );
    expect(byOwner.status).toBe(403);
    expect(await byOwner.json()).toMatchObject({
      detailCode: "finding_needs_independent_role",
    });

    as("manager", "risk_manager");
    const byManager = await call(() =>
      PUT(json("PUT", { status: "verified" }), {
        params: Promise.resolve({ id: findingId }),
      }),
    );
    expect(byManager.status, await byManager.clone().text()).toBe(200);
  });

  it("records a vendor sign-off only in a role the signer holds", async () => {
    as("manager", "risk_manager");
    const { POST } =
      await import("@/app/api/v1/tprm/vendors/[id]/sign-off/route");
    const asAdmin = await call(() =>
      POST(json("POST", { signoffType: "onboarding", signerRole: "admin" }), {
        params: Promise.resolve({ id: vendorId }),
      }),
    );
    expect(asAdmin.status).toBe(403);
    expect(await asAdmin.json()).toMatchObject({
      detailCode: "signer_role_not_held",
    });

    const own = await call(() =>
      POST(
        json("POST", { signoffType: "onboarding", signerRole: "risk_manager" }),
        { params: Promise.resolve({ id: vendorId }) },
      ),
    );
    expect([200, 201]).toContain(own.status);
  });
});
