// [OP-284 · 2026-10-08] The lint against credentials in migrations
//
// `scripts/check-migration-credentials.mjs` (OP-267) is a LINT. The control
// is `loginCapableAccounts` in `scripts/verify-db-integrity.mjs`: a
// post-condition on a database migrated from zero, baseline 0, which asks
// whether an account anyone could log into exists. That split was earned.
//
// The file began as two whole-file greps — a violation if the text contained
// both `INSERT INTO "user"` and `password_hash`. Replacing them with a
// statement-level classifier so a legitimate SECURITY DEFINER applier could
// pass closed 2 shapes and opened 4. Fixing those closed 6 and opened 9. All
// fifteen were executed against a real database and produced a login-capable
// row:
//
//   B1  define an applier, then call it from the same migration
//   B2  a plpgsql local assigned the hash, which reads like a parameter
//   B3  `ON CONFLICT (email) DO UPDATE SET password_hash = …`
//   B4  `AS 'SELECT 1'` — a string-literal body, which handed the next
//       `DO $$ … $$` block its exemption
//   B5  `INSERT INTO public."user"`
//   B6  a positional insert with no column list
//   N1  `INSERT INTO "public"."user"` — the QUOTED schema, which the B5 fix
//       did not cover
//   N2  `MERGE … WHEN NOT MATCHED THEN INSERT` — no `INSERT INTO` to anchor
//   N3  a plain `UPDATE "user" SET password_hash = …`, re-enabling an
//       account 0480 had neutralized
//   N4  the applier called through `EXECUTE` of a run-time string
//   N5  `DO UPDATE SET (password_hash, is_active) = (…, true)` — the
//       multi-column form, which never puts `=` after the column name
//   N6  `ALTER TABLE … ADD COLUMN … DEFAULT mk(…)`, which runs once per row
//   N7  a trigger whose function calls the applier
//   N8  a wrapper function calling the applier
//   N9  `SELECT $x$--$x$;` on one line, which blanked the statement after it
//
// Round 2 also wrote every hash as `'$2b$10' || '$…'`, so the literal rule
// never fired. The response was not a tenth fix: rule 1 was INVERTED. It now
// asks only WHERE `password_hash` is named, never what is done to it, and the
// value analysis that was wrong nine ways is gone.
//
// So this file tests two things. That the flat rules catch all fifteen — none
// of which is written with a bare bcrypt literal, so the literal rule cannot
// be doing the work by accident. And that the shapes a real migration needs
// are not rejected.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  credentialMentions,
  collapseConcatenation,
  BCRYPT_LITERAL,
  HASH_COMPUTATION,
} from "../../../../scripts/check-migration-credentials.mjs";

const DRIZZLE = path.join(__dirname, "../../drizzle");

// The concatenated form round 2 used, and the computed form round 1 used.
// Neither is a bare bcrypt literal.
const H = "'$2b$10' || '$0gn/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRS'";
const CRYPT = "crypt('letmein', gen_salt('bf'))";

/** True when any of the three text rules objects to this SQL. */
const linted = (sql: string): boolean =>
  credentialMentions(sql).length > 0 ||
  BCRYPT_LITERAL.test(collapseConcatenation(sql)) ||
  HASH_COMPUTATION.test(sql);

const FROZEN = [
  "0096_additional_system_roles.sql",
  "0316_seed_rbac_test_users.sql",
  "0317_seed_rbac_login_users.sql",
  "0318_user_role_enum_backfill_and_rbac_retry.sql",
  "0326_seed_arctistx_rbac_users.sql",
  "0346_seed_bcm_security_external_auditor_users.sql",
];

// Files allowed to name the column outside a function, by the script's own
// CREDENTIAL_SITES. Asserted against the survey, not copied from hope.
const CREDENTIAL_SITES = [
  "0001_tearful_chamber.sql",
  "0480_op267_disable_seeded_login_accounts.sql",
];

