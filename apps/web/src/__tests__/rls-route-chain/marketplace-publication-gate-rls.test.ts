// [OP-427] Real route-chain test for the marketplace publication gate under
// the runtime role grc_app.
//
// THE DEFECT. The scanner comment said a failed security scan blocks
// publication; the listing status route never looked at the scans, and the
// scan route accepted a version of another organisation.
//
// WHAT THIS TEST PROVES: a listing is published only when the newest
// version has a scan that did not fail, and a scan cannot be requested for
// another organisation's version.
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
const ids: Record<string, string> = {};

type Handler = (...args: unknown[]) => Promise<Response>;

async function publish(listingId: string): Promise<Response> {
  const mod =
    (await import("@/app/api/v1/marketplace/listings/[id]/status/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    `http://localhost/api/v1/marketplace/listings/${listingId}/status`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "published" }),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.PATCH!(req, { params: Promise.resolve({ id: listingId }) }),
  )) as Response;
}

async function requestScan(versionId: string): Promise<Response> {
  const mod =
    (await import("@/app/api/v1/marketplace/security-scans/route")) as unknown as Record<
      string,
      Handler
    >;
  const req = new Request(
    "http://localhost/api/v1/marketplace/security-scans",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versionId }),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

async function one(query: string): Promise<string> {
  const [row] = await suClient.unsafe<{ id: string }[]>(query);
  return row!.id;
}

async function listingWithVersion(org: string, key: string): Promise<void> {
  const publisher =
    await one(`INSERT INTO marketplace_publisher (org_id, name, slug)
    VALUES ('${org}', 'OP427 publisher ${key}', 'op427-pub-${key}-${suffix}') RETURNING id`);
  ids[`${key}Listing`] = await one(`INSERT INTO marketplace_listing
      (org_id, publisher_id, category_id, name, slug, summary, status)
    VALUES ('${org}', '${publisher}', '${ids.category}', 'OP427 ${key}',
            'op427-${key}-${suffix}', 'Gate test', 'pending_review') RETURNING id`);
  ids[`${key}Version`] = await one(`INSERT INTO marketplace_version
      (org_id, listing_id, version, package_url)
    VALUES ('${org}', '${ids[`${key}Listing`]}', '1.0.0',
            'https://packages.example.com/op427.tgz') RETURNING id`);
}

async function scan(key: string, status: string): Promise<void> {
  await suClient.unsafe(`INSERT INTO marketplace_security_scan (org_id, version_id, scan_status)
    VALUES ('${orgId}', '${ids[`${key}Version`]}', '${status}')`);
}

describe("OP-427 marketplace publication needs a security scan that did not fail", () => {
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
    orgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP427 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    otherOrgId = await one(`INSERT INTO organization (name, type, country)
      VALUES ('OP427 Other ${suffix}', 'subsidiary', 'DEU') RETURNING id`);
    userId = await one(`INSERT INTO "user" (email, name, password_hash)
      VALUES ('op427-${suffix}@test.dev', 'OP427 admin', 'x') RETURNING id`);
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');`);
    ids.category =
      await one(`INSERT INTO marketplace_category (name, slug, category_type)
      VALUES ('OP427 category', 'op427-cat-${suffix}', 'connector') RETURNING id`);
    for (const key of ["unscanned", "failed", "passed"]) {
      await listingWithVersion(orgId, key);
    }
    await listingWithVersion(otherOrgId, "foreign");
    await scan("failed", "failed");
    await scan("passed", "passed");

    h.sessionUserId = userId;
    h.sessionEmail = `op427-${suffix}@test.dev`;
    h.sessionName = "OP427 admin";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const org of [orgId, otherOrgId].filter(Boolean)) {
      for (const table of [
        "marketplace_security_scan",
        "marketplace_version",
        "marketplace_listing",
        "marketplace_publisher",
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
    if (ids.category)
      await suClient.unsafe(
        `DELETE FROM marketplace_category WHERE id = '${ids.category}'`,
      );
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses to publish a listing whose newest version has no scan", async () => {
    const res = await publish(ids.unscannedListing!);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(
      /no security scan/,
    );
  });

  it("refuses to publish a listing whose scan failed", async () => {
    const res = await publish(ids.failedListing!);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/failed/);
  });

  it("publishes a listing whose scan passed", async () => {
    const res = await publish(ids.passedListing!);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(
      ((await res.json()) as { data: { status: string } }).data.status,
    ).toBe("published");
  });

  it("does not accept a scan request for another organisation's version", async () => {
    expect((await requestScan(ids.foreignVersion!)).status).toBe(422);
    const ok = await requestScan(ids.unscannedVersion!);
    expect(ok.status, await ok.clone().text()).toBe(201);
  });
});
