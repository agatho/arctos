// [OP-536] Real route-chain test for the IRO and stakeholder engagement
// writers under /api/v1/esg/materiality/[year]/…, under the non-superuser
// runtime role grc_app (RLS forced).
//
// WHAT THIS TEST PROVES, for a year created like the UI creates it (only an
// esg_materiality_assessment row, no IRO container yet):
//   * the first POST /iro creates the materiality_assessment container with
//     the default thresholds, and compute_materiality_score() sets
//     is_material from them;
//   * PATCH recomputes is_material, POST /engagements links the IRO, DELETE of
//     the IRO removes the link;
//   * POST /esg/erm-sync turns the material risk IRO into an ERM risk;
//   * every write lands in audit_log of the organisation;
//   * a second organisation sees none of it and cannot change it.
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
const YEAR = "2029";
let orgA = "";
let orgB = "";
let userA = "";
let userB = "";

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

function actAs(org: string, user: string) {
  h.sessionUserId = user;
  h.sessionEmail = `op536-${user}@test.dev`;
  h.sessionName = "OP536 ESG Lead";
  h.currentOrgId = org;
  h.roles = [{ orgId: org, role: "esg_manager" }];
}

type Handler = (
  req: Request,
  ctx: { params: Promise<Record<string, string>> },
) => Promise<Response>;

