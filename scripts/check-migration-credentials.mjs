#!/usr/bin/env node
// ============================================================================
// [ARCTOS-FULL-2026-08-31 · OP-267] No login-capable accounts from migrations
// ============================================================================
//
// The project has three switches against demo accounts with known passwords —
// SEED_DEMO_DATA, ALLOW_DEMO_SEED_IN_PROD (#SEC-F04) and
// ALLOW_PRODUCTION_SEED — plus a guard that refuses to start when the first
// two are set (scripts/assert-runtime-config.mjs). All three act on the SEED
// path. Six MIGRATIONS walk past them: they run unconditionally, on every
// database, and before any switch is read. On 2026-09-14 a tenant that should
// have held exactly one account held 35 — 15 of them login-capable with a
// password printed in plain text in the header of 0317 (public repository).
//
// ── This file is a lint. It is not the control. ─────────────────────────────
//
// The control is scripts/check-no-login-accounts-after-migrations.mjs: a
// post-condition asserted on a database that has just been migrated and not
// yet seeded. It asks whether an account anyone could log into exists, which
// is the question OP-267 is actually about, and the answer does not depend on
// how a migration spelled the write.
//
// That split was not the original design; it was earned. On 2026-10-08 this
// file briefly tried to decide the question by reading SQL, and two review
// rounds measured what that is worth:
//
//   round 1  replaced two blunt greps with a statement-level classifier.
//            Closed 2 shapes, opened 4.
//   round 2  closed those 6, opened 9 — among them MERGE (no `INSERT INTO`
//            to anchor on), a plain UPDATE, a volatile column DEFAULT that
//            runs once per row, a trigger whose function writes the hash, a
//            call made through EXECUTE of a run-time string, and
//            `'$2b$10' || '$…'` to get past a literal check.
//
// Every one of those fifteen was executed against a real database and
// produced a login-capable row. Every one of them also moves
// that post-condition off 0. Extending the text analysis a third time
// would have been the same bet at longer odds, so rule 1 was inverted
// instead: it no longer asks what a statement DOES, only whether the column
// is named somewhere a migration has no business naming it.
//
// Four rules, all of them cheap and all of them fallible:
//
//   1. `password_hash` may appear in a migration only inside a
//      `CREATE FUNCTION` region — signature and body. Outside one, the file
//      must be listed in CREDENTIAL_SITES with a reason. Comments and string
//      literals are blanked first, so a registry naming the column as DATA
//      (0400, 0427) is not a finding. A file where this passes may still
//      create an account; that is what the post-condition is for.
//
//   2. No migration outside the frozen six may contain a bcrypt-shaped
//      literal, wherever it sits — statement, DO block, comment or header.
//      Adjacent string literals are joined across `||` first, because
//      splitting the hash in two was how round 2 walked past this.
//
//   3. A migration must not COMPUTE a password hash: `crypt()` and
//      `gen_salt()` are refused, with or without a schema qualifier. Every
//      bypass in round 1 used them. Zero legitimate occurrences across all
//      migrations and all seeds, measured 2026-10-08.
//
//   4. EVERY address in those six frozen files must be covered by 0480. This
//      is the only rule in this file that applies to the frozen six at all,
//      so it is the one that keeps the freeze list a ledger rather than a
//      permission. (The hard stop on editing a delivered migration is
//      .github/workflows/migration-policy.yml.)
//
// Seeds under packages/db/sql/ are NOT checked here: they hang off the
// switches above, which is the intended path.
// ============================================================================

// `credentialMentions()` is the whole of rule 1 and takes SQL text, so
// packages/db/tests/unit/migration-credential-gate.test.ts can hold it to
// account without writing a migration. The regexes for rules 2 and 3 are
// exported for the same reason.

import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATIONS = "packages/db/drizzle";
const NEUTRALIZER = "0480_op267_disable_seeded_login_accounts.sql";

