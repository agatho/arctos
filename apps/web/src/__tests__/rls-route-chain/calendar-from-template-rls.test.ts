// [OP-501] Real route-chain test for "create from template" in the
// compliance calendar, under the non-superuser runtime role grc_app.
//
//   GET  /api/v1/calendar/templates
//   POST /api/v1/calendar/templates/apply
//   GET  /api/v1/calendar                      (occurrences, template, status)
//   POST/DELETE /api/v1/calendar/events/:id/completions
//
// WHAT THIS TEST PROVES: the templates of catalog c1040000-… (0519) are
// listed with their schedule and module state; applying them creates one
// recurring event per template on the template's first due date, in the
// requested language, with owner and template reference, audited; applying
// again creates nothing; a disabled module, an unknown template, a foreign
// owner and an invalid body are rejected; the calendar expands the template's
// cadence; completing an occurrence marks only that occurrence and names the
// next one; another organisation sees none of it and cannot complete it.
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
const orgIds: string[] = [];
const userIds: string[] = [];

interface Actor {
  userId: string;
  orgId: string;
  role: string;
}
let adminA: Actor;
let viewerA: Actor;
let adminB: Actor;
let ownerA = "";

const tpl: Record<string, string> = {};

function makeBaseStore(): RequestDbStore {
  return { db: baseDb, reserved: null, orgId: "", userId: "", released: true };
}