async function call(
  handler: Handler,
  method: string,
  path: string,
  params: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const req = new Request(`http://localhost/api/v1/${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    handler(req, { params: Promise.resolve(params) }),
  )) as Response;
  const text = await res.text();
  return {
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

describe("OP-536 IRO and engagement writers under grc_app", () => {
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
      VALUES ('esg', 'ESG', 'ESG', 8) ON CONFLICT DO NOTHING`);

    for (const tag of ["A", "B"]) {
      const [org] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('OP536 Org ${tag} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      const [u] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO "user" (email, name, password_hash)
         VALUES ('op536-${tag}-${suffix}@test.dev', 'OP536 ${tag}', 'x') RETURNING id`,
      );
      await suClient.unsafe(`
        INSERT INTO user_organization_role (user_id, org_id, role)
        VALUES ('${u!.id}', '${org!.id}', 'esg_manager');
        INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
        VALUES ('${org!.id}', 'esg', 'enabled', true);
        INSERT INTO esg_materiality_assessment (org_id, reporting_year, status)
        VALUES ('${org!.id}', ${YEAR}, 'in_progress');`);
      if (tag === "A") {
        orgA = org!.id;
        userA = u!.id;
      } else {
        orgB = org!.id;
        userB = u!.id;
      }
    }
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const org of [orgA, orgB].filter(Boolean)) {
      for (const table of [
        "materiality_stakeholder_engagement",
        "materiality_iro",
        "materiality_assessment",
        "esg_materiality_assessment",
        "risk",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${org}'`);
      }
      await suClient.unsafe(
        `DELETE FROM role_permission WHERE role_id IN
           (SELECT id FROM custom_role WHERE org_id = '${org}')`,
      );
      await suClient.unsafe(`DELETE FROM custom_role WHERE org_id = '${org}'`);
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${org}'`);
    }
    for (const u of [userA, userB].filter(Boolean)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${u}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("creates, links, recomputes, syncs and deletes within one organisation", async () => {
    const iroRoute =
      (await import("@/app/api/v1/esg/materiality/[year]/iro/route")) as unknown as {
        GET: Handler;
        POST: Handler;
      };
    const iroItem =
      (await import("@/app/api/v1/esg/materiality/[year]/iro/[id]/route")) as unknown as {
        PATCH: Handler;
        DELETE: Handler;
      };
    const engRoute =
      (await import("@/app/api/v1/esg/materiality/[year]/engagements/route")) as unknown as {
        GET: Handler;
        POST: Handler;
      };
    const sync =
      (await import("@/app/api/v1/esg/erm-sync/route")) as unknown as {
        POST: Handler;
      };

    actAs(orgA, userA);

    // 1. First IRO of the year: the container is created on demand.
    const created = await call(
      iroRoute.POST,
      "POST",
      `esg/materiality/${YEAR}/iro`,
      { year: YEAR },
      {
        esrsTopic: "E1",
        iroType: "risk",
        title: "Carbon price exposure",
        financialMaterialityScore: 70,
        impactMaterialityScore: 30,
      },
    );
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const iro = created.json.data as { id: string; isMaterial: boolean };
    expect(iro.isMaterial).toBe(true);
    const containers = await suClient<
      { financial_threshold: unknown; n: number }[]
    >`SELECT financial_threshold, count(*) OVER ()::int AS n
        FROM materiality_assessment
       WHERE org_id = ${orgA} AND reporting_period_year = ${Number(YEAR)}`;
    expect(containers).toHaveLength(1);
    expect(containers[0]!.financial_threshold).toEqual({ scoreThreshold: 50 });

    // A second IRO reuses the container.
    const second = await call(
      iroRoute.POST,
      "POST",
      `esg/materiality/${YEAR}/iro`,
      { year: YEAR },
      { esrsTopic: "S1", iroType: "opportunity", title: "Skills programme" },
    );
    expect(second.status).toBe(201);
    const [{ n: containerCount }] = await suClient<{ n: number }[]>`
      SELECT count(*)::int AS n FROM materiality_assessment
       WHERE org_id = ${orgA} AND reporting_period_year = ${Number(YEAR)}`;
    expect(containerCount).toBe(1);

    // 2. PATCH below the threshold: no longer material; back above: material.
    const lowered = await call(
      iroItem.PATCH,
      "PATCH",
      `esg/materiality/${YEAR}/iro/${iro.id}`,
      { year: YEAR, id: iro.id },
      { financialMaterialityScore: 20 },
    );
    expect(lowered.status, JSON.stringify(lowered.json)).toBe(200);
    expect((lowered.json.data as { isMaterial: boolean }).isMaterial).toBe(
      false,
    );
    const raised = await call(
      iroItem.PATCH,
      "PATCH",
      `esg/materiality/${YEAR}/iro/${iro.id}`,
      { year: YEAR, id: iro.id },
      { financialMaterialityScore: 80 },
    );
    expect((raised.json.data as { isMaterial: boolean }).isMaterial).toBe(true);

    // 3. Engagement linked to the IRO.
    const eng = await call(
      engRoute.POST,
      "POST",
      `esg/materiality/${YEAR}/engagements`,
      { year: YEAR },
      {
        stakeholderGroup: "investors",
        engagementMethod: "interview",
        participantCount: 4,
        engagementDate: "2029-02-01",
        linkedIroIds: [iro.id],
      },
    );
    expect(eng.status, JSON.stringify(eng.json)).toBe(201);
    const engId = (eng.json.data as { id: string }).id;

    // 4. ERM sync turns the material risk IRO into a risk.
    const synced = await call(sync.POST, "POST", "esg/erm-sync", {});
    expect(synced.status, JSON.stringify(synced.json)).toBe(200);
    const items = (synced.json.data as { items: Array<{ iroId: string }> })
      .items;
    expect(items.map((i) => i.iroId)).toContain(iro.id);
    const listed = await call(
      iroRoute.GET,
      "GET",
      `esg/materiality/${YEAR}/iro`,
      { year: YEAR },
    );
    const row = (
      listed.json.data as Array<{ id: string; ermRiskId: string }>
    ).find((r) => r.id === iro.id);
    expect(row?.ermRiskId).toBeTruthy();
    // Financial score 80 -> impact 4; likelihood 3; the trigger computes 12.
    const [risk] = await suClient<
      { source: string; impact: number; score: number }[]
    >`SELECT risk_source::text AS source, inherent_impact AS impact,
             risk_score_inherent AS score
        FROM risk WHERE id = ${row!.ermRiskId}`;
    expect(risk).toEqual({ source: "esg", impact: 4, score: 12 });

    // 5. Organisation B sees nothing and cannot change A's IRO.
    actAs(orgB, userB);
    const foreignList = await call(
      iroRoute.GET,
      "GET",
      `esg/materiality/${YEAR}/iro`,
      { year: YEAR },
    );
    expect(foreignList.json.data).toEqual([]);
    const foreignPatch = await call(
      iroItem.PATCH,
      "PATCH",
      `esg/materiality/${YEAR}/iro/${iro.id}`,
      { year: YEAR, id: iro.id },
      { title: "hijacked" },
    );
    expect(foreignPatch.status).toBe(404);
    const foreignLink = await call(
      engRoute.POST,
      "POST",
      `esg/materiality/${YEAR}/engagements`,
      { year: YEAR },
      {
        stakeholderGroup: "ngos",
        engagementMethod: "survey",
        linkedIroIds: [iro.id],
      },
    );
    expect(foreignLink.status).toBe(422);

    // 6. Deleting the IRO removes the link from the engagement.
    actAs(orgA, userA);
    const deleted = await call(
      iroItem.DELETE,
      "DELETE",
      `esg/materiality/${YEAR}/iro/${iro.id}`,
      { year: YEAR, id: iro.id },
    );
    expect(deleted.status, JSON.stringify(deleted.json)).toBe(200);
    const [link] = await suClient<{ linked: string[] }[]>`
      SELECT linked_iro_ids::text[] AS linked
        FROM materiality_stakeholder_engagement WHERE id = ${engId}`;
    expect(link!.linked).toEqual([]);

    // 7. Every write is in the organisation's audit log.
    const audit = await suClient<{ entity_type: string; action: string }[]>`
      SELECT entity_type, action FROM audit_log
       WHERE org_id = ${orgA}
         AND entity_type IN ('materiality_assessment', 'materiality_iro',
                             'materiality_stakeholder_engagement')`;
    const seen = new Set(audit.map((a) => `${a.entity_type}:${a.action}`));
    expect(seen).toEqual(
      new Set([
        "materiality_assessment:create",
        "materiality_iro:create",
        "materiality_iro:update",
        "materiality_iro:delete",
        "materiality_stakeholder_engagement:create",
        "materiality_stakeholder_engagement:update",
      ]),
    );
  });

  it("locks the IROs of a completed assessment", async () => {
    await suClient`
      UPDATE esg_materiality_assessment SET status = 'completed'
       WHERE org_id = ${orgB} AND reporting_year = ${Number(YEAR)}`;
    actAs(orgB, userB);
    const iroRoute =
      (await import("@/app/api/v1/esg/materiality/[year]/iro/route")) as unknown as {
        POST: Handler;
      };
    const res = await call(
      iroRoute.POST,
      "POST",
      `esg/materiality/${YEAR}/iro`,
      { year: YEAR },
      { esrsTopic: "G1", iroType: "impact", title: "Late" },
    );
    expect(res.status).toBe(409);
  });
});
