// [OP-511] Real route-chain test, under the runtime role grc_app, for the
// life of a programme.
//
// THE DEFECTS. (1) The unique index on (org_id, name) counted deleted
// programmes, so a deleted programme's name could never be reused, and the
// route answered 500 because it looked for "unique" in a message Drizzle
// rewrites. (2) Nothing moved a programme out of "planned": the demo showed
// "planned" with nine steps done. (3) The target date was the template's
// estimate even when the last step fell after it.
//
// WHAT THIS TEST PROVES: a second active programme with the same name gets
// 409 and a code; after deleting, the name is free again; the target date is
// not before the last step; the first step taken leaves "planned".

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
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
            name: "OP511 Admin",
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

const SU_URL = process.env.DATABASE_URL!; // [OP-170] enforced by setup-require-roles.ts
const suClient = postgres(SU_URL, { max: 1 });

const suffix = Date.now();
const TEMPLATE_CODE = `op511-${suffix}`;
let orgId = "";
let userId = "";
let templateId = "";

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

/** Runs a route and then what it scheduled with after() — among it the
 *  release of the request's reserved connection. */
async function run<T>(fn: () => Promise<T>): Promise<T> {
  const out = await (requestDbStorage.run(makeBaseStore(), fn) as Promise<T>);
  for (const cb of h.afterCbs.splice(0)) {
    try {
      await cb();
    } catch {
      /* ignore */
    }
  }
  return out;
}

async function create(name: string) {
  const { POST } = await import("@/app/api/v1/programmes/journeys/route");
  return run(
    () =>
      POST(
        new Request("http://localhost/api/v1/programmes/journeys", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            templateCode: TEMPLATE_CODE,
            name,
            startedAt: "2026-09-01",
          }),
        }),
      ) as Promise<Response>,
  );
}

describe("OP-511 programme lifecycle under grc_app", () => {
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
      VALUES ('programme', 'Programme', 'Programmes', 30) ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP511 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op511-${suffix}@test.dev', 'OP511 Admin', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'programme', 'enabled', true);`);

    // Two phases; the DO step requires the last PLAN step, and the steps add
    // up past the template's estimate of 30 days.
    const [tpl] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO programme_template (code, ms_type, name, version, estimated_duration_days)
       VALUES ('${TEMPLATE_CODE}', 'isms', 'OP511 template', '1.0', 30) RETURNING id`,
    );
    templateId = tpl!.id;
    const [plan] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO programme_template_phase (template_id, code, sequence, name, pdca_phase, default_duration_days)
       VALUES ('${templateId}', 'plan', 0, 'Plan', 'plan', 20) RETURNING id`,
    );
    const [doPhase] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO programme_template_phase (template_id, code, sequence, name, pdca_phase, default_duration_days)
       VALUES ('${templateId}', 'do', 1, 'Do', 'do', 10) RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO programme_template_step
        (template_id, phase_id, code, sequence, name, default_duration_days, prerequisite_step_codes)
      VALUES
        ('${templateId}', '${plan!.id}', 'P1', 0, 'First', 15, '[]'::jsonb),
        ('${templateId}', '${plan!.id}', 'P2', 1, 'Second', 15, '["P1"]'::jsonb),
        ('${templateId}', '${doPhase!.id}', 'D1', 2, 'Third', 10, '["P2"]'::jsonb);`);

    h.sessionUserId = userId;
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterAll(async () => {
    // Close the request connections first: a pooled connection the routes
    // used can still hold row locks the cleanup below would wait on.
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "programme_journey_event",
        "programme_journey_subtask",
        "programme_journey_step",
        "programme_journey_phase",
        "programme_journey",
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
    if (templateId) {
      await suClient.unsafe(
        `DELETE FROM programme_template_step WHERE template_id = '${templateId}'`,
      );
      await suClient.unsafe(
        `DELETE FROM programme_template_phase WHERE template_id = '${templateId}'`,
      );
      await suClient.unsafe(
        `DELETE FROM programme_template WHERE id = '${templateId}'`,
      );
    }
    if (userId)
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    await suClient.unsafe(`SET session_replication_role = 'origin'`);
    await suClient.end();
  }, 180_000);

  it("reuses a deleted name, refuses an active duplicate, plans to the last step and starts", async () => {
    const first = await create("ISMS 2027");
    const firstBody = (await first.json()) as {
      data: { journey: { id: string; targetCompletionDate: string } };
    };
    expect(first.status, JSON.stringify(firstBody)).toBe(201);
    const journeyId = firstBody.data.journey.id;
    // P1 15 d, P2 15 d, D1 10 d after P2: due 2026-10-11; the estimate
    // (30 days) would have ended on 2026-10-01.
    expect(firstBody.data.journey.targetCompletionDate).toBe("2026-10-11");

    const duplicate = await create("ISMS 2027");
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({
      detailCode: "programme_name_taken",
    });

    // The first step taken ends "planned".
    const [p1] = await suClient.unsafe<{ id: string }[]>(
      `SELECT id FROM programme_journey_step WHERE journey_id = '${journeyId}' AND code = 'P1'`,
    );
    const { POST: TRANSITION } =
      await import("@/app/api/v1/programmes/journeys/[id]/steps/[stepId]/transition/route");
    const moved = await run(
      () =>
        TRANSITION(
          new Request("http://localhost/x", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ to: "in_progress" }),
          }),
          { params: Promise.resolve({ id: journeyId, stepId: p1!.id }) },
        ) as Promise<Response>,
    );
    expect(moved.status, await moved.clone().text()).toBe(200);
    const [after] = await suClient.unsafe<{ status: string }[]>(
      `SELECT status FROM programme_journey WHERE id = '${journeyId}'`,
    );
    expect(after!.status).not.toBe("planned");

    const { DELETE } =
      await import("@/app/api/v1/programmes/journeys/[id]/route");
    const deleted = await run(
      () =>
        DELETE(new Request("http://localhost/x", { method: "DELETE" }), {
          params: Promise.resolve({ id: journeyId }),
        }) as Promise<Response>,
    );
    expect(deleted.status).toBe(200);

    const again = await create("ISMS 2027");
    expect(again.status, await again.clone().text()).toBe(201);
  });
});
