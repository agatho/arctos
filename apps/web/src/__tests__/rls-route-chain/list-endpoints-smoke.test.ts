// [ARCTOS-FULL-2026-08-31 · OP-058] Runtime smoke over the large
// list endpoints — the missing evidence for the 1,170-route transformation.
//
// What happened. `E2E-TRIAGE.md` C-01: 1,170 of the 1,362 route files called
// `withAuth(` without being wrapped in `withErrorHandler`. Only the
// wrapper opens the `requestDbStorage.run()` frame to which `withAuth` binds the
// org-pinned connection (`lib/api.ts:184`); without it the
// handler reads from the context-less pool, RLS filters every row, and the endpoint
// answers **200 with `{"data":[],"total":0}`**. That is the most dangerous
// failure mode of this product: an error that looks like a data set.
//
// 1,168 files were then wrapped mechanically. §7.5 of the same report
// records what was missing afterwards: "All are wrapped, but none was checked at
// runtime. … Nevertheless, after the build a smoke run over
// the large list endpoints belongs here before the result counts as confirmed."
//
// Why a unit test cannot do this. `all-routes-auth-smoke.test.ts`
// checks all 1,370 routes — but with a mocked `@/lib/api`, a mocked `@grc/db`
// and without a session. It proves that an unauthenticated call gets 401,
// and can say nothing about the success path: the defect lay exactly where
// everything "worked" and still nothing came back.
//
// What this file does. It drives the same chain as a browser —
// `withErrorHandler → withAuth → establishRequestScopedContext → requireModule
// → the route's db reads` — against a real database, as role `grc_app`
// (not superuser, RLS armed), inside an outer
// `requestDbStorage.run()` frame that reproduces the async context condition of the Next App
// Router (for the reasoning see `risks-route-rls.test.ts`).
//
// The assurance is deliberately "at least one row", not "status 200":
// **200 was the defect.** A smoke that only checks the status code would have been
// completely blind to C-01.

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import {
  db,
  organization,
  user,
  userOrganizationRole,
  moduleConfig,
  moduleDefinition,
  requestClient,
  requestDbStorage,
  baseDb,
  schema,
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
            email: "op058@test.dev",
            name: "OP-058 Smoke",
            roles: h.roles,
          },
        }
      : null,
}));

vi.mock("@grc/auth/context", () => ({
  getCurrentOrgId: async () => h.currentOrgId || null,
}));

// `after()` does not exist in the test runner; the release of the reserved
// connection is collected and processed after each test.
vi.mock("next/server", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    after: (fn: () => unknown | Promise<unknown>) => {
      h.afterCbs.push(fn);
    },
  };
});

const SU_URL = process.env.DATABASE_URL!; // [OP-170] no fallback value: setup-require-roles.ts enforces it
const suClient = postgres(SU_URL, { max: 1 });
const adminDb = drizzle(suClient, { schema });

const suffix = Date.now();
let orgAId = "";
let orgBId = "";
let userAId = "";

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

/**
 * A list endpoint as this file drives it.
 *
 * `orgField` is optional because not every projection includes `orgId`
 * (`/users` returns a picker projection). Where the field is missing, the
 * tenant statement is left to the RLS suite and only the
 * runtime statement stands here — precisely delimited instead of silently omitted.
 */
interface ListEndpoint {
  readonly name: string;
  readonly load: () => Promise<{
    GET: (req: Request, ctx: never) => Promise<Response>;
  }>;
  readonly url: string;
  /** Module that `requireModule` demands. */
  readonly module?: string;
  /** Field of the row that carries the organisation. */
  readonly orgField?: string;
}

