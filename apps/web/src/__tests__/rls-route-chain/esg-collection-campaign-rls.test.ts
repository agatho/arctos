// [OP-384] Real route-chain test for ESG data collection under the
// non-superuser runtime role grc_app:
//
//   GET/POST /api/v1/esg/collection/campaigns
//   GET      /api/v1/esg/collection/assignments
//   POST     /api/v1/esg/collection/assignments/[id]/submit
//   POST     /api/v1/esg/collection/assignments/[id]/review
//
// THE DEFECT. Campaign and assignment tables, and a reminder job reading
// them, existed without a single route: no campaign could be started, no
// value submitted or reviewed, and /esg/collection was a placeholder.
//
// Runs under APP_DATABASE_URL (grc_app, RLS live) like the other files in
// this directory — see vitest.rls.config.ts.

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

const SU_URL = process.env.DATABASE_URL!; // [OP-170] no fallback: setup-require-roles.ts enforces it
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
let orgId = "";
let userId = "";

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

let otherOrgId = "";
let contributorId = "";
let reviewerId = "";
let metricId = "";
let foreignMetricId = "";
let campaignId = "";
let datapointId = "";
let assignmentId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

async function call(
  load: () => Promise<unknown>,
  method: string,
  path: string,
  id: string | null,
  body?: unknown,
) {
  const mod = (await load()) as Record<string, Handler>;
  const req = new Request(`http://localhost/api/v1/esg/collection/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const args = id ? [req, { params: Promise.resolve({ id }) }] : [req];
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod[method]!(...args),
  )) as Response;
}

const campaignsRoute = () =>
  import("@/app/api/v1/esg/collection/campaigns/route");
const assignmentsRoute = () =>
  import("@/app/api/v1/esg/collection/assignments/route");
const submitRoute = () =>
  import("@/app/api/v1/esg/collection/assignments/[id]/submit/route");
const reviewRoute = () =>
  import("@/app/api/v1/esg/collection/assignments/[id]/review/route");

function actAs(id: string, role: string) {
  h.sessionUserId = id;
  h.sessionEmail = `${id}@test.dev`;
  h.sessionName = `OP384 ${role}`;
  h.roles = [{ orgId, role }];
}

const campaign = (metric: string) => ({
  title: "Energy and water 2026",
  reportingPeriodStart: "2026-01-01",
  reportingPeriodEnd: "2026-12-31",
  deadline: "2027-02-15",
  assignments: [{ metricId: metric, assigneeId: contributorId, reviewerId }],
});

describe("OP-384 ESG data collection under grc_app", () => {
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
      -- above would otherwise permanently lift the deny-all on the Auth.js
      -- token tables (0392) and the materialized views (0393).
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
      VALUES ('esg', 'ESG', 'ESG', 11) ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP384 Org", "OP384 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    for (const [who, role] of [
      ["manager", "esg_manager"],
      ["contributor", "esg_contributor"],
      ["reviewer", "esg_contributor"],
    ] as const) {
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op384-${who}-${suffix}@test.dev', 'OP384 ${who}', 'x') RETURNING id`,
      );
      await suClient.unsafe(
        `INSERT INTO user_organization_role (user_id, org_id, role)
         VALUES ('${u!.id}', '${orgId}', '${role}')`,
      );
      if (who === "manager") userId = u!.id;
      else if (who === "contributor") contributorId = u!.id;
      else reviewerId = u!.id;
    }
    await suClient.unsafe(
      `INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
       VALUES ('${orgId}', 'esg', 'enabled', true)`,
    );
    // The test database carries no ESRS reference data.
    const [dp] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO esrs_datapoint_definition
         (esrs_standard, disclosure_requirement, datapoint_code, name_de, name_en, description_en, data_type)
       VALUES ('E1', 'E1-5', 'OP384-${suffix}', 'Energy consumption', 'Energy consumption',
               'Total energy consumption', 'quantitative')
       RETURNING id`,
    );
    datapointId = dp!.id;
    for (const org of [orgId, otherOrgId]) {
      const [m] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO esrs_metric (org_id, datapoint_id, name, unit)
         VALUES ('${org}', '${datapointId}', 'Energy consumption', 'MWh') RETURNING id`,
      );
      if (org === orgId) metricId = m!.id;
      else foreignMetricId = m!.id;
    }

    h.currentOrgId = orgId;
    actAs(userId, "esg_manager");
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "esg_measurement",
        "esg_collection_assignment",
        "esg_collection_campaign",
        "esrs_metric",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${id}'`);
      }
      await suClient.unsafe(
        `DELETE FROM role_permission WHERE role_id IN
           (SELECT id FROM custom_role WHERE org_id = '${id}')`,
      );
      await suClient.unsafe(`DELETE FROM custom_role WHERE org_id = '${id}'`);
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${id}'`);
    }
    if (datapointId) {
      await suClient.unsafe(
        `DELETE FROM esrs_datapoint_definition WHERE id = '${datapointId}'`,
      );
    }
    for (const id of [userId, contributorId, reviewerId]) {
      if (id) await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("starts a campaign only with this organisation's metrics", async () => {
    const foreign = await call(
      campaignsRoute,
      "POST",
      "campaigns",
      null,
      campaign(foreignMetricId),
    );
    expect(foreign.status).toBe(422);

    const res = await call(
      campaignsRoute,
      "POST",
      "campaigns",
      null,
      campaign(metricId),
    );
    expect(res.status, await res.clone().text()).toBe(201);
    campaignId = (
      (await res.json()) as { data: { id: string; status: string } }
    ).data.id;
    const [c] = await suClient.unsafe<{ status: string }[]>(
      `SELECT status FROM esg_collection_campaign WHERE id = '${campaignId}'`,
    );
    expect(c!.status).toBe("active");
  });

  it("lets only the assignee submit", async () => {
    actAs(contributorId, "esg_contributor");
    const mine = (await (
      await call(assignmentsRoute, "GET", "assignments?mine=1", null)
    ).json()) as {
      data: Array<{ id: string; canSubmit: boolean; metricUnit: string }>;
    };
    expect(mine.data).toHaveLength(1);
    expect(mine.data[0]).toMatchObject({ canSubmit: true, metricUnit: "MWh" });
    assignmentId = mine.data[0]!.id;

    actAs(reviewerId, "esg_contributor");
    expect(
      (
        await call(
          submitRoute,
          "POST",
          `assignments/${assignmentId}/submit`,
          assignmentId,
          {
            value: 1,
          },
        )
      ).status,
    ).toBe(403);

    actAs(contributorId, "esg_contributor");
    const ok = await call(
      submitRoute,
      "POST",
      `assignments/${assignmentId}/submit`,
      assignmentId,
      { value: 1250.5, evidence: "Utility invoices 2026" },
    );
    expect(ok.status, await ok.clone().text()).toBe(200);
  });

  it("is not reviewed by the person who submitted it", async () => {
    const res = await call(
      reviewRoute,
      "POST",
      `assignments/${assignmentId}/review`,
      assignmentId,
      { decision: "approve" },
    );
    expect(res.status).toBe(403);
  });

  it("returns a value and records the resubmitted one as the measurement", async () => {
    actAs(reviewerId, "esg_contributor");
    const back = await call(
      reviewRoute,
      "POST",
      `assignments/${assignmentId}/review`,
      assignmentId,
      { decision: "reject", reason: "December invoice missing." },
    );
    expect(back.status, await back.clone().text()).toBe(200);

    actAs(contributorId, "esg_contributor");
    expect(
      (
        await call(
          submitRoute,
          "POST",
          `assignments/${assignmentId}/submit`,
          assignmentId,
          {
            value: 1312,
          },
        )
      ).status,
    ).toBe(200);

    actAs(reviewerId, "esg_contributor");
    const approved = await call(
      reviewRoute,
      "POST",
      `assignments/${assignmentId}/review`,
      assignmentId,
      { decision: "approve" },
    );
    expect(approved.status, await approved.clone().text()).toBe(200);
    const [m] = await suClient.unsafe<
      {
        value: string;
        unit: string;
        period_start: string;
        verified_by: string;
      }[]
    >(
      `SELECT value, unit, period_start::text, verified_by FROM esg_measurement
        WHERE metric_id = '${metricId}'`,
    );
    expect(Number(m!.value)).toBe(1312);
    expect(m).toMatchObject({
      unit: "MWh",
      period_start: "2026-01-01",
      verified_by: reviewerId,
    });

    expect(
      (
        await call(
          reviewRoute,
          "POST",
          `assignments/${assignmentId}/review`,
          assignmentId,
          {
            decision: "approve",
          },
        )
      ).status,
    ).toBe(409);
  });
});
