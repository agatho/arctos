import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createAppDb, createTestDb, requireRow } from "../helpers";

/**
 * [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-087] Permanent protection of the
 * RLS invariants (migration 0477).
 *
 * ---------------------------------------------------------------------------
 * What is checked here and why it is a gate
 * ---------------------------------------------------------------------------
 * The guard from 0397 hangs off `ddl_command_end` with five CREATE tags. It
 * covers the direction in which something is CREATED. The opposite
 * direction — switching RLS off, withdrawing FORCE, dropping the last
 * policy — had no event. What would have spoken up afterwards were the
 * coverage gate and the RLS system test: a report in the next CI run, no
 * protection at the moment of the change.
 *
 * Each test here issues exactly one of these three statements and then
 * reads the CATALOGUE, not the log. A test that only looked whether a row
 * had been written would once again only check the report.
 *
 * The last test is the most important: the pattern
 * `DROP POLICY x; CREATE POLICY x;` in ONE transaction occurs 114 times in 56
 * migration files. The obvious extension — repairing immediately on DROP —
 * breaks it with 42710. That is why 0477 only checks at COMMIT.
 */

const adminDb = createTestDb();
const PROBE = "op087_probe";

/** State of a table in the catalogue — the only source this test believes. */
async function state(table: string) {
  const rows = await adminDb.client<
    { rls: boolean; forced: boolean; policies: string[] }[]
  >`
    SELECT c.relrowsecurity AS rls,
           c.relforcerowsecurity AS forced,
           coalesce(
             (SELECT array_agg(p.policyname ORDER BY p.policyname)
                FROM pg_policies p
               WHERE p.schemaname = 'public' AND p.tablename = c.relname),
             '{}'::text[]
           ) AS policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ${table}
  `;
  // [OP-065] For an existing table the query returns exactly one row. If it
  // is missing, the test has lost its own precondition — and that is exactly
  // what it should then say, instead of failing on `s.rls` with `undefined`
  // and looking like a substantive defect.
  return requireRow(rows, `catalogue state of ${table}`);
}

async function log(table: string) {
  return adminDb.client<{ command_tag: string; outcome: string }[]>`
    SELECT command_tag, outcome
      FROM public.arctos_rls_guard_event
     WHERE table_name = ${table}
     ORDER BY id
  `;
}

beforeAll(async () => {
  await adminDb.client.unsafe(`DROP TABLE IF EXISTS public.${PROBE}`);
  await adminDb.client.unsafe(
    `DELETE FROM public.arctos_rls_guard_event WHERE table_name = '${PROBE}'`,
  );
  // The guard from 0397 gives a new tenant table RLS, FORCE and a policy.
  // That is a precondition here, not the subject of the check — but if it no
  // longer holds, the whole rest measures against a wrong starting point.
  await adminDb.client.unsafe(
    `CREATE TABLE public.${PROBE} (id int PRIMARY KEY, org_id uuid)`,
  );
});

afterAll(async () => {
  await adminDb.client.unsafe(`DROP TABLE IF EXISTS public.${PROBE}`);
  // Remove this table's evidence rows again: 0477 deliberately never empties
  // the log, but a test must not leave its own traces behind as incidents.
  await adminDb.client.unsafe(
    `DELETE FROM public.arctos_rls_guard_event WHERE table_name = '${PROBE}'`,
  );
  await adminDb.client.end();
});

