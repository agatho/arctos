// [OP-382] Real route-chain test for POST /api/v1/control-testing/checklists/generate
// and /scripts/generate under the non-superuser runtime role grc_app.
//
// THE DEFECT. Both routes stored the same content for every control and
// marked it as AI-generated (script: model "default", confidence 85 %)
// without calling a model; the control id was not checked against the
// organisation.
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
  ai: vi.fn(),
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

// The model call is replaced; everything around it (control lookup,
// storage, error mapping) runs for real.
vi.mock("@grc/ai", async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, aiCompleteGoverned: h.ai };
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
let controlId = "";
let foreignControlId = "";

type Handler = (...args: unknown[]) => Promise<Response>;

const disclosure = {
  feature: "x",
  aiGenerated: true,
  provider: "ollama",
  model: "llama3.1:8b",
  processing: "local",
  processingCountry: "DE",
  processingController: "operator",
};

async function generate(kind: "checklists" | "scripts", body: unknown) {
  const mod = (kind === "checklists"
    ? await import("@/app/api/v1/control-testing/checklists/generate/route")
    : await import("@/app/api/v1/control-testing/scripts/generate/route")) as unknown as Record<
    string,
    Handler
  >;
  const req = new Request(
    `http://localhost/api/v1/control-testing/${kind}/generate`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return (await requestDbStorage.run(makeBaseStore(), () =>
    mod.POST!(req),
  )) as Response;
}

describe("OP-382 control-test checklists and scripts come from the model", () => {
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
      VALUES ('ics', 'IKS', 'ICS', 4) ON CONFLICT DO NOTHING`);

    const ids: string[] = [];
    for (const name of ["OP382 Org", "OP382 Other Org"]) {
      const [o] = await suClient.unsafe<{ id: string }[]>(
        `INSERT INTO organization (name, type, country)
         VALUES ('${name} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
      );
      ids.push(o!.id);
    }
    [orgId, otherOrgId] = ids as [string, string];
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op382-${suffix}@test.dev', 'OP382 Control Owner', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'control_owner');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'ics', 'enabled', true);`);
    const [c] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO control (org_id, title, description, control_type)
       VALUES ('${orgId}', 'Quarterly access recertification',
               'Department heads confirm the access rights of their staff every quarter.',
               'detective') RETURNING id`,
    );
    controlId = c!.id;
    const [fc] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO control (org_id, title, control_type)
       VALUES ('${otherOrgId}', 'Foreign control', 'preventive') RETURNING id`,
    );
    foreignControlId = fc!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op382-${suffix}@test.dev`;
    h.sessionName = "OP382 Control Owner";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "control_owner" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const id of [orgId, otherOrgId]) {
      if (!id) continue;
      for (const table of [
        "control_test_checklist",
        "control_test_script",
        "control",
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
    if (userId) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("refuses another organisation's control without asking the model", async () => {
    h.ai.mockReset();
    const res = await generate("checklists", { controlId: foreignControlId });
    expect(res.status).toBe(404);
    expect(h.ai).not.toHaveBeenCalled();
  });

  it("stores the checklist the model returned for this control", async () => {
    h.ai.mockReset();
    h.ai.mockResolvedValue({
      data: {
        items: [
          {
            question:
              "Did every department head confirm the access list for Q3?",
            guidance:
              "Compare the recertification log with the department list.",
            evidenceRequired: true,
          },
          {
            question: "Were removals requested in the review carried out?",
            evidenceRequired: true,
          },
        ],
      },
      provider: "ollama",
      model: "llama3.1:8b",
      disclosure,
    });
    const res = await generate("checklists", { controlId, locale: "en" });
    expect(res.status, await res.clone().text()).toBe(201);

    const call = h.ai.mock.calls[0]![0] as {
      feature: string;
      entityId: string;
      messages: Array<{ content: string }>;
    };
    expect(call.feature).toBe("control_testing.generate_checklist");
    expect(call.entityId).toBe(controlId);
    expect(JSON.stringify(call.messages)).toContain(
      "Quarterly access recertification",
    );

    const [row] = await suClient.unsafe<
      {
        items: Array<{ question: string }>;
        total_items: number;
        ai_generated: boolean;
      }[]
    >(
      `SELECT items, total_items, ai_generated FROM control_test_checklist
        WHERE control_id = '${controlId}'`,
    );
    expect(row!.total_items).toBe(2);
    expect(row!.items[0]!.question).toContain("department head");
    expect(row!.ai_generated).toBe(true);
  });

  it("stores the script with the model that wrote it and no invented confidence", async () => {
    h.ai.mockReset();
    h.ai.mockResolvedValue({
      data: {
        name: "Q3 access recertification test",
        description:
          "Establishes that the quarterly review happened and was acted on.",
        steps: [
          {
            instruction: "Export the recertification log for Q3.",
            expectedResult: "One signed entry per department.",
            isAutomated: true,
          },
          {
            instruction: "Sample five removals and check the directory.",
            expectedResult: "All five accounts are disabled.",
            isAutomated: false,
          },
        ],
      },
      provider: "ollama",
      model: "llama3.1:8b",
      disclosure,
    });
    const res = await generate("scripts", { controlId, testType: "hybrid" });
    expect(res.status, await res.clone().text()).toBe(201);
    const [row] = await suClient.unsafe<
      {
        name: string;
        ai_model: string;
        ai_confidence: string | null;
        script_content: string;
        steps: unknown[];
      }[]
    >(
      `SELECT name, ai_model, ai_confidence, script_content, steps
         FROM control_test_script WHERE control_id = '${controlId}'`,
    );
    expect(row).toMatchObject({
      name: "Q3 access recertification test",
      ai_model: "llama3.1:8b",
      ai_confidence: null,
    });
    expect(row!.steps).toHaveLength(2);
    expect(row!.script_content).toContain("Sample five removals");
  });

  it("reports a missing AI provider and stores nothing", async () => {
    h.ai.mockReset();
    const { AiPolicyViolationError } = (await import("@grc/ai")) as unknown as {
      AiPolicyViolationError: new (a: {
        code: string;
        message: string;
      }) => Error;
    };
    h.ai.mockRejectedValue(
      new AiPolicyViolationError({
        code: "no_provider_configured",
        message: "No AI provider is configured.",
      }),
    );
    const before = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM control_test_script WHERE org_id = '${orgId}'`,
    );
    const res = await generate("scripts", { controlId });
    expect(res.status).toBe(503);
    const after = await suClient.unsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM control_test_script WHERE org_id = '${orgId}'`,
    );
    expect(after[0]!.n).toBe(before[0]!.n);
  });
});