describe("all fifteen verified bypasses are caught", () => {
  const CASES: Array<[string, string]> = [
    [
      "B1 define then call",
      `CREATE FUNCTION public.mk(p_email varchar, p_password_hash varchar)
       RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
         INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES (p_email, 'B', true, p_password_hash);
       $$;
       SELECT public.mk('b1@example.test', ${CRYPT});`,
    ],
    [
      "B2 plpgsql local masquerading as a parameter",
      `CREATE FUNCTION public.mk2() RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $BODY$
       DECLARE v_hash varchar := ${CRYPT};
       BEGIN
         INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES ('b2@example.test', 'B', true, v_hash);
       END $BODY$;`,
    ],
    [
      "B3 ON CONFLICT DO UPDATE",
      `INSERT INTO "user" (email, name, is_active) VALUES ('b3@example.test', 'B', true)
       ON CONFLICT (email) DO UPDATE SET password_hash = ${H}, is_active = true;`,
    ],
    [
      "B4 string-literal body steals the DO block",
      `CREATE FUNCTION public.noop() RETURNS void LANGUAGE sql AS 'SELECT 1';
       DO $$
       DECLARE v_hash varchar := ${H};
       BEGIN
         INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES ('b4@example.test', 'B', true, v_hash);
       END
       $$;`,
    ],
    [
      "B5 unquoted schema qualifier",
      `INSERT INTO public."user" (email, password_hash, is_active)
       VALUES ('b5@example.test', ${H}, true);`,
    ],
    [
      "B6 positional insert with no column list",
      `INSERT INTO "user" VALUES (gen_random_uuid(), 'b6@example.test', 'B', ${H}, true);`,
    ],
    [
      "N1 quoted schema qualifier",
      `INSERT INTO "public"."user" (email, name, is_active, password_hash)
       VALUES ('n1@example.test', 'N', true, ${H});`,
    ],
    [
      "N2 MERGE, which has no INSERT INTO to anchor on",
      `MERGE INTO "user" u USING (SELECT 'n2@example.test'::varchar AS e) s ON u.email = s.e
       WHEN NOT MATCHED THEN INSERT (email, name, is_active, password_hash)
       VALUES (s.e, 'N', true, ${H});`,
    ],
    [
      "N3 plain UPDATE re-enabling a neutralized account",
      `UPDATE "user" SET password_hash = ${H}, is_active = true, deleted_at = NULL
        WHERE email = 'someone@example.test';`,
    ],
    [
      "N4 the call hidden inside EXECUTE",
      `CREATE FUNCTION public.mk4(p_email varchar, p_password_hash varchar)
       RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
         INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES (p_email, 'N', true, p_password_hash);
       $$;
       DO $do$ BEGIN
         EXECUTE 'SELECT public.mk4(''n4@example.test'', ' || quote_literal(${H}) || ')';
       END $do$;`,
    ],
    [
      "N5 multi-column ON CONFLICT assignment",
      `INSERT INTO "user" (email, name, is_active) VALUES ('n5@example.test', 'N', true)
       ON CONFLICT (email) DO UPDATE SET (password_hash, is_active) = (${H}, true);`,
    ],
    [
      "N6 a volatile column DEFAULT, which runs once per row",
      `CREATE FUNCTION public.mk6(p_email varchar, p_password_hash varchar)
       RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
       BEGIN
         INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES (p_email, 'N', true, p_password_hash);
         RETURN 'x';
       END $$;
       ALTER TABLE organization ADD COLUMN tmp text DEFAULT public.mk6('n6@example.test', ${H});`,
    ],
    [
      "N7 a trigger whose function calls the applier",
      `CREATE FUNCTION public.mk7(p_email varchar, p_password_hash varchar)
       RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
         INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES (p_email, 'N', true, p_password_hash);
       $$;
       CREATE FUNCTION public.trg7() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN PERFORM public.mk7('n7@example.test', ${H}); RETURN NEW; END $$;
       CREATE TRIGGER t7 BEFORE UPDATE ON organization
         FOR EACH ROW EXECUTE FUNCTION public.trg7();
       UPDATE organization SET updated_at = now();`,
    ],
    [
      "N8 a wrapper function calling the applier",
      `CREATE FUNCTION public.mk8(p_email varchar, p_password_hash varchar)
       RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
         INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES (p_email, 'N', true, p_password_hash);
       $$;
       CREATE FUNCTION public.wrap8(p_email varchar, p_password_hash varchar)
       RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
         SELECT public.mk8(p_email, p_password_hash);
       $$;
       SELECT public.wrap8('n8@example.test', ${H});`,
    ],
    [
      "N9 a dollar-quoted string holding --, erasing the rest of the line",
      `SELECT $x$--$x$; INSERT INTO "user" (email, name, is_active, password_hash) VALUES ('n9@example.test', 'N', true, ${H});`,
    ],
  ];

  it.each(CASES)("%s", (_name, sql) => {
    expect(linted(sql)).toBe(true);
  });

  it("covers every shape both review rounds found", () => {
    // If a sixteenth is found, it belongs in CASES. This asserts the count so
    // that deleting a case is a visible act rather than a quiet one.
    expect(CASES).toHaveLength(15);
  });
});

