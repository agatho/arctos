// [OP-531] Real route-chain test, under the runtime role grc_app, for two
// EAM changes:
//
//   - architecture_change_vote carries its own org_id (0534), set by the
//     vote route, isolated by RLS on that column and held to the request's
//     organisation by the composite foreign key (change_request_id, org_id);
//     a user of organisation A can neither read nor create votes on a change
//     request of organisation B, through the routes or directly under
//     grc_app;
//   - the auditor (third line) and the risk manager (second line) read EAM:
//     the read routes answer 200; the write routes still refuse the auditor.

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
            name: "OP531 User",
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
let orgA = "";
let orgB = "";
const users: Record<string, string> = {};
let acrA = "";
let acrB = "";
let elementA = "";
let elementB = "";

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

function as(key: string, orgId: string, ...roles: string[]) {
  h.sessionUserId = users[key]!;
  h.currentOrgId = orgId;
  h.roles = roles.map((role) => ({ orgId, role }));
}

const req = (method: string, path = "/x", body?: unknown) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const call = (fn: () => Promise<Response>) =>
  requestDbStorage.run(makeBaseStore(), fn) as Promise<Response>;

const one = async <T extends Record<string, unknown>>(q: string) =>
  (await suClient.unsafe<T[]>(q))[0]!;

const idParams = (id: string) => ({ params: Promise.resolve({ id }) });