describe("OP-087 — permanent protection instead of a report after the fact", () => {
  it("the guards are set to ENABLE ALWAYS", async () => {
    const evt = await adminDb.client<{ evtname: string; evtenabled: string }[]>`
      SELECT evtname, evtenabled::text AS evtenabled
        FROM pg_event_trigger
       WHERE evtname LIKE 'arctos_rls_guard%'
       ORDER BY evtname
    `;
    expect(evt.map((e) => e.evtname)).toEqual([
      "arctos_rls_guard_alter_trg",
      "arctos_rls_guard_drop_policy_trg",
      "arctos_rls_guard_trg",
    ]);
    // 'A' = ALWAYS. On the default ('O' = origin) a
    // `SET session_replication_role = 'replica'` switches the protection off —
    // and that is precisely a tool in actual use in this repository's
    // operation.
    expect(evt.map((e) => e.evtenabled)).toEqual(["A", "A", "A"]);

    const con = await adminDb.client<
      { tgenabled: string; tgdeferrable: boolean }[]
    >`
      SELECT tgenabled::text AS tgenabled, tgdeferrable
        FROM pg_trigger WHERE tgname = 'arctos_rls_guard_settle_trg'
    `;
    expect(con[0]?.tgenabled).toBe("A");
    expect(con[0]?.tgdeferrable).toBe(true);
  });

  it("the new tenant table starts protected (precondition)", async () => {
    const s = await state(PROBE);
    expect(s.rls).toBe(true);
    expect(s.forced).toBe(true);
    expect(s.policies.length).toBeGreaterThan(0);
  });

  it("ALTER TABLE … DISABLE ROW LEVEL SECURITY is reverted", async () => {
    await adminDb.client.unsafe(
      `ALTER TABLE public.${PROBE} DISABLE ROW LEVEL SECURITY`,
    );
    const s = await state(PROBE);
    expect(s.rls).toBe(true);
    const entries = await log(PROBE);
    expect(entries.at(-1)).toMatchObject({
      command_tag: "ALTER TABLE",
      outcome: "repaired",
    });
  });

  it("ALTER TABLE … NO FORCE ROW LEVEL SECURITY is reverted", async () => {
    await adminDb.client.unsafe(
      `ALTER TABLE public.${PROBE} NO FORCE ROW LEVEL SECURITY`,
    );
    const s = await state(PROBE);
    expect(s.forced).toBe(true);
  });

  it("DROP POLICY of the last policy restores tenant separation", async () => {
    const before = await state(PROBE);
    for (const p of before.policies) {
      await adminDb.client.unsafe(`DROP POLICY "${p}" ON public.${PROBE}`);
    }
    const s = await state(PROBE);
    expect(s.rls).toBe(true);
    expect(s.forced).toBe(true);
    expect(s.policies).toContain(`${PROBE}_org_isolation`);
    const entries = await log(PROBE);
    expect(entries.some((e) => e.command_tag === "DROP POLICY")).toBe(true);
  });

  it("the restored policy carries the normal-form predicate from 0397", async () => {
    const rows = await adminDb.client<{ qual: string }[]>`
      SELECT qual FROM pg_policies
       WHERE schemaname = 'public' AND tablename = ${PROBE}
         AND policyname = ${`${PROBE}_org_isolation`}
    `;
    // Not "some policy" but the org binding. A policy `USING (true)` would
    // formally be a policy too.
    expect(rows[0]?.qual).toContain("app.current_org_id");
    expect(rows[0]?.qual).toContain("org_id");
  });

  it("the legitimate DROP+CREATE of the same policy in ONE transaction goes through", async () => {
    // Exactly the pattern from 114 places in 56 migration files. If the guard
    // repairs on DROP instead of on COMMIT, the CREATE fails with 42710.
    const name = `${PROBE}_org_isolation`;
    await adminDb.client.begin(async (tx) => {
      await tx.unsafe(`DROP POLICY "${name}" ON public.${PROBE}`);
      await tx.unsafe(
        `CREATE POLICY "${name}" ON public.${PROBE} FOR ALL ` +
          `USING (org_id = (NULLIF(current_setting('app.current_org_id', true), ''))::uuid)`,
      );
    });
    const s = await state(PROBE);
    // Exactly ONE policy — had the guard created a second one, there would be
    // two here.
    expect(s.policies).toEqual([name]);
    const entries = await log(PROBE);
    expect(entries.at(-1)?.outcome).toBe("settled");
  });

  it("applies under session_replication_role = 'replica' too", async () => {
    await adminDb.client.unsafe(`SET session_replication_role = 'replica'`);
    try {
      await adminDb.client.unsafe(
        `ALTER TABLE public.${PROBE} DISABLE ROW LEVEL SECURITY`,
      );
      const s = await state(PROBE);
      expect(s.rls).toBe(true);
    } finally {
      await adminDb.client.unsafe(`RESET session_replication_role`);
    }
  });

  it("a deliberate exception is possible, but named and logged", async () => {
    await adminDb.client.begin(async (tx) => {
      await tx.unsafe(
        `SET LOCAL arctos.rls_guard_allow_unprotected = '${PROBE}'`,
      );
      await tx.unsafe(`ALTER TABLE public.${PROBE} DISABLE ROW LEVEL SECURITY`);
    });
    expect((await state(PROBE)).rls).toBe(false);
    const entries = await log(PROBE);
    expect(entries.at(-1)?.outcome).toBe("exempted");
    // close it again, so that the rest of the file does not measure on an
    // open table
    await adminDb.client.unsafe(
      `ALTER TABLE public.${PROBE} ENABLE ROW LEVEL SECURITY`,
    );
    expect((await state(PROBE)).rls).toBe(true);
  });

  it("no tenant table of the database stands unprotected", async () => {
    const rows = await adminDb.client<{ relname: string; reason: string }[]>`
      SELECT c.relname, public.arctos_rls_unprotected(c.relname) AS reason
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
         AND public.arctos_rls_unprotected(c.relname) IS NOT NULL
       ORDER BY c.relname
    `;
    expect(rows).toEqual([]);
  });

  it("the application role cannot reach the guard log", async () => {
    // Measured, not read from the privilege list. The difference is the
    // finding: a `REVOKE` on this table does NOT hold. Ten files under
    // tests/rls and __tests__/rls-route-chain, plus scripts/setup.sh and
    // deploy/provision-grc-app.sh, issue
    // `GRANT … ON ALL TABLES IN SCHEMA public TO grc_app` — wholesale, over
    // every table that exists at the time. After a run of the RLS suite
    // `grc_app=arwd` was back on the table. The only thing that holds is
    // therefore the deny policy from 0477, and that is exactly what is
    // checked here: connected as role `grc_app`, not as owner.
    // First the GRANT that reality hands out anyway — otherwise this test
    // measures the privilege grant instead of the policy and depends on the
    // order of the other suites (measured: green on its own, red in the
    // combined run, because another test had issued `GRANT … ON ALL TABLES`
    // beforehand).
    await adminDb.client.unsafe(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON public.arctos_rls_guard_event TO grc_app`,
    );
    const app = createAppDb();
    try {
      const visible = await app.client`
        SELECT count(*)::int AS n FROM public.arctos_rls_guard_event
      `;
      expect(visible[0]?.n).toBe(0);

      // An INSERT would be the dangerous route: it would fire the deferred
      // SECURITY DEFINER trigger for a freely chosen table.
      await expect(
        app.client`
          INSERT INTO public.arctos_rls_guard_event (table_name, command_tag)
          VALUES ('risk', 'ALTER TABLE')
        `,
      ).rejects.toThrow();

      // And the evidence rows remain undeletable — the owner still sees them,
      // the application role deletes nothing.
      const before = await adminDb.client`
        SELECT count(*)::int AS n FROM public.arctos_rls_guard_event
      `;
      await app.client`DELETE FROM public.arctos_rls_guard_event`;
      const after = await adminDb.client`
        SELECT count(*)::int AS n FROM public.arctos_rls_guard_event
      `;
      expect(after[0]?.n).toBe(before[0]?.n);
    } finally {
      await app.client.end();
    }
  });
});