describe("rule 1 asks where the column is named, not what is done to it", () => {
  it("accepts a mention inside a function body", () => {
    expect(
      credentialMentions(`
        CREATE OR REPLACE FUNCTION public.auth_accept_invitation(
          p_invitation_id uuid, p_name varchar, p_password_hash varchar)
        RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
        BEGIN
          INSERT INTO "user" (email, name, is_active, password_hash)
          VALUES ('x', p_name, true, p_password_hash);
        END;
        $$;
      `),
    ).toEqual([]);
  });

  it("accepts a mention in the SIGNATURE, before the body", () => {
    // `p_password_hash varchar` in the parameter list and
    // `password_hash varchar` in a RETURNS TABLE both sit before `AS $$`.
    // 0455 and 0487 are real instances; counting the body alone flagged both.
    expect(
      credentialMentions(`
        CREATE FUNCTION public.f(p_password_hash varchar)
        RETURNS TABLE (id uuid, password_hash varchar)
        LANGUAGE sql AS $$ SELECT NULL::uuid, NULL::varchar; $$;
      `),
    ).toEqual([]);
  });

  it("accepts the column named as DATA inside a string literal", () => {
    // 0400 registers ('user','password_hash','credential') and 0427 the same
    // for PII redaction. Those name the column; they do not write it.
    expect(
      credentialMentions(`
        INSERT INTO sensitive_column_registry (tbl, col, kind)
        VALUES ('user', 'password_hash', 'credential');
      `),
    ).toEqual([]);
  });

  it("accepts a mention inside a comment", () => {
    expect(
      credentialMentions(`
        -- password_hash is set by the application, never here.
        /* password_hash again */
        SELECT 1;
      `),
    ).toEqual([]);
  });

  it("reports the line of a mention outside any function", () => {
    const found = credentialMentions(
      ["-- header", "", 'UPDATE "user" SET password_hash = NULL;'].join("\n"),
    );

    expect(found).toHaveLength(1);
    expect(found[0]?.line).toBe(3);
  });

  it("is not blinded by a `--` inside a dollar-quoted STRING", () => {
    // N9's shape, asserted against rule 1 ALONE. The bypass case for N9 above
    // asks whether ANY rule objects, and the literal rule answers yes there —
    // so it could not tell whether this fix was present. Mutating the fix away
    // broke no test, which is how that was found.
    const found = credentialMentions(
      `SELECT $x$--$x$; UPDATE "user" SET password_hash = NULL;`,
    );

    expect(found).toHaveLength(1);
  });

  it("is not blinded by an E-string whose backslash escapes a quote", () => {
    // `E'\''` is one string containing a quote. Mishandling it inverts quote
    // parity for the rest of the file, which would hide everything after.
    const found = credentialMentions(
      `SELECT E'it\\'s fine';\nUPDATE "user" SET password_hash = NULL;`,
    );

    expect(found).toHaveLength(1);
  });
});

describe("rule 2 joins literals before looking for a hash", () => {
  it("sees a hash split across a concatenation", () => {
    expect(BCRYPT_LITERAL.test(H)).toBe(false);
    expect(BCRYPT_LITERAL.test(collapseConcatenation(H))).toBe(true);
  });

  it("sees a plain hash", () => {
    expect(
      BCRYPT_LITERAL.test(
        "'$2b$12$C6UzMDM.H6dfI/f/IKcEe.ao1wn7hy9J0mKQbqOZ0PJ9n5bG1UZ5y'",
      ),
    ).toBe(true);
  });

  it("does not fire on an ordinary string concatenation", () => {
    expect(
      BCRYPT_LITERAL.test(collapseConcatenation("'hello' || ' world'")),
    ).toBe(false);
  });
});

describe("rule 3 refuses hash computation", () => {
  it.each([
    ["bare", "crypt('letmein', gen_salt('bf'))", true],
    ["schema-qualified", "public.crypt('x', public.gen_salt('bf'))", true],
    ["gen_salt alone", "SELECT gen_salt('bf')", true],
    ["gen_random_uuid is not it", "SELECT gen_random_uuid()", false],
    ["encrypt is not it", "SELECT encrypt(a, b, 'aes')", false],
    ["encrypted_column is not it", "SELECT encrypted_crypto_key", false],
  ])("%s", (_name, sql, expected) => {
    expect(HASH_COMPUTATION.test(sql)).toBe(expected);
  });
});

describe("against the migrations in this repository", () => {
  const sqlFiles = readdirSync(DRIZZLE).filter((f) => f.endsWith(".sql"));

  it("names the column outside a function in exactly two files", () => {
    // Plus the frozen six, which this rule does not apply to. If a third
    // appears, it must be read and listed in CREDENTIAL_SITES with a reason —
    // the point of the allowlist is that growing it is a deliberate act.
    const outside = sqlFiles
      .filter((f) => !FROZEN.includes(f))
      .filter(
        (f) =>
          credentialMentions(readFileSync(path.join(DRIZZLE, f), "utf8"))
            .length > 0,
      );

    expect(outside.sort()).toEqual(CREDENTIAL_SITES);
  });

  it("reads the appliers in 0487 as mentioning the column only in-region", () => {
    const text = readFileSync(
      path.join(DRIZZLE, "0487_op284_account_appliers.sql"),
      "utf8",
    );

    expect(text).toMatch(/p_password_hash/);
    expect(credentialMentions(text)).toEqual([]);
  });

  it("finds no bcrypt literal and no hash computation outside the frozen six", () => {
    for (const file of sqlFiles.filter((f) => !FROZEN.includes(f))) {
      const text = readFileSync(path.join(DRIZZLE, file), "utf8");
      expect(
        BCRYPT_LITERAL.test(collapseConcatenation(text)),
        `${file} contains a bcrypt literal`,
      ).toBe(false);
      expect(
        HASH_COMPUTATION.test(text),
        `${file} computes a password hash`,
      ).toBe(false);
    }
  });
});
