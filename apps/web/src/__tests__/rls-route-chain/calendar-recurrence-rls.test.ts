// [OP-364] Real route-chain test for GET /api/v1/calendar under the
// non-superuser runtime role grc_app.
//
// THE DEFECT. Manual calendar events store a recurrence (weekly, monthly,
// quarterly, annually) and an optional end, but the calendar only selected
// rows whose start_at lay in the range: a recurring event appeared on its
// first date and never again.
//
// WHAT THIS TEST PROVES: every occurrence in the range is returned, anchored
// on the first date, cut at recurrence_end_at, with the event's duration and
// a unique id; a one-off event is unchanged.
//
// [OP-504] Occurrences fall on the event's anchor day (recurrence_day),
// clamped to each month on its own: a "31st" first due on 30 June comes back
// to 31 December, a monthly 31st after February returns to the 31st. The SQL
// function compliance_calendar_occurrence() agrees with calendarOccurrenceAt()
// in @grc/shared, and the table's trigger keeps the anchor consistent with
// start_at.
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
import { calendarOccurrenceAt, type CalendarRecurrence } from "@grc/shared";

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

type CalendarEvent = {
  id: string;
  entityId: string;
  startAt: string;
  endAt: string | null;
};

async function calendar(from: string, to: string): Promise<CalendarEvent[]> {
  const { GET } = await import("@/app/api/v1/calendar/route");
  const req = new Request(
    `http://localhost/api/v1/calendar?from=${from}&to=${to}`,
  );
  const res = (await requestDbStorage.run(makeBaseStore(), () =>
    GET(req),
  )) as Response;
  expect(res.status, await res.clone().text()).toBe(200);
  const body = (await res.json()) as { data: CalendarEvent[] };
  return body.data;
}

async function event(
  title: string,
  startAt: string,
  recurrence: string,
  recurrenceEndAt: string | null,
  endAt: string | null = null,
  recurrenceDay: number | null = null,
): Promise<string> {
  const [row] = await suClient<{ id: string }[]>`
    INSERT INTO compliance_calendar_event
      (org_id, title, start_at, end_at, event_type, recurrence, recurrence_end_at,
       recurrence_day)
    VALUES (${orgId}, ${title}, ${startAt}, ${endAt}, 'review', ${recurrence},
            ${recurrenceEndAt}, ${recurrenceDay})
    RETURNING id`;
  return row!.id;
}

async function anchorOf(id: string): Promise<number> {
  const [row] = await suClient<{ d: number }[]>`
    SELECT recurrence_day AS d FROM compliance_calendar_event WHERE id = ${id}`;
  return row!.d;
}

const day = (iso: string) => new Date(iso).toISOString().slice(0, 10);

