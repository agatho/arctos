import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, createAppDb, requireRow } from "../helpers";
import { createHash, randomBytes } from "node:crypto";
import postgres from "postgres";

const admin = createTestDb();
const app = createAppDb(process.env.APP_DATABASE_URL);

const suffix = Date.now();
const addr = (n: string) => `acct-${n}-${suffix}@example.com`;
const freshToken = () => {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: createHash("sha256").update(raw).digest("hex") };
};

afterAll(async () => {
  await admin.client.unsafe(
    `DELETE FROM account_token WHERE email LIKE '%-${suffix}@example.com'`,
  );
  await admin.client.end({ timeout: 5 });
  await app.client.end({ timeout: 5 });
});

describe("OP-284 — account_token", () => {
  beforeAll(async () => {
    await admin.client.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      ALTER ROLE grc_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      -- Sibling suites run a blanket GRANT ... ON ALL TABLES; re-assert the
      -- deny-all invariant so this file does not depend on run order.
      REVOKE ALL ON public.account_token FROM grc_app;
    `);
  }, 180_000);

  it("carries RLS and FORCE and not a single policy (deny-all)", async () => {
    const row = requireRow(
      await admin.client<{ rls: boolean; forced: boolean; policies: number }[]>`
        SELECT c.relrowsecurity AS rls,
               c.relforcerowsecurity AS forced,
               (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid)
                 AS policies
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = 'account_token'`,
      "row",
    );
    expect(row.rls).toBe(true);
    expect(row.forced).toBe(true);
    expect(row.policies).toBe(0);
  });

  // Both runtime roles. grc_worker has BYPASSRLS, which skips row policies
  // but not table privileges, so a table grant is exactly what would let a
  // compromised worker enumerate token hashes. Its legitimate route is
  // EXECUTE on the two SECURITY DEFINER functions.
  it("grants neither grc_app nor grc_worker any table privilege", async () => {
    const rows = await admin.client<{ rolname: string; any_priv: boolean }[]>`
      SELECT r.rolname,
             bool_or(has_table_privilege(r.rolname, 'public.account_token', p))
               AS any_priv
        FROM pg_roles r,
             unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE',
                          'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p
       WHERE r.rolname IN ('grc_app', 'grc_worker')
       GROUP BY r.rolname`;
    expect(rows.map((r) => r.rolname)).toContain("grc_app");
    for (const r of rows) {
      expect(r.any_priv, `${r.rolname} holds a table privilege`).toBe(false);
    }
  });

  it("refuses a direct read by grc_app", async () => {
    await expect(
      app.client.unsafe("SELECT 1 FROM public.account_token"),
    ).rejects.toThrow(/permission denied/i);
  });

  it("consumes exactly once — two concurrent consumers, one winner", async () => {
    const { hash } = freshToken();
    await admin.client.unsafe(
      `SELECT auth_issue_account_token('password_reset', $1, $2, 3600)`,
      [addr("race"), hash],
    );

    const consume = () =>
      app.client.unsafe(
        `SELECT * FROM auth_consume_account_token('password_reset', $1)`,
        [hash],
      );
    const [a, b] = await Promise.all([consume(), consume()]);

    expect(a.length + b.length).toBe(1);
  });

  it("will not consume an expired token", async () => {
    const { hash } = freshToken();
    await admin.client.unsafe(
      `SELECT auth_issue_account_token('password_reset', $1, $2, -1)`,
      [addr("expired"), hash],
    );
    const rows = await app.client.unsafe(
      `SELECT * FROM auth_consume_account_token('password_reset', $1)`,
      [hash],
    );
    expect(rows.length).toBe(0);
  });

  // Review Focus 2. normaliseEmail trims and lowercases at login; if the cap
  // counted the raw string, " Foo@X " and "foo@x" would be separate buckets
  // and the limit would be trivially bypassed.
  it("normalises the address, so case and padding share one bucket", async () => {
    const base = addr("norm");
    for (const variant of [base, ` ${base.toUpperCase()} `, `  ${base}`]) {
      await admin.client.unsafe(
        `SELECT auth_issue_account_token('password_reset', $1, $2, 3600)`,
        [variant, freshToken().hash],
      );
    }
    const row = requireRow(
      await admin.client<{ n: number; distinct_emails: number }[]>`
        SELECT count(*)::int AS n,
               count(DISTINCT email)::int AS distinct_emails
          FROM account_token WHERE email = ${base}`,
      "row",
    );
    expect(row.n).toBe(3);
    expect(row.distinct_emails).toBe(1);
  });

  // JS trim() strips tab, CR, LF, VT, FF and NBSP as well as the space, and
  // normaliseEmail relies on it. btrim() with its default set strips only the
  // space, so these variants used to land in separate cap buckets.
  it("collapses tab, newline and NBSP variants into one cap bucket", async () => {
    const base = addr("ws");
    const variants = [
      `\t${base}`,
      `${base}\n`,
      `\u00a0${base}`,
      `\r\f\v${base.toUpperCase()}\u00a0`,
    ];
    const ids: (string | null)[] = [];
    for (const variant of variants) {
      const rows = await admin.client.unsafe(
        `SELECT auth_issue_account_token('password_reset', $1, $2, 3600) AS id`,
        [variant, freshToken().hash],
      );
      ids.push(rows[0]?.id ?? null);
    }
    expect(ids.slice(0, 3).every((id) => id !== null)).toBe(true);
    expect(ids[3]).toBeNull();
    const row = requireRow(
      await admin.client<{ n: number; distinct_emails: number }[]>`
        SELECT count(*)::int AS n, count(DISTINCT email)::int AS distinct_emails
          FROM account_token WHERE email ILIKE ${"%" + base + "%"}`,
      "row",
    );
    expect(row.n).toBe(3);
    expect(row.distinct_emails).toBe(1);
  });

  // Review Focus 3. Four at once, and the cap must still be three.
  it("holds the three-live-token cap under concurrency", async () => {
    const target = addr("cap");
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        app.client.unsafe(
          `SELECT auth_issue_account_token('password_reset', $1, $2, 3600) AS id`,
          [target, freshToken().hash],
        ),
      ),
    );
    const issued = results.filter((r) => r[0]?.id !== null).length;
    expect(issued).toBe(3);

    const row = requireRow(
      await admin.client<{ n: number }[]>`
        SELECT count(*)::int AS n FROM account_token WHERE email = ${target}`,
      "row",
    );
    expect(row.n).toBe(3);
  });

  it("isolates the cap per purpose", async () => {
    const target = addr("purpose");
    for (let i = 0; i < 3; i++) {
      await admin.client.unsafe(
        `SELECT auth_issue_account_token('password_reset', $1, $2, 3600)`,
        [target, freshToken().hash],
      );
    }
    const rows = await admin.client.unsafe(
      `SELECT auth_issue_account_token('password_set', $1, $2, 3600) AS id`,
      [target, freshToken().hash],
    );
    expect(rows[0]?.id).not.toBeNull();
  });

  it("fixes search_path on both functions and grants PUBLIC nothing", async () => {
    const rows = await admin.client<
      { proname: string; config: string[] | null; acl: string | null }[]
    >`
      SELECT p.proname,
             p.proconfig AS config,
             array_to_string(p.proacl, ',') AS acl
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname IN ('auth_issue_account_token',
                           'auth_consume_account_token')`;
    expect(rows.length).toBe(2);
    for (const r of rows) {
      expect(r.config).toContain("search_path=pg_catalog, public");
      expect(r.acl ?? "").not.toMatch(/(^|,)=X\//);
    }
  });

  // createAppDb() uses a pool of one connection, so the two concurrency tests
  // above serialise and prove little. These use a pool that really runs in
  // parallel.
  describe("on a genuinely parallel pool", () => {
    const wide = postgres(process.env.APP_DATABASE_URL as string, { max: 8 });
    afterAll(async () => {
      await wide.end({ timeout: 5 });
    });

    it("holds the cap across eight real connections", async () => {
      const target = addr("widecap");
      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          wide.unsafe(
            `SELECT auth_issue_account_token('password_reset', $1, $2, 3600) AS id`,
            [target, freshToken().hash],
          ),
        ),
      );
      expect(results.filter((r) => r[0]?.id !== null).length).toBe(3);
    });

    it("lets exactly one of eight real connections consume", async () => {
      const { hash } = freshToken();
      await admin.client.unsafe(
        `SELECT auth_issue_account_token('password_reset', $1, $2, 3600)`,
        [addr("widerace"), hash],
      );
      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          wide.unsafe(
            `SELECT * FROM auth_consume_account_token('password_reset', $1)`,
            [hash],
          ),
        ),
      );
      expect(results.reduce((n, r) => n + r.length, 0)).toBe(1);
    });
  });
});
