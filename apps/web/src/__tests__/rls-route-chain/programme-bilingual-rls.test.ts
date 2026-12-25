// [OP-533] Real route-chain test, under the runtime role grc_app, for the
// bilingual programme templates.
//
// THE DEFECT. The programme templates were German only, in the columns the
// platform reserves for English, and instantiation copied that one language:
// an English reader saw every phase, step and subtask of a programme in
// German.
//
// WHAT THIS TEST PROVES: the templates list returns both languages;
// instantiation copies English and German into the journey's phases, steps
// and subtasks; the steps route returns both; a subtask title sent back
// unchanged in either language is no edit, and a changed title replaces both
// languages so the user's text shows to every reader.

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
            name: "OP533 Admin",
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
const TEMPLATE_CODE = `op533-${suffix}`;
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

describe("OP-533 bilingual programme templates under grc_app", () => {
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
       VALUES ('OP533 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op533-${suffix}@test.dev', 'OP533 Admin', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'admin');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'programme', 'enabled', true);`);

    const [tpl] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO programme_template
         (code, ms_type, name, name_de, description, description_de, version, estimated_duration_days)
       VALUES ('${TEMPLATE_CODE}', 'isms', 'Bilingual template', 'Zweisprachige Vorlage',
               'Template description', 'Beschreibung der Vorlage', '1.0', 30)
       RETURNING id`,
    );
    templateId = tpl!.id;
    const [phase] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO programme_template_phase
         (template_id, code, sequence, name, name_de, pdca_phase, default_duration_days)
       VALUES ('${templateId}', 'plan', 0, 'Planning', 'Planung', 'plan', 20) RETURNING id`,
    );
    const [step] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO programme_template_step
         (template_id, phase_id, code, sequence, name, name_de, description, description_de,
          default_duration_days)
       VALUES ('${templateId}', '${phase!.id}', 'P1', 0, 'Risk treatment plan',
               'Risikobehandlungsplan', 'Plan the treatment.', 'Behandlung planen.', 15)
       RETURNING id`,
    );
    await suClient.unsafe(`
      INSERT INTO programme_template_subtask
        (template_step_id, sequence, title, title_de, description, description_de)
      VALUES ('${step!.id}', 1, 'Draft the plan', 'Plan entwerfen',
              'First draft.', 'Erster Entwurf.');`);

    h.sessionUserId = userId;
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "admin" }];
  });

  afterAll(async () => {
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
        `DELETE FROM programme_template_subtask WHERE template_step_id IN
           (SELECT id FROM programme_template_step WHERE template_id = '${templateId}')`,
      );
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

  it("lists, instantiates and returns the templates in both languages", async () => {
    const { GET: LIST } =
      await import("@/app/api/v1/programmes/templates/route");
    const listed = await run(
      () =>
        LIST(
          new Request("http://localhost/api/v1/programmes/templates"),
        ) as Promise<Response>,
    );
    expect(listed.status, await listed.clone().text()).toBe(200);
    const templates = (
      (await listed.json()) as {
        data: Array<{ code: string; nameDe: string | null; name: string }>;
      }
    ).data;
    expect(templates.find((t) => t.code === TEMPLATE_CODE)).toMatchObject({
      name: "Bilingual template",
      nameDe: "Zweisprachige Vorlage",
    });
    // The lazy seed ran under grc_app: the standard templates are there, in
    // both languages.
    const iso = templates.find((t) => t.code === "iso27001-2022");
    expect(iso?.nameDe).toBe("ISO/IEC 27001:2022 — ISMS-Einführung");
    expect(iso?.name).toBe("ISO/IEC 27001:2022 — ISMS implementation");

    const { POST } = await import("@/app/api/v1/programmes/journeys/route");
    const created = await run(
      () =>
        POST(
          new Request("http://localhost/api/v1/programmes/journeys", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              templateCode: TEMPLATE_CODE,
              name: "OP533 programme",
              startedAt: "2026-09-01",
            }),
          }),
        ) as Promise<Response>,
    );
    const createdBody = (await created.json()) as {
      data: { journey: { id: string } };
    };
    expect(created.status, JSON.stringify(createdBody)).toBe(201);
    const journeyId = createdBody.data.journey.id;

    const [phase] = await suClient.unsafe<{ name: string; name_de: string }[]>(
      `SELECT name, name_de FROM programme_journey_phase WHERE journey_id = '${journeyId}'`,
    );
    expect(phase).toEqual({ name: "Planning", name_de: "Planung" });
    const [step] = await suClient.unsafe<
      {
        id: string;
        name: string;
        name_de: string;
        description: string;
        description_de: string;
      }[]
    >(
      `SELECT id, name, name_de, description, description_de
         FROM programme_journey_step WHERE journey_id = '${journeyId}'`,
    );
    expect(step).toMatchObject({
      name: "Risk treatment plan",
      name_de: "Risikobehandlungsplan",
      description: "Plan the treatment.",
      description_de: "Behandlung planen.",
    });
    const [sub] = await suClient.unsafe<
      {
        id: string;
        title: string;
        title_de: string;
        description: string;
        description_de: string;
      }[]
    >(
      `SELECT id, title, title_de, description, description_de
         FROM programme_journey_subtask WHERE journey_step_id = '${step!.id}'`,
    );
    expect(sub).toMatchObject({
      title: "Draft the plan",
      title_de: "Plan entwerfen",
      description: "First draft.",
      description_de: "Erster Entwurf.",
    });

    const { GET: STEPS } =
      await import("@/app/api/v1/programmes/journeys/[id]/steps/route");
    const steps = await run(
      () =>
        STEPS(new Request("http://localhost/x"), {
          params: Promise.resolve({ id: journeyId }),
        }) as Promise<Response>,
    );
    expect(steps.status).toBe(200);
    expect(
      ((await steps.json()) as { data: Array<{ nameDe: string }> }).data[0],
    ).toMatchObject({ nameDe: "Risikobehandlungsplan" });

    const { PATCH } =
      await import("@/app/api/v1/programmes/journeys/[id]/steps/[stepId]/subtasks/[subtaskId]/route");
    const patch = (body: Record<string, unknown>) =>
      run(
        () =>
          PATCH(
            new Request("http://localhost/x", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            }),
            {
              params: Promise.resolve({
                id: journeyId,
                stepId: step!.id,
                subtaskId: sub!.id,
              }),
            },
          ) as Promise<Response>,
      );
    const readSub = async () =>
      (
        await suClient.unsafe<
          {
            title: string;
            title_de: string | null;
            description_de: string | null;
          }[]
        >(
          `SELECT title, title_de, description_de FROM programme_journey_subtask WHERE id = '${sub!.id}'`,
        )
      )[0];

    // A German reader's form sends the German title back unchanged.
    const unchanged = await patch({ title: "Plan entwerfen", ownerId: userId });
    expect(unchanged.status, await unchanged.clone().text()).toBe(200);
    expect(await readSub()).toEqual({
      title: "Draft the plan",
      title_de: "Plan entwerfen",
      description_de: "Erster Entwurf.",
    });

    // A changed title is the user's own, shown in every language.
    const edited = await patch({ title: "Our own wording" });
    expect(edited.status, await edited.clone().text()).toBe(200);
    expect(await readSub()).toEqual({
      title: "Our own wording",
      title_de: null,
      description_de: "Erster Entwurf.",
    });
  });

  it("creates a remediation programme from a finding in both languages", async () => {
    const { POST } =
      await import("@/app/api/v1/programmes/reverse-from-finding/route");
    const res = await run(
      () =>
        POST(
          new Request("http://localhost/x", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              findingTitle: "Awareness gap",
              severity: "major",
            }),
          }),
        ) as Promise<Response>,
    );
    const body = (await res.json()) as {
      data: { journey: { id: string; name: string; description: string } };
    };
    expect(res.status, JSON.stringify(body)).toBe(201);
    // The programme's own text in the organisation's language (German by
    // default), with the severity as a word, not a code.
    expect(body.data.journey.name).toBe("Behebung: Awareness gap");
    expect(body.data.journey.description).toContain("schwerwiegend");

    const journeyId = body.data.journey.id;
    const [phase] = await suClient.unsafe<{ name: string; name_de: string }[]>(
      `SELECT name, name_de FROM programme_journey_phase WHERE journey_id = '${journeyId}'`,
    );
    expect(phase).toEqual({ name: "Remediation", name_de: "Behebung" });
    const [rc1] = await suClient.unsafe<
      { id: string; name: string; name_de: string }[]
    >(
      `SELECT id, name, name_de FROM programme_journey_step
        WHERE journey_id = '${journeyId}' AND code = 'RC-1'`,
    );
    expect(rc1).toMatchObject({
      name: "Root cause analysis (5 whys)",
      name_de: "Ursachenanalyse (5-Why)",
    });
    const subs = await suClient.unsafe<{ title: string; title_de: string }[]>(
      `SELECT title, title_de FROM programme_journey_subtask
        WHERE journey_step_id = '${rc1!.id}' ORDER BY sequence`,
    );
    expect(subs[0]).toEqual({
      title: "Perform a 5-whys analysis",
      title_de: "5-Why-Analyse durchführen",
    });
  });
});
