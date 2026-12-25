// [OP-540] Real route-chain test, under the non-superuser runtime role
// grc_app (RLS forced), for the AI Act write routes that attach a record to
// an AI system.
//
// THE DEFECT. The routes took `ai_system_id` / `aiSystemId` from the body and
// inserted it. RLS filters reads, but a foreign-key check does not go through
// it: the id of another organisation's AI system was accepted, and an id that
// does not exist ended in a foreign-key violation instead of a clear answer.
// Now every route answers 404 for a system that is not a live AI system of
// the caller's organisation, and writes nothing.
//
// Also covered: the Art. 5 and QMS lists name the system (code and name)
// instead of its id and the screening list carries the screening date; an
// authority communication keeps the date the user entered (sent_at or
// received_at by direction, read back as communication_date); the option
// values the pages offer (incident status "mitigated", corrective action
// "decommission", penalty "market_restriction", direction "incoming") are
// accepted.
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
let foreignOrgId = "";
let userId = "";
let ownSystemId = "";
let foreignSystemId = "";
const UNKNOWN_SYSTEM_ID = "0b5e0540-0000-4000-8000-000000000540";

const AI_TABLES = [
  "ai_provider_qms",
  "ai_prohibited_screening",
  "ai_corrective_action",
  "ai_authority_communication",
  "ai_penalty",
  "ai_incident",
  "ai_fria",
  "ai_conformity_assessment",
  "ai_human_oversight_log",
  "ai_transparency_entry",
  "ai_gpai_model",
] as const;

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

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;

async function call(
  handler: Handler,
  method: string,
  path: string,
  body?: unknown,
  ctx?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const req = new Request(`http://localhost/api/v1/${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    handler(req, ctx),
  )) as Response;
  const text = await res.text();
  return {
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

// Static specifiers: the bundler resolves the `@/` alias only in those.
const ROUTES: Record<string, () => Promise<unknown>> = {
  "ai-act/qms": () => import("@/app/api/v1/ai-act/qms/route"),
  "ai-act/prohibited": () => import("@/app/api/v1/ai-act/prohibited/route"),
  "ai-act/incidents": () => import("@/app/api/v1/ai-act/incidents/route"),
  "ai-act/incidents/[id]": () =>
    import("@/app/api/v1/ai-act/incidents/[id]/route"),
  "ai-act/corrective-actions": () =>
    import("@/app/api/v1/ai-act/corrective-actions/route"),
  "ai-act/authority": () => import("@/app/api/v1/ai-act/authority/route"),
  "ai-act/penalties": () => import("@/app/api/v1/ai-act/penalties/route"),
  "ai-act/frias": () => import("@/app/api/v1/ai-act/frias/route"),
  "ai-act/conformity-assessments": () =>
    import("@/app/api/v1/ai-act/conformity-assessments/route"),
  "ai-act/oversight-logs": () =>
    import("@/app/api/v1/ai-act/oversight-logs/route"),
  "ai-act/transparency-entries": () =>
    import("@/app/api/v1/ai-act/transparency-entries/route"),
  "ai-act/gpai": () => import("@/app/api/v1/ai-act/gpai/route"),
  "ai-act/gpai/[id]": () => import("@/app/api/v1/ai-act/gpai/[id]/route"),
};

async function route(
  path: string,
): Promise<{ GET: Handler; POST: Handler; PUT: Handler }> {
  return (await ROUTES[path]!()) as {
    GET: Handler;
    POST: Handler;
    PUT: Handler;
  };
}

/** One POST body per route, with the system id under the route's key. */
const WRITES: Array<{
  path: string;
  table: (typeof AI_TABLES)[number];
  body: (systemId: string) => Record<string, unknown>;
}> = [
  {
    path: "ai-act/qms",
    table: "ai_provider_qms",
    body: (id) => ({ ai_system_id: id }),
  },
  {
    path: "ai-act/prohibited",
    table: "ai_prohibited_screening",
    body: (id) => ({ ai_system_id: id }),
  },
  {
    path: "ai-act/incidents",
    table: "ai_incident",
    body: (id) => ({ title: "Drift", severity: "low", ai_system_id: id }),
  },
  {
    path: "ai-act/corrective-actions",
    table: "ai_corrective_action",
    body: (id) => ({
      title: "Retrain",
      action_type: "corrective",
      priority: "low",
      ai_system_id: id,
    }),
  },
  {
    path: "ai-act/authority",
    table: "ai_authority_communication",
    body: (id) => ({
      authority_name: "Market surveillance authority",
      subject: "Request",
      direction: "outgoing",
      ai_system_id: id,
    }),
  },
  {
    path: "ai-act/penalties",
    table: "ai_penalty",
    body: (id) => ({
      authority: "Market surveillance authority",
      penalty_type: "fine",
      ai_system_id: id,
    }),
  },
  {
    path: "ai-act/frias",
    table: "ai_fria",
    body: (id) => ({
      aiSystemId: id,
      assessmentCode: `F-${suffix}`,
      overallImpact: "low",
    }),
  },
  {
    path: "ai-act/conformity-assessments",
    table: "ai_conformity_assessment",
    body: (id) => ({
      aiSystemId: id,
      assessmentCode: `C-${suffix}`,
      assessmentType: "self_assessment",
    }),
  },
  {
    path: "ai-act/oversight-logs",
    table: "ai_human_oversight_log",
    body: (id) => ({
      aiSystemId: id,
      logType: "monitoring_check",
      description: "Weekly check",
      reviewedAt: new Date().toISOString(),
    }),
  },
  {
    path: "ai-act/transparency-entries",
    table: "ai_transparency_entry",
    body: (id) => ({
      aiSystemId: id,
      entryType: "public_disclosure",
      title: "Notice",
      content: "This service uses an AI system.",
    }),
  },
];

async function rowsOf(table: string, org: string): Promise<number> {
  const [r] = await suClient.unsafe<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM ${table} WHERE org_id = '${org}'`,
  );
  return r!.n;
}