// The selection follows the report's wording ("the large
// list endpoints"): per module the list that fills the module's start page,
// plus the three module-less cross lists and the audit trail. Eleven endpoints across
// seven modules and four different read forms — ORM select with `count()`
// (risks, controls, documents, processes, findings, vendors, assets,
// work-items, incidents), raw `db.execute` SQL (users) and the
// descendant-scope query on `audit_log`, whose table is the only one to carry
// diverging GRANTs (migration 0407).
const ENDPOINTS: readonly ListEndpoint[] = [
  {
    name: "GET /api/v1/risks",
    load: () => import("@/app/api/v1/risks/route"),
    url: "http://localhost/api/v1/risks",
    module: "erm",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/controls",
    load: () => import("@/app/api/v1/controls/route"),
    url: "http://localhost/api/v1/controls",
    module: "ics",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/findings",
    load: () => import("@/app/api/v1/findings/route"),
    url: "http://localhost/api/v1/findings",
    module: "ics",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/documents",
    load: () => import("@/app/api/v1/documents/route"),
    url: "http://localhost/api/v1/documents",
    module: "dms",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/processes",
    load: () => import("@/app/api/v1/processes/route"),
    url: "http://localhost/api/v1/processes",
    module: "bpm",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/vendors",
    load: () => import("@/app/api/v1/vendors/route"),
    url: "http://localhost/api/v1/vendors",
    module: "tprm",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/isms/incidents",
    load: () => import("@/app/api/v1/isms/incidents/route"),
    url: "http://localhost/api/v1/isms/incidents",
    module: "isms",
  },
  {
    name: "GET /api/v1/assets",
    load: () => import("@/app/api/v1/assets/route"),
    url: "http://localhost/api/v1/assets",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/work-items",
    load: () => import("@/app/api/v1/work-items/route"),
    url: "http://localhost/api/v1/work-items",
    orgField: "orgId",
  },
  {
    name: "GET /api/v1/users",
    load: () => import("@/app/api/v1/users/route"),
    url: "http://localhost/api/v1/users",
  },
  {
    name: "GET /api/v1/audit-log",
    load: () => import("@/app/api/v1/audit-log/route"),
    url: "http://localhost/api/v1/audit-log",
  },
];

interface ListBody {
  data: Array<Record<string, unknown>>;
  pagination?: { total: number };
}

async function callList(endpoint: ListEndpoint): Promise<{
  status: number;
  body: ListBody;
}> {
  const mod = await endpoint.load();
  const req = new Request(endpoint.url, { method: "GET" });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    mod.GET(req, undefined as never),
  )) as Response;
  const body =
    res.status === 200 ? ((await res.json()) as ListBody) : { data: [] };
  return { status: res.status, body };
}

/** Raw INSERT as superuser, without ORM schema binding. */
async function insertRow(
  table: string,
  values: Record<string, string | number | boolean>,
): Promise<void> {
  const cols = Object.keys(values)
    .map((c) => `"${c}"`)
    .join(", ");
  const params = Object.values(values);
  const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
  await suClient.unsafe(
    `INSERT INTO public."${table}" (${cols}) VALUES (${placeholders})`,
    params,
  );
}