describe("OP-531 EAM change votes and auditor reads under grc_app", () => {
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
      VALUES ('eam', 'EAM', 'EAM', 12)
      ON CONFLICT DO NOTHING`);

    orgA = (
      await one<{ id: string }>(
        `INSERT INTO organization (name, type, country)
         VALUES ('OP531 Org A ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      )
    ).id;
    orgB = (
      await one<{ id: string }>(
        `INSERT INTO organization (name, type, country)
         VALUES ('OP531 Org B ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      )
    ).id;
    for (const key of ["adminA", "auditorA", "riskA", "adminB"]) {
      users[key] = (
        await one<{ id: string }>(
          `INSERT INTO "user" (email, name, password_hash)
           VALUES ('op531-${key}-${suffix}@test.dev', 'OP531 ${key}', 'x') RETURNING id`,
        )
      ).id;
    }
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        ('${users.adminA}', '${orgA}', 'admin'),
        ('${users.auditorA}', '${orgA}', 'auditor'),
        ('${users.riskA}', '${orgA}', 'risk_manager'),
        ('${users.adminB}', '${orgB}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active) VALUES
        ('${orgA}', 'eam', 'enabled', true),
        ('${orgB}', 'eam', 'enabled', true);`);

    acrA = (
      await one<{ id: string }>(
        `INSERT INTO architecture_change_request (org_id, title, description, change_type, status)
         VALUES ('${orgA}', 'Consolidate the warehouse apps', 'Merge two systems', 'modify_element', 'under_review')
         RETURNING id`,
      )
    ).id;
    acrB = (
      await one<{ id: string }>(
        `INSERT INTO architecture_change_request (org_id, title, description, change_type, status)
         VALUES ('${orgB}', 'Foreign request', 'Not yours', 'add_element', 'under_review')
         RETURNING id`,
      )
    ).id;
    await suClient.unsafe(`
      INSERT INTO architecture_change_vote (org_id, change_request_id, user_id, vote, comment)
      VALUES ('${orgB}', '${acrB}', '${users.adminB}', 'reject', 'Foreign vote')`);
    elementA = (
      await one<{ id: string }>(
        `INSERT INTO architecture_element (org_id, name, layer, type)
         VALUES ('${orgA}', 'Warehouse system', 'application', 'application')
         RETURNING id`,
      )
    ).id;
    elementB = (
      await one<{ id: string }>(
        `INSERT INTO architecture_element (org_id, name, layer, type)
         VALUES ('${orgB}', 'Foreign system', 'application', 'application')
         RETURNING id`,
      )
    ).id;
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgA, orgB].filter(Boolean)) {
      for (const table of [
        "architecture_change_vote",
        "architecture_change_request",
        "application_portfolio",
        "architecture_element",
        "eam_homepage_layout",
        "module_config",
        "user_organization_role",
        "audit_log",
      ]) {
        await suClient.unsafe(`DELETE FROM ${table} WHERE org_id = '${id}'`);
      }
      await suClient.unsafe(`DELETE FROM organization WHERE id = '${id}'`);
    }
    for (const id of Object.values(users)) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${id}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("stamps a new vote with the organisation of its change request", async () => {
    as("adminA", orgA, "admin");
    const { POST } =
      await import("@/app/api/v1/eam/change-requests/[id]/vote/route");
    const res = await call(() =>
      POST(
        req("POST", "/x", { vote: "approve", comment: "Fine" }),
        idParams(acrA),
      ),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await res.json()).data.orgId).toBe(orgA);

    // A second vote by the same user updates the row and keeps org_id.
    const again = await call(() =>
      POST(req("POST", "/x", { vote: "defer" }), idParams(acrA)),
    );
    expect(again.status).toBe(200);
    const rows = await suClient.unsafe<{ org_id: string; vote: string }[]>(
      `SELECT org_id, vote FROM architecture_change_vote
        WHERE change_request_id = '${acrA}'`,
    );
    expect(rows).toEqual([{ org_id: orgA, vote: "defer" }]);
  });

  it("refuses a vote on another organisation's change request", async () => {
    as("adminA", orgA, "admin");
    const { POST } =
      await import("@/app/api/v1/eam/change-requests/[id]/vote/route");
    const res = await call(() =>
      POST(req("POST", "/x", { vote: "approve" }), idParams(acrB)),
    );
    expect(res.status).toBe(404);
    const rows = await suClient.unsafe<{ user_id: string }[]>(
      `SELECT user_id FROM architecture_change_vote
        WHERE change_request_id = '${acrB}'`,
    );
    expect(rows).toEqual([{ user_id: users.adminB }]);
  });

  it("does not show another organisation's request or its votes", async () => {
    as("auditorA", orgA, "auditor");
    const { GET } = await import("@/app/api/v1/eam/change-requests/[id]/route");
    const foreign = await call(() => GET(req("GET"), idParams(acrB)));
    expect(foreign.status).toBe(404);

    const own = await call(() => GET(req("GET"), idParams(acrA)));
    expect(own.status, await own.clone().text()).toBe(200);
    const votes = (await own.json()).data.votes as { vote: string }[];
    expect(votes.map((v) => v.vote)).toEqual(["defer"]);
  });

  it("isolates the votes by their own org_id under grc_app", async () => {
    const app = postgres(process.env.APP_DATABASE_URL!, { max: 1 });
    try {
      // Reading: organisation A sees none of B's votes.
      const seen = await app.begin(async (tx) => {
        await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;
        return tx<{ org_id: string; change_request_id: string }[]>`
          SELECT org_id, change_request_id FROM architecture_change_vote
           WHERE change_request_id IN (${acrA}, ${acrB})`;
      });
      expect(seen).toEqual([{ org_id: orgA, change_request_id: acrA }]);

      // Writing a vote stamped with B from A's session: RLS refuses it.
      const asB = await app
        .begin(async (tx) => {
          await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;
          await tx`INSERT INTO architecture_change_vote
                     (org_id, change_request_id, user_id, vote)
                   VALUES (${orgB}, ${acrB}, ${users.adminA}, 'approve')`;
        })
        .then(
          () => "inserted",
          (e: { code?: string }) => e.code,
        );
      expect(asB).toBe("42501");

      // Hanging a vote stamped with A under B's request: the composite
      // foreign key refuses it, although the foreign key check bypasses RLS.
      const underB = await app
        .begin(async (tx) => {
          await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;
          await tx`INSERT INTO architecture_change_vote
                     (org_id, change_request_id, user_id, vote)
                   VALUES (${orgA}, ${acrB}, ${users.adminA}, 'approve')`;
        })
        .then(
          () => "inserted",
          (e: { code?: string }) => e.code,
        );
      expect(underB).toBe("23503");
    } finally {
      await app.end();
    }
    const count = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM architecture_change_vote
        WHERE change_request_id = '${acrB}'`,
    );
    expect(count.n).toBe(1);
  });

  it.each([
    ["auditorA", "auditor"],
    ["riskA", "risk_manager"],
  ])("lets the %s (%s) read EAM", async (key, role) => {
    as(key, orgA, role);
    const reads: Array<[string, string]> = [
      ["@/app/api/v1/eam/elements/route", "/api/v1/eam/elements"],
      [
        "@/app/api/v1/eam/applications/portfolio-quadrant/route",
        "/api/v1/eam/applications/portfolio-quadrant",
      ],
      [
        "@/app/api/v1/eam/applications/lifecycle-timeline/route",
        "/api/v1/eam/applications/lifecycle-timeline",
      ],
      ["@/app/api/v1/eam/diagram/route", "/api/v1/eam/diagram"],
      ["@/app/api/v1/eam/rules/route", "/api/v1/eam/rules"],
      [
        "@/app/api/v1/eam/technologies/radar/route",
        "/api/v1/eam/technologies/radar",
      ],
      ["@/app/api/v1/eam/capabilities/route", "/api/v1/eam/capabilities"],
      ["@/app/api/v1/eam/applications/route", "/api/v1/eam/applications"],
      ["@/app/api/v1/eam/technologies/route", "/api/v1/eam/technologies"],
      ["@/app/api/v1/eam/data-flows/route", "/api/v1/eam/data-flows"],
      ["@/app/api/v1/eam/org-units/route", "/api/v1/eam/org-units"],
      ["@/app/api/v1/eam/keywords/route", "/api/v1/eam/keywords"],
      ["@/app/api/v1/eam/contexts/route", "/api/v1/eam/contexts"],
      ["@/app/api/v1/eam/homepage/route", "/api/v1/eam/homepage"],
      ["@/app/api/v1/eam/spof/route", "/api/v1/eam/spof"],
      ["@/app/api/v1/eam/violations/route", "/api/v1/eam/violations"],
      ["@/app/api/v1/eam/archimate/route", "/api/v1/eam/archimate"],
      ["@/app/api/v1/eam/change-requests/route", "/api/v1/eam/change-requests"],
    ];
    for (const [mod, path] of reads) {
      const { GET } = (await import(mod)) as {
        GET: (r: Request) => Promise<Response>;
      };
      const res = await call(() => GET(req("GET", path)));
      expect(res.status, `${path}: ${await res.clone().text()}`).toBe(200);
    }

    // The application detail page reads these two.
    const { GET: element } =
      await import("@/app/api/v1/eam/elements/[id]/route");
    const { GET: portfolio } =
      await import("@/app/api/v1/eam/applications/[id]/portfolio/route");
    const own = await call(() => element(req("GET"), idParams(elementA)));
    expect(own.status, await own.clone().text()).toBe(200);
    expect((await own.json()).data.name).toBe("Warehouse system");
    const ownPortfolio = await call(() =>
      portfolio(req("GET"), idParams(elementA)),
    );
    expect(ownPortfolio.status).toBe(200);
    const foreign = await call(() => element(req("GET"), idParams(elementB)));
    expect(foreign.status).toBe(404);
  });

  it("clears portfolio fields with null and keeps what the body omits", async () => {
    as("adminA", orgA, "admin");
    const { PUT } =
      await import("@/app/api/v1/eam/applications/[id]/portfolio/route");
    const first = await call(() =>
      PUT(
        req("PUT", "/x", {
          vendorName: "Example Software",
          annualCost: 1200,
          businessValue: 4,
          plannedEol: "2028-12-31",
          lifecycleStatus: "phase_out",
        }),
        idParams(elementA),
      ),
    );
    expect(first.status, await first.clone().text()).toBe(200);

    const cleared = await call(() =>
      PUT(
        req("PUT", "/x", {
          vendorName: null,
          annualCost: null,
          plannedEol: null,
        }),
        idParams(elementA),
      ),
    );
    expect(cleared.status, await cleared.clone().text()).toBe(200);
    const row = await one<{
      vendor_name: string | null;
      annual_cost: string | null;
      planned_eol: string | null;
      business_value: number | null;
      lifecycle_status: string;
    }>(
      `SELECT vendor_name, annual_cost, planned_eol, business_value, lifecycle_status
         FROM application_portfolio WHERE element_id = '${elementA}'`,
    );
    expect(row).toEqual({
      vendor_name: null,
      annual_cost: null,
      planned_eol: null,
      business_value: 4,
      lifecycle_status: "phase_out",
    });

    // A NOT NULL column cannot be cleared.
    const refused = await call(() =>
      PUT(req("PUT", "/x", { lifecycleStatus: null }), idParams(elementA)),
    );
    expect(refused.status).toBe(422);
  });

  it("keeps EAM writes away from the auditor", async () => {
    as("auditorA", orgA, "auditor");
    const { POST: vote } =
      await import("@/app/api/v1/eam/change-requests/[id]/vote/route");
    const voted = await call(() =>
      vote(req("POST", "/x", { vote: "approve" }), idParams(acrA)),
    );
    expect(voted.status).toBe(403);

    const { POST: createElement } =
      await import("@/app/api/v1/eam/elements/route");
    const created = await call(() =>
      createElement(
        req("POST", "/api/v1/eam/elements", {
          name: "Shadow system",
          layer: "application",
          type: "application",
        }),
      ),
    );
    expect(created.status).toBe(403);

    // [OP-537] The homepage layout is the auditor's own record, not
    // architecture data: saving it is allowed.
    const { PUT: saveLayout } = await import("@/app/api/v1/eam/homepage/route");
    const saved = await call(() =>
      saveLayout(req("PUT", "/api/v1/eam/homepage", { widgetConfig: [] })),
    );
    expect(saved.status).toBe(200);

    const n = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM architecture_change_vote
        WHERE change_request_id = '${acrA}' AND user_id = '${users.auditorA}'`,
    );
    expect(n.n).toBe(0);
  });
});