// Frozen on 2026-09-14. Each line names what the file creates.
const FROZEN = new Map([
  ["0096_additional_system_roles.sql", "6 × @arctos.dev (named individually)"],
  ["0316_seed_rbac_test_users.sql", "13 × @arctos.test (placeholder hash)"],
  [
    "0317_seed_rbac_login_users.sql",
    "9 × @meridian.test (password in plain text in the header)",
  ],
  ["0318_user_role_enum_backfill_and_rbac_retry.sql", "retry of 0316/0317"],
  ["0326_seed_arctistx_rbac_users.sql", "4 × @arctistx.test"],
  ["0346_seed_bcm_security_external_auditor_users.sql", "3 × @meridian.test"],
]);

// The only two files that may name `password_hash` outside a CREATE FUNCTION
// region. Both were read before being listed. Surveyed 2026-10-08: with
// comments and string literals blanked and function signatures counted as
// in-region, these two and the frozen six are the entire set across all
// migrations — so an addition here is a deliberate act, not paperwork.
const CREDENTIAL_SITES = new Map([
  [
    "0001_tearful_chamber.sql",
    'creates the column itself: ALTER TABLE "user" ADD COLUMN "password_hash" varchar(255)',
  ],
  [
    NEUTRALIZER,
    "the neutralizer: sets every seeded hash to " +
      "'DISABLED-DEMO-ACCOUNT-' || gen_random_uuid() and then verifies that " +
      "no seeded row escaped",
  ],
]);

export const BCRYPT_LITERAL = /\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{10,}/;

// `public.crypt(…)` is the same call and needs no alternative here: `\b`
// matches between the dot and the name, so a schema qualifier is covered,
// while `mycrypt(` and `x_crypt(` are not. An explicit qualifier group was
// written first and removed as dead weight — mutating it away broke no test,
// which is how it was found. Dynamic SQL that assembles the name at run time
// is NOT caught; the post-condition is what covers that.
export const HASH_COMPUTATION = /\b(?:crypt|gen_salt)\s*\(/i;

// ── Reading SQL ─────────────────────────────────────────────────────────────
//
// Both blankers replace content with spaces rather than removing it, so every
// offset and line number still refers to the file as it is on disk.

// Skips over a dollar-quoted region without interpreting anything inside it.
// Returns the index just past the closing tag, or the text length.
const skipDollarQuoted = (text, i) => {
  const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i));
  if (!tag) return -1;
  const end = text.indexOf(tag[0], i + tag[0].length);
  return end === -1 ? text.length : end + tag[0].length;
};

// Walks a single-quoted literal from its opening quote and returns the index
// of its closing quote. `E'…'` honours backslash escapes; a plain literal does
// not (standard_conforming_strings), and in both `''` is one quote.
const endOfString = (text, open) => {
  const escapes = open > 0 && /[eE]/.test(text[open - 1] ?? "");
  let i = open + 1;
  while (i < text.length) {
    if (escapes && text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === "'") {
      if (text[i + 1] === "'") {
        i += 2;
        continue;
      }
      return i;
    }
    i++;
  }
  return text.length;
};

const blankComments = (text) => {
  const out = text.split("");
  let i = 0;
  while (i < text.length) {
    // A `--` inside a dollar-quoted STRING is not a comment. Missing this
    // blanked the rest of the physical line and erased the statement after
    // it — `SELECT $x$--$x$; INSERT INTO "user" …` on one line went unseen.
    if (text[i] === "$") {
      const past = skipDollarQuoted(text, i);
      if (past !== -1) {
        i = past;
        continue;
      }
    }
    if (text[i] === "'") {
      i = endOfString(text, i) + 1;
      continue;
    }
    if (text[i] === "-" && text[i + 1] === "-") {
      while (i < text.length && text[i] !== "\n") out[i++] = " ";
      continue;
    }
    if (text[i] === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      for (; i < stop; i++) if (text[i] !== "\n") out[i] = " ";
      continue;
    }
    i++;
  }
  return out.join("");
};

// Single-quoted string CONTENTS blanked. A column name inside a quoted string
// is being named as data, not written to: 0400 registers
// `('user','password_hash','credential')` and 0427 the same for redaction.
const blankStrings = (text) => {
  const out = text.split("");
  let i = 0;
  while (i < text.length) {
    if (text[i] === "$") {
      const past = skipDollarQuoted(text, i);
      if (past !== -1) {
        i = past;
        continue;
      }
    }
    if (text[i] !== "'") {
      i++;
      continue;
    }
    const close = endOfString(text, i);
    for (let j = i + 1; j < close; j++) if (text[j] !== "\n") out[j] = " ";
    i = close + 1;
  }
  return out.join("");
};