describe("OP-540 AI Act writes accept only the organisation's own AI systems", () => {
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
      VALUES ('isms', 'ISMS', 'ISMS', 2)
      ON CONFLICT DO NOTHING`);

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP540 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [other] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP540 Other ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    foreignOrgId = other!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op540-${suffix}@test.dev', 'OP540 Risk Lead', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'risk_manager');
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES ('${orgId}', 'isms', 'enabled', true);`);
    const [own] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO ai_system (org_id, system_code, name, risk_classification, provider_or_deployer)
       VALUES ('${orgId}', 'AIS-540', 'Credit scoring', 'high', 'provider')
       RETURNING id`,
    );
    ownSystemId = own!.id;
    const [foreign] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO ai_system (org_id, system_code, name, risk_classification, provider_or_deployer)
       VALUES ('${foreignOrgId}', 'AIS-OTHER', 'Other tenant model', 'limited', 'deployer')
       RETURNING id`,
    );
    foreignSystemId = foreign!.id;

    h.sessionUserId = userId;
    h.sessionEmail = `op540-${suffix}@test.dev`;
    h.sessionName = "OP540 Risk Lead";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "risk_manager" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const org of [orgId, foreignOrgId].filter(Boolean)) {
      for (const table of [
        ...AI_TABLES,
        "ai_system",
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

  for (const w of WRITES) {
    it(`POST ${w.path} with another organisation's AI system answers 404 and writes nothing`, async () => {
      const { POST } = await route(w.path);
      const res = await call(POST, "POST", w.path, w.body(foreignSystemId));
      expect(res.status, JSON.stringify(res.json)).toBe(404);
      expect(res.json.error).toBe("AI system not found");
      expect(await rowsOf(w.table, orgId)).toBe(0);
      expect(await rowsOf(w.table, foreignOrgId)).toBe(0);
    });

    it(`POST ${w.path} with an unknown AI system id answers 404, not 500`, async () => {
      const { POST } = await route(w.path);
      const res = await call(POST, "POST", w.path, w.body(UNKNOWN_SYSTEM_ID));
      expect(res.status, JSON.stringify(res.json)).toBe(404);
      expect(await rowsOf(w.table, orgId)).toBe(0);
    });
  }

  it("a malformed id is rejected by the schema with 422", async () => {
    const { POST } = await route("ai-act/prohibited");
    const res = await call(POST, "POST", "ai-act/prohibited", {
      ai_system_id: "not-a-uuid",
    });
    expect(res.status).toBe(422);
  });

  it("Art. 5 screening of the own system: listed with code, name and screening date", async () => {
    const r = await route("ai-act/prohibited");
    const created = await call(r.POST, "POST", "ai-act/prohibited", {
      ai_system_id: ownSystemId,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    // A screening recorded earlier than the row was written (seeded or
    // back-dated): the list must show the screening date.
    await suClient.unsafe(
      `UPDATE ai_prohibited_screening SET screening_date = '2026-09-15T10:00:00Z'
        WHERE org_id = '${orgId}'`,
    );
    const list = await call(r.GET, "GET", "ai-act/prohibited");
    expect(list.status).toBe(200);
    const row = (list.json.data as Array<Record<string, unknown>>)[0]!;
    expect(row).toMatchObject({
      ai_system_id: ownSystemId,
      ai_system_code: "AIS-540",
      ai_system_name: "Credit scoring",
    });
    expect(new Date(String(row.screening_date)).toISOString()).toBe(
      "2026-09-15T10:00:00.000Z",
    );
  });

  it("QMS of the own system: listed with code and name", async () => {
    const r = await route("ai-act/qms");
    const created = await call(r.POST, "POST", "ai-act/qms", {
      ai_system_id: ownSystemId,
      overall_maturity: 2,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const list = await call(r.GET, "GET", "ai-act/qms");
    expect(list.status).toBe(200);
    expect((list.json.data as Array<Record<string, unknown>>)[0]).toMatchObject(
      {
        ai_system_code: "AIS-540",
        ai_system_name: "Credit scoring",
        accuracy_procedure: false,
      },
    );
  });

  it("incoming authority letter keeps its date as received_at and is listed with it", async () => {
    const r = await route("ai-act/authority");
    const created = await call(r.POST, "POST", "ai-act/authority", {
      authority_name: "Market surveillance authority",
      subject: "Information request",
      direction: "incoming",
      communication_date: "2026-09-15T12:00:00Z",
      ai_system_id: ownSystemId,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const [stored] = await suClient<
      { sent: Date | null; received: Date | null }[]
    >`SELECT sent_at AS sent, received_at AS received
        FROM ai_authority_communication WHERE org_id = ${orgId}`;
    expect(stored!.sent).toBeNull();
    expect(stored!.received?.toISOString()).toBe("2026-09-15T12:00:00.000Z");
    const list = await call(r.GET, "GET", "ai-act/authority");
    const row = (list.json.data as Array<Record<string, unknown>>)[0]!;
    expect(row.direction).toBe("incoming");
    expect(new Date(String(row.communication_date)).toISOString()).toBe(
      "2026-09-15T12:00:00.000Z",
    );
  });

  it("the old direction value is refused", async () => {
    const r = await route("ai-act/authority");
    const res = await call(r.POST, "POST", "ai-act/authority", {
      authority_name: "Authority",
      subject: "Old vocabulary",
      direction: "inbound",
    });
    expect(res.status).toBe(422);
  });

  it("incident without a system, then status 'mitigated' — the value the detail page offers", async () => {
    const r = await route("ai-act/incidents");
    const created = await call(r.POST, "POST", "ai-act/incidents", {
      title: "Unexplained output",
      severity: "medium",
      is_serious: false,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const id = (created.json.data as { id: string }).id;
    const detail = await route("ai-act/incidents/[id]");
    const ctx = { params: Promise.resolve({ id }) };
    const ok = await call(
      detail.PUT,
      "PUT",
      `ai-act/incidents/${id}`,
      { status: "mitigated" },
      ctx,
    );
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    expect((ok.json.data as { status: string }).status).toBe("mitigated");
    const old = await call(
      detail.PUT,
      "PUT",
      `ai-act/incidents/${id}`,
      { status: "mitigating" },
      { params: Promise.resolve({ id }) },
    );
    expect(old.status).toBe(422);
  });

  it("corrective action 'decommission' and penalty 'market_restriction' are accepted", async () => {
    const ca = await route("ai-act/corrective-actions");
    const action = await call(ca.POST, "POST", "ai-act/corrective-actions", {
      title: "Take the model out of service",
      action_type: "decommission",
      priority: "high",
      ai_system_id: ownSystemId,
    });
    expect(action.status, JSON.stringify(action.json)).toBe(201);
    const pen = await route("ai-act/penalties");
    const penalty = await call(pen.POST, "POST", "ai-act/penalties", {
      authority: "Market surveillance authority",
      penalty_type: "market_restriction",
    });
    expect(penalty.status, JSON.stringify(penalty.json)).toBe(201);
  });

  it("incident detection time is saved and the reporting deadline follows it", async () => {
    const r = await route("ai-act/incidents");
    const created = await call(r.POST, "POST", "ai-act/incidents", {
      title: "Late discovery",
      severity: "high",
      is_serious: false,
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const id = (created.json.data as { id: string }).id;
    const detail = await route("ai-act/incidents/[id]");
    const put = (body: Record<string, unknown>) =>
      call(detail.PUT, "PUT", `ai-act/incidents/${id}`, body, {
        params: Promise.resolve({ id }),
      });
    const stored = async () => {
      const [row] = await suClient<{ detected: Date; deadline: Date }[]>`
        SELECT detected_at AS detected, authority_deadline AS deadline
          FROM ai_incident WHERE id = ${id}`;
      return {
        detected: row!.detected.toISOString(),
        deadline: row!.deadline.toISOString(),
      };
    };

    const moved = await put({ detected_at: "2026-10-01T08:30:00+02:00" });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect(await stored()).toEqual({
      detected: "2026-10-01T06:30:00.000Z",
      deadline: "2026-10-16T06:30:00.000Z", // + 15 days
    });

    const serious = await put({ is_serious: true });
    expect(serious.status).toBe(200);
    expect((await stored()).deadline).toBe("2026-10-03T06:30:00.000Z"); // + 2 days

    // The page sends the whole row back: an unchanged detection time and
    // seriousness keep a deadline that was set otherwise.
    await suClient`UPDATE ai_incident SET authority_deadline = '2026-10-05T00:00:00Z' WHERE id = ${id}`;
    const resend = await put({
      detected_at: "2026-10-01T06:30:00.000Z",
      is_serious: true,
      title: "Late discovery",
    });
    expect(resend.status).toBe(200);
    expect((await stored()).deadline).toBe("2026-10-05T00:00:00.000Z");

    const future = await put({
      detected_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(future.status).toBe(422);
    const garbage = await put({ detected_at: "yesterday" });
    expect(garbage.status).toBe(422);
    expect((await stored()).detected).toBe("2026-10-01T06:30:00.000Z");
  });

  it("GPAI release date is saved; an invalid date is refused", async () => {
    const r = await route("ai-act/gpai");
    const created = await call(r.POST, "POST", "ai-act/gpai", {
      name: "Summariser",
      provider: "Example Lab",
      model_type: "open_source",
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const id = (created.json.data as { id: string }).id;
    const detail = await route("ai-act/gpai/[id]");
    const put = (body: Record<string, unknown>) =>
      call(detail.PUT, "PUT", `ai-act/gpai/${id}`, body, {
        params: Promise.resolve({ id }),
      });

    const ok = await put({ release_date: "2025-11-01", status: "active" });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const [row] = await suClient<{ released: string; status: string }[]>`
      SELECT release_date::text AS released, status FROM ai_gpai_model WHERE id = ${id}`;
    expect(row).toEqual({ released: "2025-11-01", status: "active" });

    expect((await put({ release_date: "2025-13-45" })).status).toBe(422);
    expect((await put({ release_date: "01.11.2025" })).status).toBe(422);
  });
});
