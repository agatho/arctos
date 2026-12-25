// [OP-356] Real route-chain test for the remaining ESG writers, under the
// non-superuser runtime role grc_app (RLS forced):
//
//   * POST /esg/emissions (OP-473) records activity data whose CO2e the
//     compute_co2e() trigger derives from the factor the route resolves from
//     the library; GET /esg/emissions and GET /esg/carbon report it.
//   * PATCH /esg/carbon/sources/[id] (new) renames, retires and reactivates a
//     source; scope and factor fields are fixed once activity data exists; a
//     retired source accepts no new activity data.
//   * GET/PUT /esg/materiality/[year]/thresholds (new) changes the bar of the
//     IRO container and re-evaluates the year's IROs; contributors cannot set
//     it, a completed year is locked.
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
const YEAR = "2031";
const FUEL = `op356_fuel_${suffix}`;
let orgA = "";
let orgB = "";
let managerA = "";
let contributorA = "";
let managerB = "";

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

function actAs(org: string, user: string, role: string) {
  h.sessionUserId = user;
  h.sessionEmail = `op356-${user}@test.dev`;
  h.sessionName = "OP356 ESG";
  h.currentOrgId = org;
  h.roles = [{ orgId: org, role }];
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

async function newUser(tag: string): Promise<string> {
  const [u] = await suClient.unsafe<{ id: string }[]>(
    `INSERT INTO "user" (email, name, password_hash)
     VALUES ('op356-${tag}-${suffix}@test.dev', 'OP356 ${tag}', 'x') RETURNING id`,
  );
  return u!.id;
}

describe("OP-356 carbon and materiality threshold writers under grc_app", () => {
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
         VALUES ('OP356 Org ${tag} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      const manager = await newUser(`${tag}-manager`);
      await suClient.unsafe(`
        INSERT INTO user_organization_role (user_id, org_id, role)
        VALUES ('${manager}', '${org!.id}', 'esg_manager');
        INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
        VALUES ('${org!.id}', 'esg', 'enabled', true);
        INSERT INTO esg_materiality_assessment (org_id, reporting_year, status)
        VALUES ('${org!.id}', ${YEAR}, 'in_progress');`);
      if (tag === "A") {
        orgA = org!.id;
        managerA = manager;
      } else {
        orgB = org!.id;
        managerB = manager;
      }
    }
    contributorA = await newUser("A-contributor");
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${contributorA}', '${orgA}', 'esg_contributor')`);

    // A custom factor of organisation A: 0.25 kg CO2e per kWh of the test
    // fuel. POST /esg/emissions resolves it from the library (own custom
    // factors first) without being told its id.
    await suClient.unsafe(`
      INSERT INTO emission_factor
        (factor_source, activity_type, fuel_type, unit, co2e_factor,
         valid_year, country, is_custom, org_id)
      VALUES ('custom', 'stationary_combustion', '${FUEL}', 'kgCO2e/kWh',
              0.25, 2030, 'DE', true, '${orgA}')`);
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const org of [orgA, orgB].filter(Boolean)) {
      for (const table of [
        "emission_activity_data",
        "emission_source",
        "emission_factor",
        "materiality_iro",
        "materiality_assessment",
        "esg_materiality_assessment",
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
    for (const u of [managerA, contributorA, managerB].filter(Boolean)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${u}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("records activity data with CO2e and changes the source within its rules", async () => {
    const sources =
      (await import("@/app/api/v1/esg/carbon/sources/route")) as unknown as {
        POST: Handler;
      };
    const sourceItem =
      (await import("@/app/api/v1/esg/carbon/sources/[id]/route")) as unknown as {
        PATCH: Handler;
      };
    const emissions =
      (await import("@/app/api/v1/esg/emissions/route")) as unknown as {
        GET: Handler;
        POST: Handler;
      };
    const carbon =
      (await import("@/app/api/v1/esg/carbon/route")) as unknown as {
        GET: Handler;
      };

    actAs(orgA, contributorA, "esg_contributor");

    // 1. A contributor creates a source and records 2000 kWh for it.
    const created = await call(
      sources.POST,
      "POST",
      "esg/carbon/sources",
      {},
      {
        scope: 1,
        sourceName: "Boiler house",
        sourceType: "stationary_combustion",
        fuelType: FUEL,
      },
    );
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const sourceId = (created.json.data as { id: string }).id;

    const recorded = await call(
      emissions.POST,
      "POST",
      "esg/emissions",
      {},
      {
        sourceId,
        reportingPeriodStart: `${YEAR}-01-01`,
        reportingPeriodEnd: `${YEAR}-12-31`,
        quantity: 2000,
        unit: "kWh",
        dataQuality: "measured",
      },
    );
    expect(recorded.status, JSON.stringify(recorded.json)).toBe(201);
    const activity = recorded.json.data as {
      factorResolved: boolean;
      computedCo2eTonnes: string | null;
    };
    expect(activity.factorResolved).toBe(true);
    // 2000 kWh x 0.25 kg/kWh = 500 kg = 0.5 t, computed by compute_co2e().
    expect(Number(activity.computedCo2eTonnes)).toBeCloseTo(0.5, 4);

    const overview = await call(
      emissions.GET,
      "GET",
      `esg/emissions?year=${YEAR}`,
      {},
    );
    expect(overview.status).toBe(200);
    const summary = (
      overview.json.data as { summary: { scope1Total: number; total: number } }
    ).summary;
    expect(summary.scope1Total).toBeCloseTo(0.5, 3);
    expect(summary.total).toBeCloseTo(0.5, 3);
    const balance = await call(
      carbon.GET,
      "GET",
      `esg/carbon?year=${YEAR}`,
      {},
    );
    expect(balance.status).toBe(200);
    const rows = (
      balance.json.data as {
        emissions: Array<{ scope: number; total_co2e: string }>;
      }
    ).emissions;
    expect(rows.map((r) => [r.scope, Number(r.total_co2e)])).toEqual([
      [1, 0.5],
    ]);

    // 2. Name and facility can be changed.
    const renamed = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${sourceId}`,
      { id: sourceId },
      { sourceName: "Boiler house north", facilityName: "Plant 2" },
    );
    expect(renamed.status, JSON.stringify(renamed.json)).toBe(200);
    expect(renamed.json.data).toMatchObject({
      sourceName: "Boiler house north",
      facilityName: "Plant 2",
      scope: 1,
    });

    // 3. Scope and fuel are fixed now that the source has activity data.
    const rescoped = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${sourceId}`,
      { id: sourceId },
      { scope: 3, scope3Category: 1 },
    );
    expect(rescoped.status).toBe(409);
    expect(rescoped.json.code).toBe("emission_source_has_activity_data");
    // The category is an accounting field as well.
    const badCategory = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${sourceId}`,
      { id: sourceId },
      { scope3Category: 4 },
    );
    expect(badCategory.status).toBe(409);
    const emptyPatch = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${sourceId}`,
      { id: sourceId },
      {},
    );
    expect(emptyPatch.status).toBe(422);

    // A source without activity data can still be corrected, but a scope 3
    // category stays reserved for scope 3.
    const fresh = await call(
      sources.POST,
      "POST",
      "esg/carbon/sources",
      {},
      {
        scope: 1,
        sourceName: "Fleet",
        sourceType: "mobile_combustion",
      },
    );
    const freshId = (fresh.json.data as { id: string }).id;
    const toScope3 = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${freshId}`,
      { id: freshId },
      { scope: 3, scope3Category: 7, sourceType: "commuting" },
    );
    expect(toScope3.status, JSON.stringify(toScope3.json)).toBe(200);
    expect(toScope3.json.data).toMatchObject({ scope: 3, scope3Category: 7 });
    const backToScope1 = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${freshId}`,
      { id: freshId },
      { scope: 1, scope3Category: 7 },
    );
    expect(backToScope1.status).toBe(422);

    // 4. A retired source takes no new activity data; reactivated it does.
    const retired = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${sourceId}`,
      { id: sourceId },
      { isActive: false },
    );
    expect(retired.status).toBe(200);
    const refused = await call(
      emissions.POST,
      "POST",
      "esg/emissions",
      {},
      {
        sourceId,
        reportingPeriodStart: `${YEAR}-01-01`,
        reportingPeriodEnd: `${YEAR}-03-31`,
        quantity: 10,
        unit: "kWh",
        dataQuality: "estimated",
      },
    );
    expect(refused.status).toBe(422);
    const reactivated = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${sourceId}`,
      { id: sourceId },
      { isActive: true },
    );
    expect((reactivated.json.data as { isActive: boolean }).isActive).toBe(
      true,
    );

    // 5. Organisation B: no CO2e, no access to A's source.
    actAs(orgB, managerB, "esg_manager");
    const foreignOverview = await call(
      emissions.GET,
      "GET",
      `esg/emissions?year=${YEAR}`,
      {},
    );
    expect(
      (foreignOverview.json.data as { summary: { total: number } }).summary
        .total,
    ).toBe(0);
    const foreignPatch = await call(
      sourceItem.PATCH,
      "PATCH",
      `esg/carbon/sources/${sourceId}`,
      { id: sourceId },
      { sourceName: "hijacked" },
    );
    expect(foreignPatch.status).toBe(404);
    const foreignRecord = await call(
      emissions.POST,
      "POST",
      "esg/emissions",
      {},
      {
        sourceId,
        reportingPeriodStart: `${YEAR}-01-01`,
        reportingPeriodEnd: `${YEAR}-12-31`,
        quantity: 1,
        unit: "kWh",
        dataQuality: "measured",
      },
    );
    expect(foreignRecord.status).toBe(404);
    const [{ name }] = await suClient<{ name: string }[]>`
      SELECT source_name AS name FROM emission_source WHERE id = ${sourceId}`;
    expect(name).toBe("Boiler house north");

    // 6. Every source change is in A's audit log.
    const audit = await suClient<{ action: string }[]>`
      SELECT action FROM audit_log
       WHERE org_id = ${orgA} AND entity_type = 'emission_source'
         AND entity_id = ${sourceId}`;
    expect(audit.filter((a) => a.action === "update").length).toBe(3);
  });

  it("changes the materiality thresholds and re-evaluates the IROs", async () => {
    const iroRoute =
      (await import("@/app/api/v1/esg/materiality/[year]/iro/route")) as unknown as {
        GET: Handler;
        POST: Handler;
      };
    const thresholds =
      (await import("@/app/api/v1/esg/materiality/[year]/thresholds/route")) as unknown as {
        GET: Handler;
        PUT: Handler;
      };

    actAs(orgA, managerA, "esg_manager");

    // Defaults while the year has no IRO container.
    const initial = await call(
      thresholds.GET,
      "GET",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
    );
    expect(initial.json.data).toEqual({
      financialThreshold: 50,
      impactThreshold: 50,
    });

    const iro = await call(
      iroRoute.POST,
      "POST",
      `esg/materiality/${YEAR}/iro`,
      { year: YEAR },
      {
        esrsTopic: "E1",
        iroType: "risk",
        title: "Energy cost exposure",
        financialMaterialityScore: 60,
        impactMaterialityScore: 20,
      },
    );
    expect(iro.status, JSON.stringify(iro.json)).toBe(201);
    expect((iro.json.data as { isMaterial: boolean }).isMaterial).toBe(true);

    // Raising the financial bar to 70 makes the 60 immaterial at once.
    const raised = await call(
      thresholds.PUT,
      "PUT",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
      { financialThreshold: 70, impactThreshold: 40 },
    );
    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    expect(raised.json.data).toMatchObject({ iroCount: 1, materialCount: 0 });
    const listed = await call(
      iroRoute.GET,
      "GET",
      `esg/materiality/${YEAR}/iro`,
      { year: YEAR },
    );
    expect(
      (listed.json.data as Array<{ isMaterial: boolean }>)[0]!.isMaterial,
    ).toBe(false);
    const read = await call(
      thresholds.GET,
      "GET",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
    );
    expect(read.json.data).toEqual({
      financialThreshold: 70,
      impactThreshold: 40,
    });
    // Lowering the impact bar to 20 makes it material through the impact side.
    const lowered = await call(
      thresholds.PUT,
      "PUT",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
      { financialThreshold: 70, impactThreshold: 20 },
    );
    expect(lowered.json.data).toMatchObject({ materialCount: 1 });

    // Validation and roles.
    const outOfRange = await call(
      thresholds.PUT,
      "PUT",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
      { financialThreshold: 101, impactThreshold: 20 },
    );
    expect(outOfRange.status).toBe(422);
    actAs(orgA, contributorA, "esg_contributor");
    const byContributor = await call(
      thresholds.PUT,
      "PUT",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
      { financialThreshold: 10, impactThreshold: 10 },
    );
    expect(byContributor.status).toBe(403);

    // Organisation B sees the defaults, not A's thresholds; a year B has not
    // created is 404; B's completed year is locked.
    actAs(orgB, managerB, "esg_manager");
    const foreign = await call(
      thresholds.GET,
      "GET",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
    );
    expect(foreign.json.data).toEqual({
      financialThreshold: 50,
      impactThreshold: 50,
    });
    const missingYear = await call(
      thresholds.PUT,
      "PUT",
      "esg/materiality/2032/thresholds",
      { year: "2032" },
      { financialThreshold: 60, impactThreshold: 60 },
    );
    expect(missingYear.status).toBe(404);
    await suClient`
      UPDATE esg_materiality_assessment SET status = 'completed'
       WHERE org_id = ${orgB} AND reporting_year = ${Number(YEAR)}`;
    const locked = await call(
      thresholds.PUT,
      "PUT",
      `esg/materiality/${YEAR}/thresholds`,
      { year: YEAR },
      { financialThreshold: 60, impactThreshold: 60 },
    );
    expect(locked.status).toBe(409);

    // A's container carries the thresholds, and the change is audited.
    const [container] = await suClient<
      { financial: unknown; impact: unknown }[]
    >`SELECT financial_threshold AS financial, impact_threshold AS impact
        FROM materiality_assessment
       WHERE org_id = ${orgA} AND reporting_period_year = ${Number(YEAR)}`;
    expect(container).toEqual({
      financial: { scoreThreshold: 70 },
      impact: { scoreThreshold: 20 },
    });
    const audit = await suClient<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE org_id = ${orgA} AND entity_type = 'materiality_assessment'
         AND action = 'update'`;
    expect(audit[0]!.n).toBeGreaterThanOrEqual(2);
  });
});
