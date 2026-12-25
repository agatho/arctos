#!/usr/bin/env node
// ============================================================================
// Re-seal of the whistleblower ciphertexts after a change of
// `WB_ENCRYPTION_KEY` (OP-128).
//
// [ARCTOS-FULL-2026-08-31 · Wave 5c]
//
// Starting point: since WP8 (S07-19.2) `packages/shared/src/wb-crypto.ts` can
// also read existing ciphertexts with `WB_ENCRYPTION_KEY_PREVIOUS` — but
// nothing ever rewrote them under the new key. Rotation therefore meant until
// now: leaving the OLD key in the environment permanently. A second valid key
// that never expires is not rotation, but a doubling of the attack surface.
// `docs/env-vars-reference.md` lists `WB_ENCRYPTION_KEY` exactly like that:
// "existing ciphertexts only readable via `WB_ENCRYPTION_KEY_PREVIOUS`;
// re-seal required." This is that script.
//
// NOT to be confused with the two other keys of the installation:
//   * `AUDIT_SEAL_KEY` is explicitly NOT rotatable and must never be
//     destroyed (docs/env-vars-reference.md, ADR-011 rev.3 §322) — a change
//     makes existing anchor seals unverifiable. There is no re-seal for it
//     and there must not be one.
//   * DESTROYING `PII_PSEUDONYM_KEY` is the GDPR erasure path with its own
//     procedure (docs/runbook.md §7, four-eyes principle). There, too,
//     nothing is re-encrypted — the unreadability IS the goal.
// This script touches neither and does not read them.
//
// ── The trap in front of the rotation ──────────────────────────────────
//
// `wb-crypto.ts:getPseudonymKey()` derives the pseudonymisation key from
// `WB_ENCRYPTION_KEY` IF `WB_PSEUDONYM_KEY` is not set. So a second key hangs
// on `WB_ENCRYPTION_KEY` that this script CANNOT repair:
// `wb_report.ip_hash` is an HMAC over an IP address that is not stored
// anywhere. If the key is changed without first pinning `WB_PSEUDONYM_KEY` to
// the DERIVED value of the old key, all existing `ip_hash` values become
// permanently incomparable — duplicate detection and `ipMatchesHash()` fail
// silently, without an error message.
//
// The script therefore refuses to run as long as `WB_PSEUDONYM_KEY` is not
// set explicitly, and names the command that produces the value to derive.
// `--allow-derived-pseudonym-key` deliberately overrides that (for instance
// for an installation without a single `ip_hash`).
//
// ── Usage ───────────────────────────────────────────────────────────────
//
//   DATABASE_URL=postgresql://... \
//   WB_ENCRYPTION_KEY=<new> WB_ENCRYPTION_KEY_PREVIOUS=<old> \
//   WB_PSEUDONYM_KEY=<derived from the old key> \
//     node scripts/reseal-wb-secrets.mjs [--dry-run]
//
//   --dry-run                       only count, no writes.
//   --allow-derived-pseudonym-key   override the pseudonym lock.
//
// Both keys are needed in the dry run as well: whether a row is still under
// the old key can only be determined by decrypting. The key id in the
// envelope (`v2:<id>:…`) is not enough — as shipped, it is `default` for
// both keys.
//
// Idempotent: a row that the NEW key opens is skipped. A second run writes
// nothing more.
//
// The crypto format MUST stay congruent with `packages/shared/src/wb-crypto.ts`
// (this .mjs cannot import the TS source).
// `packages/shared/tests/wb-crypto-reseal-format.test.ts` holds both sides
// together.
//
// Never outputs plaintext or key material.
// ============================================================================

import postgres from "postgres";

import {
  WB_HEX_KEY_RE,
  parseWbEnvelope,
  tryDecryptWbEnvelope,
  encryptWbEnvelope,
} from "./lib/wb-envelope.mjs";

const dryRun = process.argv.includes("--dry-run");
const allowDerivedPseudonymKey = process.argv.includes(
  "--allow-derived-pseudonym-key",
);

function fail(message) {
  console.error(message);
  process.exit(2);
}

function loadKey(varName) {
  const raw = process.env[varName];
  if (!raw) {
    fail(
      `${varName} is required (64-character hex, 32 bytes).\n` +
        "Generate with: openssl rand -hex 32",
    );
  }
  const hex = raw.trim();
  if (!WB_HEX_KEY_RE.test(hex)) {
    fail(
      `${varName} must be a 64-character hex string (32 bytes) — ` +
        "same rule as packages/shared/src/wb-crypto.ts:parseKey().",
    );
  }
  return Buffer.from(hex, "hex");
}

// ── What has to be re-encrypted ───────────────────────────────────────────
//
// All four columns are written via `encrypt()` from @grc/shared.
// Depending on the write path, `wb_case_message.content` carries an AAD
// binding (`wb_case_message:<caseId>` from the portal) or none (the paths via
// case handling). The binding is in the envelope and is carried over
// unchanged — otherwise the re-seal would undo the row binding from
// S07-19.3.
const TARGETS = [
  { table: "wb_report", column: "description" },
  { table: "wb_report", column: "contact_email" },
  { table: "wb_case", column: "resolution" },
  { table: "wb_case_message", column: "content" },
];

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) fail("DATABASE_URL is required");