// `CREATE FUNCTION` through the end of its body, SIGNATURE INCLUDED — a
// parameter named `p_password_hash` and a `RETURNS TABLE (password_hash
// varchar)` are both legitimate and both sit before the body.
//
// The dollar quote must follow the body's own `AS`. Taking the first dollar
// quote after `CREATE … FUNCTION` instead meant a function with a
// string-literal body (`AS 'SELECT 1'`) claimed the NEXT `DO $$ … $$` block
// as its body. A string-literal body is not treated as a region at all: it is
// rare, and failing closed costs nothing.
const functionRegions = (text) => {
  const ranges = [];
  const re = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const after = text.slice(m.index);
    const as = /\bAS\s*(\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$|')/i.exec(after);
    if (!as || as[1] === "'") continue;
    const tag = as[1];
    const bodyStart = m.index + as.index + as[0].length;
    const end = text.indexOf(tag, bodyStart);
    if (end === -1) continue;
    ranges.push([m.index, end]);
    re.lastIndex = end;
  }
  return ranges;
};

// Joins adjacent string literals across `||`, so a hash split in two reads as
// one literal to rule 2. `'$2b$10' || '$0gn/…'` becomes `'$2b$10$0gn/…'`.
export const collapseConcatenation = (text) =>
  text.replace(/'\s*\|\|\s*'/g, "");

// ── Rule 1 ──────────────────────────────────────────────────────────────────
//
// Every mention of `password_hash` outside a CREATE FUNCTION region, with
// comments and string literals already blanked. Flat on purpose: it asks
// WHERE the column is named, never what is being done to it. The value
// analysis this replaced was wrong nine ways.
export const credentialMentions = (text) => {
  const sql = blankStrings(blankComments(text));
  const regions = functionRegions(sql);
  const found = [];
  for (const m of sql.matchAll(/password_hash/gi)) {
    if (regions.some(([a, b]) => m.index >= a && m.index < b)) continue;
    found.push({
      line: sql.slice(0, m.index).split("\n").length,
      why: "it names `password_hash` outside any CREATE FUNCTION region",
    });
  }
  return found;
};

// A `"user"` table reference, schema-qualified or not, quoted or not. Written
// out because `INSERT INTO public."user"` and `INSERT INTO "public"."user"`
// each slipped past an earlier spelling of this.
const USER_TABLE = String.raw`(?:"?[A-Za-z_][A-Za-z0-9_]*"?\s*\.\s*)?"user"`;

