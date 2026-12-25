// [OP-521] Real route-chain test, under the runtime role grc_app, for the
// risk quantification routes the engine work changed.
//
// THE DEFECTS. POST /var-calculations accepted `riskIds` and dropped them,
// and defaulted to the method "hybrid", which nothing computes; a
// sensitivity analysis was stored with free-text parameters and never
// computed; PATCH /executive-summaries/:id accepted any status and any edit.
//
// WHAT THIS TEST PROVES: the risk selection is stored, and only quantifiable
// risks of the organisation can be selected; the organisation's method is
// the default; migration 0527 left only the computable methods in the enum;
// a sensitivity analysis is queued for the worker and its parameters must
// stay within the analysed scope; a summary moves draft -> final ->
// archived only, and only a draft can be edited.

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
            name: "OP521 User",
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
let managerId = "";
let quantified = "";
let unquantified = "";
let foreign = "";
let summaryId = "";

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

function asManager() {
  h.sessionUserId = managerId;
  h.currentOrgId = orgId;
  h.roles = [{ orgId, role: "risk_manager" }];
}

const json = (method: string, body?: unknown) =>
  new Request("http://localhost/x", {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

async function insertRisk(org: string, title: string): Promise<string> {
  const [r] = await suClient.unsafe<{ id: string }[]>(
    `INSERT INTO risk (org_id, title, risk_category, risk_source)
     VALUES ('${org}', '${title}', 'operational', 'erm') RETURNING id`,
  );
  return r!.id;
}

async function addFair(org: string, riskId: string): Promise<void> {
  await suClient.unsafe(
    `INSERT INTO fair_parameters
       (risk_id, org_id, lef_min, lef_most_likely, lef_max, lm_min, lm_most_likely, lm_max)
     VALUES ('${riskId}', '${org}', 0.5, 1, 3, 10000, 50000, 400000)`,
  );
}

describe("OP-521 risk quantification routes under grc_app", () => {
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
      VALUES ('erm', 'ERM', 'ERM', 1)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP521 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [other] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP521 Other ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    otherOrgId = other!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op521-manager-${suffix}@test.dev', 'OP521 manager', 'x') RETURNING id`,
    );
    managerId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${managerId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgId}', 'erm', 'enabled', true);
      INSERT INTO risk_quantification_config (org_id, methodology, default_iterations)
        VALUES ('${orgId}', 'fair', 5000);`);

    quantified = await insertRisk(orgId, "Ransomware");
    await addFair(orgId, quantified);
    unquantified = await insertRisk(orgId, "Unscored risk");
    foreign = await insertRisk(otherOrgId, "Foreign risk");
    await addFair(otherOrgId, foreign);

    const [s] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO risk_executive_summary (org_id, title, status, recommendations)
       VALUES ('${orgId}', 'Board report Q3', 'draft',
         '[{"title":"Second site","description":"Fund it","priority":"high"}]')
       RETURNING id`,
    );
    summaryId = s!.id;
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const org of [orgId, otherOrgId]) {
      if (!org) continue;
      for (const table of [
        "risk_sensitivity_analysis",
        "risk_var_calculation",
        "risk_executive_summary",
        "risk_quantification_config",
        "fair_parameters",
        "risk",
        "work_item",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${org}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${org}'`);
    }
    if (managerId) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${managerId}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("keeps only the computable methods in the database enum", async () => {
    const rows = await suClient.unsafe<{ label: string }[]>(
      `SELECT e.enumlabel AS label FROM pg_enum e
         JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'rq_methodology' ORDER BY e.enumsortorder`,
    );
    expect(rows.map((r) => r.label)).toEqual(["monte_carlo", "fair"]);
  });

  it("lists only the organisation's risks with FAIR parameters", async () => {
    asManager();
    const { GET } =
      await import("@/app/api/v1/risk-quantification/fair-risks/route");
    const res = await call(() => GET(json("GET")));
    expect(res.status, await res.clone().text()).toBe(200);
    const { data } = (await res.json()) as { data: Array<{ id: string }> };
    expect(data.map((r) => r.id)).toEqual([quantified]);
  });

  it("stores the risk selection and applies the organisation's method", async () => {
    asManager();
    const { POST } =
      await import("@/app/api/v1/risk-quantification/var-calculations/route");
    const res = await call(() =>
      POST(json("POST", { riskIds: [quantified], entityLabel: "Cyber" })),
    );
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as { data: { id: string } };
    const [row] = await suClient.unsafe<
      {
        risk_ids: string[];
        methodology: string;
        iterations: number;
        status: string;
      }[]
    >(
      `SELECT risk_ids, methodology, iterations, status
         FROM risk_var_calculation WHERE id = '${data.id}'`,
    );
    expect(row).toMatchObject({
      risk_ids: [quantified],
      methodology: "fair",
      iterations: 5000,
      status: "pending",
    });
  });

  it("refuses risks without FAIR parameters, of another organisation, and removed methods", async () => {
    asManager();
    const { POST } =
      await import("@/app/api/v1/risk-quantification/var-calculations/route");
    for (const id of [unquantified, foreign]) {
      const res = await call(() =>
        POST(json("POST", { riskIds: [quantified, id] })),
      );
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({
        detailCode: "rq_risk_not_quantified",
      });
    }
    const hybrid = await call(() =>
      POST(json("POST", { methodology: "hybrid" })),
    );
    expect([400, 422]).toContain(hybrid.status);
  });

  it("queues a sensitivity analysis and keeps its parameters in scope", async () => {
    asManager();
    const { POST: VAR } =
      await import("@/app/api/v1/risk-quantification/var-calculations/route");
    const calcRes = await call(() =>
      VAR(json("POST", { riskIds: [quantified], methodology: "monte_carlo" })),
    );
    const calcId = ((await calcRes.json()) as { data: { id: string } }).data.id;

    const { POST } =
      await import("@/app/api/v1/risk-quantification/sensitivity/route");
    const ok = await call(() =>
      POST(
        json("POST", {
          name: "Drivers",
          varCalculationId: calcId,
          scenariosJson: [
            {
              parameter: "lef",
              label: "Frequency",
              lowValue: 0.5,
              highValue: 2,
            },
            {
              parameter: "lm",
              label: "Ransomware magnitude",
              riskId: quantified,
              lowValue: 0.8,
              highValue: 1.2,
            },
          ],
        }),
      ),
    );
    expect(ok.status, await ok.clone().text()).toBe(201);
    const created = (await ok.json()) as {
      data: { status: string; computedAt: string | null };
    };
    expect(created.data).toMatchObject({ status: "pending", computedAt: null });

    const outside = await call(() =>
      POST(
        json("POST", {
          name: "Out of scope",
          varCalculationId: calcId,
          scenariosJson: [
            {
              parameter: "lm",
              label: "Unscored",
              riskId: unquantified,
              lowValue: 1,
              highValue: 2,
            },
          ],
        }),
      ),
    );
    expect(outside.status).toBe(422);
    expect(await outside.json()).toMatchObject({
      detailCode: "rq_risk_not_in_scope",
    });

    const strayCalc = await call(() =>
      POST(
        json("POST", {
          name: "Stray",
          varCalculationId: "00000000-0000-4000-8000-000000000521",
          scenariosJson: [
            { parameter: "lef", label: "F", lowValue: 1, highValue: 2 },
          ],
        }),
      ),
    );
    expect(strayCalc.status).toBe(422);
    expect(await strayCalc.json()).toMatchObject({
      detailCode: "related_not_in_org",
    });

    const freeText = await call(() =>
      POST(
        json("POST", {
          name: "Free text",
          scenariosJson: [
            { parameter: "headcount", label: "H", lowValue: 1, highValue: 2 },
          ],
        }),
      ),
    );
    expect([400, 422]).toContain(freeText.status);
  });

  it("moves a summary draft -> final -> archived and edits only drafts", async () => {
    asManager();
    const { PATCH } =
      await import("@/app/api/v1/risk-quantification/executive-summaries/[id]/route");
    const patch = (body: unknown) =>
      call(() =>
        PATCH(json("PATCH", body), {
          params: Promise.resolve({ id: summaryId }),
        }),
      );

    const retitle = await patch({ title: "Board report Q3, revised" });
    expect(retitle.status, await retitle.clone().text()).toBe(200);

    const skip = await patch({ status: "archived" });
    expect(skip.status).toBe(409);
    expect(await skip.json()).toMatchObject({
      detailCode: "rq_summary_transition_not_allowed",
    });

    const finalise = await patch({ status: "final" });
    expect(finalise.status, await finalise.clone().text()).toBe(200);

    const edit = await patch({ executiveSummary: "Rewritten afterwards" });
    expect(edit.status).toBe(409);
    expect(await edit.json()).toMatchObject({
      detailCode: "rq_summary_not_draft",
    });

    const back = await patch({ status: "draft" });
    expect(back.status).toBe(409);

    const archive = await patch({ status: "archived" });
    expect(archive.status, await archive.clone().text()).toBe(200);
    const revive = await patch({ status: "final" });
    expect(revive.status).toBe(409);

    const [row] = await suClient.unsafe<
      {
        status: string;
        title: string;
        executive_summary: string | null;
        recommendations: unknown[];
      }[]
    >(
      `SELECT status, title, executive_summary, recommendations
         FROM risk_executive_summary WHERE id = '${summaryId}'`,
    );
    // The status changes left the content alone (they used to empty it).
    expect(row).toMatchObject({
      status: "archived",
      title: "Board report Q3, revised",
      executive_summary: null,
    });
    expect(row!.recommendations).toHaveLength(1);
  });
});