describe("OP-058 · runtime smoke over the large list endpoints", () => {
  beforeAll(async () => {
    await suClient.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
      -- Counterpart to the blanket GRANT: the Auth.js token tables are
      -- deny-all since 0392 and the materialized views are locked for the
      -- runtime role since 0393. Without this REVOKE this test lifts both
      -- controls permanently and the RLS system test turns red afterwards —
      -- measured on 2026-09-01, see risks-route-rls.test.ts.
      REVOKE ALL ON public.session, public.account, public.verification_token
        FROM grc_app;
      REVOKE INSERT, UPDATE, DELETE ON public.audit_log FROM grc_app;
      DO $revoke_mv$ DECLARE r record; BEGIN
        FOR r IN SELECT c.relname FROM pg_class c
                   JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relkind = 'm' LOOP
          EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', r.relname);
        END LOOP;
      END $revoke_mv$;
    `);

    for (const [key, name] of [
      ["erm", "Enterprise Risk Management"],
      ["ics", "Internal Control System"],
      ["dms", "Document Management"],
      ["bpm", "Business Process Management"],
      ["tprm", "Third Party Risk Management"],
      ["isms", "Information Security Management"],
    ] as const) {
      await adminDb
        .insert(moduleDefinition)
        .values({
          moduleKey: key,
          displayNameDe: name,
          displayNameEn: name,
          navOrder: 1,
        })
        .onConflictDoNothing();
    }

    const [orgA] = await adminDb
      .insert(organization)
      .values({
        name: `OP058 Org A ${suffix}`,
        type: "subsidiary",
        country: "DEU",
      })
      .returning({ id: organization.id });
    const [orgB] = await adminDb
      .insert(organization)
      .values({
        name: `OP058 Org B ${suffix}`,
        type: "subsidiary",
        country: "AUT",
      })
      .returning({ id: organization.id });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const [uA] = await adminDb
      .insert(user)
      .values({
        email: `op058-${suffix}@test.dev`,
        name: "OP-058 Smoke",
        passwordHash: "x",
      })
      .returning({ id: user.id });
    userAId = uA.id;
    await adminDb
      .insert(userOrganizationRole)
      .values({ userId: userAId, orgId: orgAId, role: "admin" });

    await adminDb.insert(moduleConfig).values(
      (["erm", "ics", "dms", "bpm", "tprm", "isms"] as const).flatMap((key) =>
        [orgAId, orgBId].map((org) => ({
          orgId: org,
          moduleKey: key,
          uiStatus: "enabled" as const,
          isDataActive: true,
        })),
      ),
    );

    // One row per tenant in every table read. Org B's row
    // is not decoration: without it, "only own rows" would be satisfied even
    // if there were no foreign rows at all.
    for (const org of [orgAId, orgBId]) {
      const tag = org === orgAId ? "A" : "B";
      await insertRow("risk", {
        org_id: org,
        title: `OP058 Risk ${tag} ${suffix}`,
        risk_category: "operational",
        risk_source: "erm",
      });
      await insertRow("control", {
        org_id: org,
        title: `OP058 Control ${tag} ${suffix}`,
        control_type: "preventive",
      });
      await insertRow("finding", {
        org_id: org,
        title: `OP058 Finding ${tag} ${suffix}`,
        severity: "observation",
      });
      await insertRow("document", {
        org_id: org,
        title: `OP058 Document ${tag} ${suffix}`,
      });
      await insertRow("process", {
        org_id: org,
        name: `OP058 Process ${tag} ${suffix}`,
      });
      await insertRow("vendor", {
        org_id: org,
        name: `OP058 Vendor ${tag} ${suffix}`,
      });
      await insertRow("asset", {
        org_id: org,
        name: `OP058 Asset ${tag} ${suffix}`,
      });
      await insertRow("work_item", {
        org_id: org,
        type_key: "process",
        name: `OP058 WorkItem ${tag} ${suffix}`,
      });
      await insertRow("security_incident", {
        org_id: org,
        element_id: `OP058-${tag}-${suffix % 100000}`,
        title: `OP058 Incident ${tag} ${suffix}`,
      });
      // The audit trail is written via the SECURITY DEFINER function
      // that migration 0407 provides as the only write path — not via
      // INSERT. A test setup that bypasses the chain then checks a
      // table that does not exist like that in production.
      await suClient.unsafe(
        `SELECT set_config('app.current_org_id', $1, false),
                set_config('app.current_user_id', $2, false)`,
        [org, userAId],
      );
      await suClient.unsafe(
        `SELECT write_audit_entry($1::uuid, $2::uuid, NULL, NULL, 'process',
                                  NULL, $3::text, 'update', 'op058_smoke',
                                  NULL, NULL, NULL)`,
        [org, userAId, `OP058 Audit ${tag} ${suffix}`],
      );
    }
    await suClient.unsafe(
      `SELECT set_config('app.current_org_id', '', false),
              set_config('app.current_user_id', '', false)`,
    );

    h.sessionUserId = userAId;
    h.currentOrgId = orgAId;
    h.roles = [{ orgId: orgAId, role: "admin" }];
  }, 180_000);

  afterEach(async () => {
    const cbs = h.afterCbs.splice(0);
    for (const cb of cbs) {
      try {
        await cb();
      } catch {
        /* ignore */
      }
    }
  });

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const table of [
      "audit_log",
      "security_incident",
      "work_item",
      "asset",
      "vendor",
      "process",
      "document",
      "finding",
      "control",
      "risk",
      "module_config",
      "user_organization_role",
    ]) {
      try {
        await suClient.unsafe(
          `DELETE FROM public."${table}" WHERE org_id IN ($1, $2)`,
          [orgAId, orgBId],
        );
      } catch {
        /* append-only guard — the row stays, it bothers nobody */
      }
    }
    await suClient.unsafe(`DELETE FROM "user" WHERE id = $1`, [userAId]);
    await suClient.unsafe(`DELETE FROM organization WHERE id IN ($1, $2)`, [
      orgAId,
      orgBId,
    ]);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  }, 180_000);

  for (const endpoint of ENDPOINTS) {
    it(`${endpoint.name} returns the tenant's rows`, async () => {
      const { status, body } = await callList(endpoint);

      expect(status, `${endpoint.name} answered ${status}`).toBe(200);
      expect(Array.isArray(body.data)).toBe(true);

      // The actual statement. C-01 answered here with 200 and `[]`; an
      // empty list is therefore the failure case, not the edge case.
      //
      // [measured 2026-09-03] What this assurance actually holds is the
      // **establishment of the tenant-bound context**, not the mere
      // presence of `withErrorHandler`: if you take the wrapper away from a route
      // here, the test stays green, because this file's outer
      // `requestDbStorage.run()` frame supplies the same store
      // the wrapper would open. It turns red as soon as
      // `establishRequestScopedContext` no longer hits the store — then
      // all eleven endpoints return 200 with 0 rows. That is exactly C-01.
      expect(
        body.data.length,
        `${endpoint.name} returned 0 rows. That is exactly what C-01 looked like: the ` +
          `handler ran without request-scoped context, RLS filtered everything, and ` +
          `the endpoint reported an empty data set instead of an error. ` +
          `Check: does establishRequestScopedContext (lib/api.ts) still bind the ` +
          `reserved connection to the ALS frame, and does ` +
          `withErrorHandler still open that frame?`,
      ).toBeGreaterThan(0);

      if (body.pagination) {
        expect(body.pagination.total).toBeGreaterThan(0);
      }

      if (endpoint.orgField) {
        const foreign = body.data.filter(
          (row) => row[endpoint.orgField!] !== orgAId,
        );
        expect(
          foreign,
          `${endpoint.name} returned rows of other tenants`,
        ).toEqual([]);
      }
    }, 180_000);
  }

  // The cross-check of the assurance above: the same call without a session must
  // be 401. Otherwise "at least one row" could also come from a route
  // that does not check at all who is asking.
  it("the same endpoints answer 401 without a session", async () => {
    const previousUser = h.sessionUserId;
    const previousOrg = h.currentOrgId;
    h.sessionUserId = "";
    h.currentOrgId = null;
    try {
      const statuses: Record<string, number> = {};
      for (const endpoint of ENDPOINTS) {
        const mod = await endpoint.load();
        const res = (await requestDbStorage.run(makeBaseStore(), () =>
          mod.GET(
            new Request(endpoint.url, { method: "GET" }),
            undefined as never,
          ),
        )) as Response;
        statuses[endpoint.name] = res.status;
      }
      const notRejected = Object.entries(statuses).filter(
        ([, code]) => code !== 401 && code !== 403,
      );
      expect(notRejected).toEqual([]);
    } finally {
      h.sessionUserId = previousUser;
      h.currentOrgId = previousOrg;
    }
  }, 180_000);
});