function as(actor: Actor) {
  h.sessionUserId = actor.userId;
  h.sessionEmail = `op501-${actor.userId}@test.dev`;
  h.sessionName = "OP501";
  h.currentOrgId = actor.orgId;
  h.roles = [{ orgId: actor.orgId, role: actor.role }];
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

async function call(
  handler: (req: Request, ctx: never) => Promise<Response> | Response,
  req: Request,
  params?: Record<string, string>,
): Promise<Response> {
  return (await requestDbStorage.run(makeBaseStore(), () =>
    handler(req, { params: Promise.resolve(params ?? {}) } as never),
  )) as Response;
}

async function listTemplates() {
  const { GET } = await import("@/app/api/v1/calendar/templates/route");
  const res = await call(
    GET as never,
    new Request("http://localhost/api/v1/calendar/templates"),
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()).data as Array<{
    id: string;
    code: string;
    nameDe: string | null;
    recurrence: string;
    frameworkRefs: string[];
    moduleEnabled: boolean;
    appliedStartDates: string[];
  }>;
}

async function apply(body: unknown): Promise<Response> {
  const { POST } = await import("@/app/api/v1/calendar/templates/apply/route");
  return call(
    POST as never,
    new Request("http://localhost/api/v1/calendar/templates/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

async function complete(eventId: string, occurrenceIndex: number) {
  const { POST } =
    await import("@/app/api/v1/calendar/events/[id]/completions/route");
  return call(
    POST as never,
    new Request(
      `http://localhost/api/v1/calendar/events/${eventId}/completions`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ occurrenceIndex }),
      },
    ),
    { id: eventId },
  );
}

async function reopen(eventId: string, occurrenceIndex: number) {
  const { DELETE } =
    await import("@/app/api/v1/calendar/events/[id]/completions/route");
  return call(
    DELETE as never,
    new Request(
      `http://localhost/api/v1/calendar/events/${eventId}/completions?occurrenceIndex=${occurrenceIndex}`,
      { method: "DELETE" },
    ),
    { id: eventId },
  );
}

type CalendarEvent = {
  id: string;
  entityType: string;
  entityId: string;
  title: string;
  startAt: string;
  isOverdue: boolean;
  occurrenceIndex?: number;
  isCompleted?: boolean;
  isAllDay?: boolean;
  responsibleId: string | null;
  module: string;
  template?: { code: string; name: string; nameDe: string | null } | null;
};

async function calendar(from: string, to: string): Promise<CalendarEvent[]> {
  const { GET } = await import("@/app/api/v1/calendar/route");
  const res = await call(
    GET as never,
    new Request(`http://localhost/api/v1/calendar?from=${from}&to=${to}`),
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { data: CalendarEvent[] }).data;
}

const day = (s: string) => new Date(s).toISOString().slice(0, 10);

async function makeOrg(label: string): Promise<string> {
  const [org] = await suClient.unsafe<{ id: string }[]>(
    `INSERT INTO organization (name, type, country)
     VALUES ('OP501 ${label} ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
  );
  orgIds.push(org!.id);
  return org!.id;
}

async function makeUser(label: string, orgId: string, role: string) {
  const [u] = await suClient.unsafe<{ id: string }[]>(
    `INSERT INTO "user" (email, name, password_hash)
     VALUES ('op501-${label}-${suffix}@test.dev', 'OP501 ${label}', 'x')
     RETURNING id`,
  );
  userIds.push(u!.id);
  await suClient.unsafe(
    `INSERT INTO user_organization_role (user_id, org_id, role)
     VALUES ('${u!.id}', '${orgId}', '${role}')`,
  );
  return u!.id;
}

async function setModule(orgId: string, key: string, status: string) {
  await suClient.unsafe(
    `INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order)
     VALUES ('${key}', '${key}', '${key}', 99) ON CONFLICT DO NOTHING`,
  );
  await suClient.unsafe(
    `INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
     VALUES ('${orgId}', '${key}', '${status}', true)
     ON CONFLICT (org_id, module_key) DO UPDATE SET ui_status = EXCLUDED.ui_status`,
  );
}

describe("OP-501 compliance calendar: create from template under grc_app", () => {
  let annualEvent = "";
  let quarterlyEvent = "";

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

    const rows = await suClient<{ id: string; code: string }[]>`
      SELECT id, code FROM catalog_entry
      WHERE catalog_id = 'c1040000-0000-0000-0000-000000000000'`;
    for (const r of rows) tpl[r.code] = r.id;

    const orgA = await makeOrg("A");
    const orgB = await makeOrg("B");
    adminA = {
      userId: await makeUser("admin-a", orgA, "admin"),
      orgId: orgA,
      role: "admin",
    };
    viewerA = {
      userId: await makeUser("viewer-a", orgA, "viewer"),
      orgId: orgA,
      role: "viewer",
    };
    ownerA = await makeUser("owner-a", orgA, "risk_manager");
    adminB = {
      userId: await makeUser("admin-b", orgB, "admin"),
      orgId: orgB,
      role: "admin",
    };

    for (const org of [orgA, orgB]) {
      await setModule(org, "isms", "enabled");
      await setModule(org, "dpms", "enabled");
      await setModule(org, "esg", "disabled");
    }
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    for (const orgId of orgIds) {
      for (const table of [
        "compliance_calendar_completion",
        "compliance_calendar_event",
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
    for (const userId of userIds) {
      await suClient.unsafe(`DELETE FROM "user" WHERE id = '${userId}'`);
    }
    await suClient.unsafe(`SET session_replication_role = 'origin'`);

    await suClient.end();
    await requestClient.end();
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  });

  it("lists the 15 templates with schedule, frameworks and module state", async () => {
    as(adminA);
    const list = await listTemplates();
    expect(list).toHaveLength(15);
    const nis2 = list.find((t) => t.code === "NIS2_REPORT_Q")!;
    expect(nis2.recurrence).toBe("quarterly");
    expect(nis2.frameworkRefs).toEqual(["NIS2 Art. 23(4)"]);
    expect(nis2.moduleEnabled).toBe(true);
    expect(nis2.nameDe).toBeTruthy();
    expect(
      list.find((t) => t.code === "CSRD_DATA_COLLECTION")!.moduleEnabled,
    ).toBe(false);
  });

  it("rejects an invalid body, an unknown template, a disabled module and a foreign owner", async () => {
    as(adminA);
    expect((await apply("{not json")).status).toBe(422);
    expect((await apply({ startDate: "2026-01-01", items: [] })).status).toBe(
      422,
    );
    expect(
      (
        await apply({
          startDate: "2026-02-30",
          items: [{ templateId: tpl.DPIA_REVIEW }],
        })
      ).status,
    ).toBe(422);

    const unknown = await apply({
      startDate: "2026-01-01",
      items: [{ templateId: "99999999-9999-4999-8999-999999999999" }],
    });
    expect(unknown.status).toBe(422);
    expect((await unknown.json()).error).toBe("Unknown template");

    const disabled = await apply({
      startDate: "2026-01-01",
      items: [{ templateId: tpl.CSRD_DATA_COLLECTION }],
    });
    expect(disabled.status).toBe(422);
    expect((await disabled.json()).details.modules).toEqual(["esg"]);

    const foreign = await apply({
      startDate: "2026-01-01",
      ownerId: adminB.userId,
      items: [{ templateId: tpl.DPIA_REVIEW }],
    });
    expect(foreign.status).toBe(422);

    const [{ n }] = await suClient<{ n: number }[]>`
      SELECT count(*)::int AS n FROM compliance_calendar_event
      WHERE org_id = ${adminA.orgId}`;
    expect(n).toBe(0);
  });

  it("refuses a viewer", async () => {
    as(viewerA);
    const res = await apply({
      startDate: "2026-01-01",
      items: [{ templateId: tpl.DPIA_REVIEW }],
    });
    expect(res.status).toBe(403);
  });

  it("creates one recurring event per template, in the requested language, audited", async () => {
    as(adminA);
    const res = await apply({
      startDate: "2026-01-01",
      ownerId: ownerA,
      language: "en",
      items: [
        { templateId: tpl.MGMT_REVIEW_Q1 },
        { templateId: tpl.NIS2_REPORT_Q },
      ],
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = (await res.json()) as {
      data: {
        created: Array<{ code: string; eventId: string; firstDueDate: string }>;
        skipped: unknown[];
      };
    };
    expect(data.skipped).toEqual([]);
    const byCode = Object.fromEntries(data.created.map((c) => [c.code, c]));
    expect(byCode.MGMT_REVIEW_Q1!.firstDueDate).toBe("2026-03-15");
    expect(byCode.NIS2_REPORT_Q!.firstDueDate).toBe("2026-03-31");
    annualEvent = byCode.MGMT_REVIEW_Q1!.eventId;
    quarterlyEvent = byCode.NIS2_REPORT_Q!.eventId;

    const rows = await suClient<
      {
        id: string;
        title: string;
        recurrence: string;
        is_all_day: boolean;
        owner_id: string;
        template_entry_id: string;
        module: string;
      }[]
    >`
      SELECT id, title, recurrence::text, is_all_day, owner_id,
             template_entry_id, module
      FROM compliance_calendar_event WHERE org_id = ${adminA.orgId}
      ORDER BY start_at`;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      id: annualEvent,
      title: "ISMS management review (Q1)",
      recurrence: "annually",
      is_all_day: true,
      owner_id: ownerA,
      template_entry_id: tpl.MGMT_REVIEW_Q1,
      module: "isms",
    });
    expect(rows[1]!.recurrence).toBe("quarterly");

    const audit = await suClient<{ entity_id: string }[]>`
      SELECT entity_id FROM audit_log
      WHERE org_id = ${adminA.orgId}
        AND entity_type = 'compliance_calendar_event'`;
    expect(audit.map((a) => a.entity_id).sort()).toEqual(
      [annualEvent, quarterlyEvent].sort(),
    );
  });

  it("creates nothing when the same templates are applied again", async () => {
    as(adminA);
    const res = await apply({
      startDate: "2026-01-01",
      items: [
        { templateId: tpl.MGMT_REVIEW_Q1 },
        { templateId: tpl.NIS2_REPORT_Q },
      ],
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.created).toEqual([]);
    expect(data.skipped.map((s: { code: string }) => s.code).sort()).toEqual([
      "MGMT_REVIEW_Q1",
      "NIS2_REPORT_Q",
    ]);
    const [{ n }] = await suClient<{ n: number }[]>`
      SELECT count(*)::int AS n FROM compliance_calendar_event
      WHERE org_id = ${adminA.orgId}`;
    expect(n).toBe(2);

    const list = await listTemplates();
    expect(
      list.find((t) => t.code === "NIS2_REPORT_Q")!.appliedStartDates,
    ).toEqual(["2026-03-31"]);
  });

  it("expands the template's cadence in the calendar with owner and template", async () => {
    as(adminA);
    const events = await calendar(
      "2026-01-01T00:00:00Z",
      "2026-12-31T23:59:59Z",
    );
    const nis2 = events.filter((e) => e.entityId === quarterlyEvent);
    expect(nis2.map((e) => day(e.startAt))).toEqual([
      "2026-03-31",
      "2026-06-30",
      "2026-09-30",
      "2026-12-31",
    ]);
    expect(nis2.map((e) => e.occurrenceIndex)).toEqual([0, 1, 2, 3]);
    expect(nis2[0]!.template?.code).toBe("NIS2_REPORT_Q");
    expect(nis2[0]!.template?.nameDe).toBeTruthy();
    expect(nis2[0]!.responsibleId).toBe(ownerA);
    expect(nis2[0]!.isAllDay).toBe(true);
    expect(nis2[0]!.module).toBe("isms");
    expect(events.filter((e) => e.entityId === annualEvent)).toHaveLength(1);
  });

  it("completes one occurrence and leads to the next one", async () => {
    as(adminA);
    const res = await complete(quarterlyEvent, 1);
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = await res.json();
    expect(data.completion.occurrenceIndex).toBe(1);
    expect(day(data.completion.occurrenceAt)).toBe("2026-06-30");
    expect(data.next).toEqual({
      occurrenceIndex: 2,
      occurrenceAt: "2026-09-30T00:00:00Z",
    });

    // Completing again changes nothing.
    expect((await complete(quarterlyEvent, 1)).status).toBe(200);

    const events = await calendar(
      "2026-01-01T00:00:00Z",
      "2026-12-31T23:59:59Z",
    );
    const nis2 = events.filter((e) => e.entityId === quarterlyEvent);
    expect(nis2.map((e) => e.isCompleted)).toEqual([false, true, false, false]);
    // A completed occurrence in the past is not overdue.
    expect(nis2[1]!.isOverdue).toBe(false);

    // The annual series: completing 2026 names 2027.
    const annual = await complete(annualEvent, 0);
    expect((await annual.json()).data.next).toEqual({
      occurrenceIndex: 1,
      occurrenceAt: "2027-03-15T00:00:00Z",
    });
  });

  it("rejects an occurrence the series does not have", async () => {
    as(adminA);
    const [single] = await suClient<{ id: string }[]>`
      INSERT INTO compliance_calendar_event
        (org_id, title, start_at, event_type, recurrence)
      VALUES (${adminA.orgId}, 'One-off', '2026-05-05T09:00:00Z', 'meeting', 'none')
      RETURNING id`;
    expect((await complete(single!.id, 1)).status).toBe(422);
    const res = await complete(single!.id, 0);
    expect(res.status).toBe(201);
    expect((await res.json()).data.next).toBeNull();
    expect((await complete(quarterlyEvent, -1)).status).toBe(422);
  });

  it("reopens a completed occurrence", async () => {
    as(adminA);
    expect((await reopen(quarterlyEvent, 1)).status).toBe(200);
    expect((await reopen(quarterlyEvent, 1)).status).toBe(404);
    const events = await calendar(
      "2026-06-01T00:00:00Z",
      "2026-07-31T23:59:59Z",
    );
    expect(events.find((e) => e.entityId === quarterlyEvent)!.isCompleted).toBe(
      false,
    );
  });

  it("keeps another organisation out", async () => {
    as(adminB);
    const events = await calendar(
      "2026-01-01T00:00:00Z",
      "2026-12-31T23:59:59Z",
    );
    expect(events.filter((e) => e.entityType === "calendar_event")).toEqual([]);
    expect((await complete(quarterlyEvent, 2)).status).toBe(404);
    expect((await reopen(annualEvent, 0)).status).toBe(404);

    const list = await listTemplates();
    expect(list.every((t) => t.appliedStartDates.length === 0)).toBe(true);

    // The same template and date in org B is B's own event, not a duplicate.
    const res = await apply({
      startDate: "2026-01-01",
      items: [{ templateId: tpl.NIS2_REPORT_Q }],
    });
    expect(res.status).toBe(201);

    const [{ n }] = await suClient<{ n: number }[]>`
      SELECT count(*)::int AS n FROM compliance_calendar_completion
      WHERE event_id = ${quarterlyEvent} AND occurrence_index = 2`;
    expect(n).toBe(0);
  });

  it("[OP-504] a quarterly 31st applied mid-year returns to the 31st", async () => {
    as(adminA);
    const res = await apply({
      startDate: "2026-05-15",
      items: [{ templateId: tpl.NIS2_REPORT_Q }],
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { data } = await res.json();
    expect(data.created[0].firstDueDate).toBe("2026-06-30");
    const eventId: string = data.created[0].eventId;

    const [row] = await suClient<{ recurrence_day: number }[]>`
      SELECT recurrence_day FROM compliance_calendar_event WHERE id = ${eventId}`;
    // The template's day, although the first date had to be clamped.
    expect(row!.recurrence_day).toBe(31);

    const events = await calendar(
      "2026-06-01T00:00:00Z",
      "2027-03-31T23:59:59Z",
    );
    const series = events.filter((e) => e.entityId === eventId);
    // Before OP-504: 06-30, 09-30, 12-30, 03-30.
    expect(series.map((e) => day(e.startAt))).toEqual([
      "2026-06-30",
      "2026-09-30",
      "2026-12-31",
      "2027-03-31",
    ]);
    expect(series.map((e) => e.occurrenceIndex)).toEqual([0, 1, 2, 3]);

    // The completions route uses the same dates.
    const done = await complete(eventId, 1);
    expect(done.status).toBe(201);
    const body = await done.json();
    expect(day(body.data.completion.occurrenceAt)).toBe("2026-09-30");
    expect(body.data.next).toEqual({
      occurrenceIndex: 2,
      occurrenceAt: "2026-12-31T00:00:00Z",
    });
  });

  it("[OP-504] a first due date the user chose anchors the series on its own day", async () => {
    as(adminA);
    const res = await apply({
      startDate: "2026-01-01",
      items: [{ templateId: tpl.NIS2_REPORT_Q, firstDueDate: "2026-07-10" }],
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const eventId: string = (await res.json()).data.created[0].eventId;
    const [row] = await suClient<{ recurrence_day: number }[]>`
      SELECT recurrence_day FROM compliance_calendar_event WHERE id = ${eventId}`;
    expect(row!.recurrence_day).toBe(10);
    const events = await calendar(
      "2026-07-01T00:00:00Z",
      "2026-12-31T23:59:59Z",
    );
    expect(
      events.filter((e) => e.entityId === eventId).map((e) => day(e.startAt)),
    ).toEqual(["2026-07-10", "2026-10-10"]);
  });
});