describe("OP-364 recurring calendar events are expanded under grc_app", () => {
  let quarterly = "";
  let annual = "";
  let monthly = "";
  let single = "";
  // [OP-504]
  let quarterly31 = "";
  let monthly31 = "";
  let semiannual31 = "";
  let leapAnnual = "";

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

    const [org] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO organization (name, type, country)
       VALUES ('OP364 Org ${suffix}', 'subsidiary', 'DEU') RETURNING id`,
    );
    orgId = org!.id;
    const [u] = await suClient.unsafe<{ id: string }[]>(
      `INSERT INTO "user" (email, name, password_hash)
       VALUES ('op364-${suffix}@test.dev', 'OP364 Viewer', 'x') RETURNING id`,
    );
    userId = u!.id;
    await suClient.unsafe(`
      INSERT INTO user_organization_role (user_id, org_id, role)
      VALUES ('${userId}', '${orgId}', 'viewer')`);

    quarterly = await event(
      "Quarterly review",
      "2026-01-15T09:00:00Z",
      "quarterly",
      null,
      "2026-01-15T11:00:00Z",
    );
    annual = await event(
      "Annual audit",
      "2025-03-02T09:00:00Z",
      "annually",
      null,
    );
    monthly = await event(
      "Monthly sync",
      "2026-01-31T09:00:00Z",
      "monthly",
      "2026-03-20T00:00:00Z",
    );
    single = await event(
      "One-off workshop",
      "2026-05-05T09:00:00Z",
      "none",
      null,
    );

    // [OP-504] a template "31st" first due on 30 June (as /templates/apply
    // stores it), a monthly 31st that starts in February, a half-yearly 31st
    // and an annual 29 February entered by hand (anchor = its own day).
    quarterly31 = await event(
      "Quarterly 31st",
      "2026-06-30T00:00:00Z",
      "quarterly",
      null,
      null,
      31,
    );
    monthly31 = await event(
      "Monthly 31st",
      "2026-02-28T00:00:00Z",
      "monthly",
      null,
      null,
      31,
    );
    semiannual31 = await event(
      "Half-yearly 31st",
      "2026-08-31T00:00:00Z",
      "semiannually",
      null,
    );
    leapAnnual = await event(
      "Leap-day review",
      "2028-02-29T09:00:00Z",
      "annually",
      null,
    );

    h.sessionUserId = userId;
    h.sessionEmail = `op364-${suffix}@test.dev`;
    h.sessionName = "OP364 Viewer";
    h.currentOrgId = orgId;
    h.roles = [{ orgId, role: "viewer" }];
  });

  afterEach(drainAfterCallbacks);

  afterAll(async () => {
    await suClient.unsafe(`SET session_replication_role = 'replica'`);
    if (orgId) {
      for (const table of [
        "compliance_calendar_event",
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

  it("shows every occurrence of a recurring event in the range", async () => {
    const events = await calendar(
      "2026-01-01T00:00:00Z",
      "2026-12-31T23:59:59Z",
    );
    const of = (id: string) => events.filter((e) => e.entityId === id);

    expect(of(quarterly).map((e) => day(e.startAt))).toEqual([
      "2026-01-15",
      "2026-04-15",
      "2026-07-15",
      "2026-10-15",
    ]);
    // Each occurrence keeps the event's duration and has its own id.
    for (const e of of(quarterly)) {
      expect(new Date(e.endAt!).getTime() - new Date(e.startAt).getTime()).toBe(
        2 * 3600_000,
      );
    }
    expect(new Set(of(quarterly).map((e) => e.id)).size).toBe(4);

    expect(of(annual).map((e) => day(e.startAt))).toEqual(["2026-03-02"]);
    // Anchored on the first date, cut at recurrence_end_at.
    expect(of(monthly).map((e) => day(e.startAt))).toEqual([
      "2026-01-31",
      "2026-02-28",
    ]);
    expect(of(single).map((e) => e.id)).toEqual([single]);
  });

  it("[OP-504] computes occurrences from the anchor day, clamped per month", async () => {
    // The calendar serves at most 13 months per request.
    const events = [
      ...(await calendar("2026-01-01T00:00:00Z", "2026-12-31T23:59:59Z")),
      ...(await calendar("2027-01-01T00:00:00Z", "2027-12-31T23:59:59Z")),
    ];
    const of = (id: string) =>
      events.filter((e) => e.entityId === id).map((e) => day(e.startAt));

    // Before OP-504: 06-30, 09-30, 12-30, 03-30 …
    expect(of(quarterly31)).toEqual([
      "2026-06-30",
      "2026-09-30",
      "2026-12-31",
      "2027-03-31",
      "2027-06-30",
      "2027-09-30",
      "2027-12-31",
    ]);
    // Before OP-504: the 28th for good.
    expect(of(monthly31).slice(0, 6)).toEqual([
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
      "2026-06-30",
      "2026-07-31",
    ]);
    expect(of(semiannual31)).toEqual([
      "2026-08-31",
      "2027-02-28",
      "2027-08-31",
    ]);

    const leap = [];
    for (let y = 2028; y <= 2032; y++) {
      leap.push(
        ...(await calendar(`${y}-01-01T00:00:00Z`, `${y}-12-31T23:59:59Z`)),
      );
    }
    expect(
      leap
        .filter((e) => e.entityId === leapAnnual)
        .map((e) => new Date(e.startAt).toISOString().slice(0, 16)),
    ).toEqual([
      "2028-02-29T09:00",
      "2029-02-28T09:00",
      "2030-02-28T09:00",
      "2031-02-28T09:00",
      "2032-02-29T09:00",
    ]);
  });

  it("[OP-504] the anchor day stays consistent with the first date", async () => {
    // Not given: the first date's day.
    expect(await anchorOf(semiannual31)).toBe(31);
    expect(await anchorOf(leapAnnual)).toBe(29);
    expect(await anchorOf(monthly)).toBe(31);
    // Given and consistent (31 clamped to 30 June / 28 February): kept.
    expect(await anchorOf(quarterly31)).toBe(31);
    expect(await anchorOf(monthly31)).toBe(31);
    // Given but not the first date's day clamped: the first date's day.
    const odd = await event(
      "Odd anchor",
      "2026-07-10T00:00:00Z",
      "monthly",
      null,
      null,
      31,
    );
    expect(await anchorOf(odd)).toBe(10);
    // Moving the event to another day re-anchors it; moving it to a shorter
    // month's last day keeps the 31st.
    await suClient`UPDATE compliance_calendar_event
      SET start_at = '2026-09-30T00:00:00Z' WHERE id = ${quarterly31}`;
    expect(await anchorOf(quarterly31)).toBe(31);
    await suClient`UPDATE compliance_calendar_event
      SET start_at = '2026-09-15T00:00:00Z' WHERE id = ${odd}`;
    expect(await anchorOf(odd)).toBe(15);
    await suClient`UPDATE compliance_calendar_event
      SET start_at = '2026-06-30T00:00:00Z' WHERE id = ${quarterly31}`;
    // An impossible anchor is replaced, not stored.
    await suClient`UPDATE compliance_calendar_event
      SET recurrence_day = 0 WHERE id = ${odd}`;
    expect(await anchorOf(odd)).toBe(15);
  });

  it("[OP-504] the SQL occurrence function agrees with calendarOccurrenceAt()", async () => {
    const starts = [
      "2026-01-31T00:00:00Z",
      "2026-02-28T09:30:00Z",
      "2026-06-30T00:00:00Z",
      "2027-12-31T23:00:00Z",
      "2028-02-29T12:00:00Z",
      "2026-05-15T00:00:00Z",
    ];
    const recurrences: CalendarRecurrence[] = [
      "weekly",
      "monthly",
      "quarterly",
      "semiannually",
      "annually",
    ];
    const anchors = [null, 28, 29, 30, 31];
    const cases: Array<[string, CalendarRecurrence, number | null, number]> =
      [];
    for (const s of starts)
      for (const r of recurrences)
        for (const a of anchors)
          for (let n = 0; n <= 25; n++) cases.push([s, r, a, n]);

    const rows = await suClient<{ i: number; occ: Date }[]>`
      SELECT c.i, compliance_calendar_occurrence(c.s, c.r, c.a, c.n) AS occ
      FROM jsonb_to_recordset(${suClient.json(
        cases.map(([s, r, a, n], i) => ({ i, s, r, a, n })),
      )}) AS c(i int, s timestamptz, r text, a int, n int)
      ORDER BY c.i`;
    expect(rows).toHaveLength(cases.length);
    const mismatches = rows.filter((row) => {
      const [s, r, a, n] = cases[row.i]!;
      return (
        new Date(row.occ).getTime() !==
        calendarOccurrenceAt(new Date(s), r, a, n)!.getTime()
      );
    });
    expect(mismatches.map((m) => cases[m.i])).toEqual([]);
  });
});