const newKey = loadKey("WB_ENCRYPTION_KEY");
const previousKey = loadKey("WB_ENCRYPTION_KEY_PREVIOUS");
if (newKey.equals(previousKey)) {
  fail(
    "WB_ENCRYPTION_KEY and WB_ENCRYPTION_KEY_PREVIOUS are identical — " +
      "there is nothing to re-seal. Set the PREVIOUS variable to the key " +
      "the existing ciphertexts were written with.",
  );
}

const newKeyId = process.env.WB_ENCRYPTION_KEY_ID?.trim() || "default";

if (!process.env.WB_PSEUDONYM_KEY?.trim() && !allowDerivedPseudonymKey) {
  fail(
    "WB_PSEUDONYM_KEY is not set.\n" +
      "\n" +
      "  wb-crypto.ts derives the pseudonym key from WB_ENCRYPTION_KEY when\n" +
      "  WB_PSEUDONYM_KEY is unset. Rotating the encryption key therefore\n" +
      "  also changes the HMAC behind every wb_report.ip_hash — and those\n" +
      "  cannot be recomputed, because the IP address they cover is not\n" +
      "  stored anywhere. Duplicate detection and ipMatchesHash() would\n" +
      "  fail silently from then on.\n" +
      "\n" +
      "  Pin the OLD derived value first (run this with the OLD key in\n" +
      "  WB_ENCRYPTION_KEY_PREVIOUS, and put the output into your .env as\n" +
      "  WB_PSEUDONYM_KEY):\n" +
      "\n" +
      // Deliberately ONE line with ONE -e. With several `-e`, node only
      // evaluates the last one, and strings spread over line
      // continuations become separate arguments — both forms end in
      // "Expression expected". This line has been run verbatim and
      // checked.
      "    WB_ENCRYPTION_KEY_PREVIOUS=<alter Schluessel> node -e \"console.log(require('node:crypto').createHmac('sha256',Buffer.from(process.env.WB_ENCRYPTION_KEY_PREVIOUS,'hex')).update('wb-pseudonym-v1').digest('hex'))\"\n" +
      "\n" +
      "  Pass --allow-derived-pseudonym-key to proceed anyway (only when\n" +
      "  the installation has no wb_report.ip_hash values worth keeping).",
  );
}

const sql = postgres(dbUrl, {
  max: 1,
  ssl: dbUrl.includes("sslmode=require") ? "require" : false,
});

let unreadable = 0;
let unparsable = 0;
let resealedTotal = 0;

try {
  for (const { table, column } of TARGETS) {
    const rows = await sql`
      SELECT id, ${sql(column)} AS value
        FROM ${sql(table)}
       WHERE ${sql(column)} IS NOT NULL
         AND ${sql(column)} <> ''
       ORDER BY id
    `;

    let alreadyCurrent = 0;
    let pending = 0;
    let resealed = 0;
    let broken = 0;
    let malformed = 0;

    for (const row of rows) {
      const env = parseWbEnvelope(row.value);
      if (!env) {
        malformed++;
        continue;
      }

      // The new key first: a row that has already been re-encrypted is not
      // touched. That makes the run repeatable.
      if (tryDecryptWbEnvelope(newKey, env) !== null) {
        alreadyCurrent++;
        continue;
      }

      const plaintext = tryDecryptWbEnvelope(previousKey, env);
      if (plaintext === null) {
        // Neither the old nor the new key opens the row. That is not a case
        // for a silent skip: either the wrong PREVIOUS key is set or the
        // row is damaged.
        broken++;
        continue;
      }

      pending++;
      if (dryRun) continue;

      const sealed = encryptWbEnvelope(newKey, newKeyId, plaintext, env.aad);
      const res = await sql`
        UPDATE ${sql(table)}
           SET ${sql(column)} = ${sealed}
         WHERE id = ${row.id}
           AND ${sql(column)} = ${row.value}
      `;
      resealed += res.count;
    }

    unreadable += broken;
    unparsable += malformed;
    resealedTotal += resealed;

    const verb = dryRun ? "would re-seal" : "re-sealed";
    console.log(
      `${table}.${column}: ${rows.length} non-empty, ` +
        `${alreadyCurrent} already on the current key, ` +
        `${pending} ${verb}` +
        (dryRun ? "" : ` (${resealed} written)`) +
        (malformed ? `, ${malformed} not in an envelope format` : "") +
        (broken ? `, ${broken} UNREADABLE` : ""),
    );
  }
} finally {
  await sql.end();
}

if (unparsable > 0) {
  console.warn(
    `\n${unparsable} value(s) did not parse as a wb-crypto envelope. They were ` +
      "left untouched — check whether they were ever encrypted.",
  );
}

if (unreadable > 0) {
  console.error(
    `\n${unreadable} value(s) opened with NEITHER key. Nothing was changed for ` +
      "them.\nEither WB_ENCRYPTION_KEY_PREVIOUS is not the key these rows were " +
      "written with,\nor the ciphertext is damaged. Re-run once the right " +
      "previous key is set.",
  );
  process.exit(1);
}

if (!dryRun && resealedTotal > 0) {
  console.log(
    `\n${resealedTotal} value(s) re-sealed. Verify the application can read ` +
      "them,\nthen remove WB_ENCRYPTION_KEY_PREVIOUS from the environment — " +
      "leaving it set\nkeeps a second valid key alive and defeats the purpose " +
      "of the rotation.",
  );
}