function main() {
  const problems = [];

  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const text = readFileSync(join(MIGRATIONS, file), "utf8");

    // ── Rule 1 ───────────────────────────────────────────────────────────
    if (!FROZEN.has(file) && !CREDENTIAL_SITES.has(file)) {
      for (const { line, why } of credentialMentions(text)) {
        problems.push(
          `${MIGRATIONS}/${file}:${line}\n` +
            `    ${why}.\n` +
            `    Migrations run unconditionally on EVERY database and bypass\n` +
            `    SEED_DEMO_DATA, ALLOW_DEMO_SEED_IN_PROD and ALLOW_PRODUCTION_SEED\n` +
            `    (OP-267). A credential belongs in a seed under packages/db/sql/\n` +
            `    or in packages/db/src/create-admin.ts.\n` +
            `    Inside a CREATE FUNCTION is fine: the function only runs when a\n` +
            `    request calls it, with a hash that request computed. If this is\n` +
            `    a column reference rather than a write — creating the column,\n` +
            `    registering its name — add the file to CREDENTIAL_SITES in\n` +
            `    ${"scripts/check-migration-credentials.mjs"} with a reason.`,
        );
      }
    }

    // ── Rule 2 ───────────────────────────────────────────────────────────
    if (!FROZEN.has(file)) {
      const hit = BCRYPT_LITERAL.exec(collapseConcatenation(text));
      if (hit) {
        problems.push(
          `${MIGRATIONS}/${file}\n` +
            `    contains a bcrypt hash (adjacent literals are joined across\n` +
            `    \`||\` before this check). Whatever it is reached by — a\n` +
            `    statement, a DO block, a comment — a credential that ships in\n` +
            `    the repository is a credential everyone has (OP-267).`,
        );
      }
    }

    // ── Rule 3 ───────────────────────────────────────────────────────────
    if (!FROZEN.has(file)) {
      const hit = HASH_COMPUTATION.exec(text);
      if (hit) {
        const line = text.slice(0, hit.index).split("\n").length;
        problems.push(
          `${MIGRATIONS}/${file}:${line}\n` +
            `    computes a password hash. pgcrypto's crypt()/gen_salt() put a\n` +
            `    working credential in the database while leaving no hash in the\n` +
            `    file for rule 2 to find. A migration has no business computing\n` +
            `    one (OP-267).`,
        );
      }
    }
  }

  // ── Rule 4: the neutralizer covers every address in the frozen six ───────
  const neutralizerText = readFileSync(join(MIGRATIONS, NEUTRALIZER), "utf8");

  // Patterns of the form  email ILIKE '%@arctos.test'
  const domainPatterns = [
    ...neutralizerText.matchAll(/ILIKE\s+'%@([A-Za-z0-9.-]+)'/g),
  ].map((m) => "@" + m[1].toLowerCase());
  // Individually named addresses from the IN list
  const namedAddresses = new Set(
    [...neutralizerText.matchAll(/'([A-Za-z0-9._+-]+@[A-Za-z0-9.-]+)'/g)].map(
      (m) => m[1].toLowerCase(),
    ),
  );

  const isCovered = (address) =>
    namedAddresses.has(address) ||
    domainPatterns.some((d) => address.endsWith(d));

  // Only addresses from statements that WRITE `"user"`. A file may name a
  // foreign address without creating it: 0096:170 reads back
  // `admin@arctos.dev` as `granted_by`. That account is created by the seed,
  // it is the real administrator of the installation and must stay
  // login-capable — the first version of this rule read the whole file and
  // promptly demanded its neutralization. MERGE and UPDATE are included
  // because a frozen file may yet be appended to, and both were blind spots.
  const WRITES_USER = new RegExp(
    `(?:INSERT\\s+INTO|MERGE\\s+INTO|UPDATE)\\s+${USER_TABLE}[\\s\\S]*?;`,
    "gi",
  );

  for (const file of FROZEN.keys()) {
    const text = readFileSync(join(MIGRATIONS, file), "utf8");
    const statements = text.match(WRITES_USER) ?? [];
    if (statements.length === 0) {
      problems.push(
        `${MIGRATIONS}/${file}\n` +
          `    is listed as frozen (${FROZEN.get(file)}) but no longer writes\n` +
          `    to "user". If that is intended: remove its entry from FROZEN.`,
      );
      continue;
    }
    const addresses = new Set(
      statements.flatMap((s) =>
        [...s.matchAll(/'([A-Za-z0-9._+-]+@[A-Za-z0-9.-]+)'/g)].map((m) =>
          m[1].toLowerCase(),
        ),
      ),
    );
    for (const address of addresses) {
      if (!isCovered(address)) {
        problems.push(
          `${MIGRATIONS}/${file}\n` +
            `    '${address}' is not covered by ${NEUTRALIZER}.\n` +
            `    Either add it there, or justify why it should stay login-capable.`,
        );
      }
    }
  }

  if (problems.length > 0) {
    console.error("");
    console.error("Credentials in migrations (OP-267):");
    console.error("");
    for (const p of problems) console.error("  " + p + "\n");
    process.exit(1);
  }

  console.log(
    `OK — ${FROZEN.size} frozen migrations creating accounts, all neutralized ` +
      `by ${NEUTRALIZER}; ${CREDENTIAL_SITES.size} files named for the column ` +
      `outside a function; no bcrypt literal and nothing computing a hash.\n` +
      `   This is the lint. The control is ` +
      `scripts/check-no-login-accounts-after-migrations.mjs.`,
  );
}

// Run only as a command. Imported — by the test that holds the rules to
// account — the module just hands over its classifier.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  main();
}
