#!/usr/bin/env node
// ============================================================================
// #S13-10 (WP10) — start-up validation of the mandatory configuration.
//
// Starting point according to the audit: there was NONE. An operator who set
// only `DATABASE_URL` via `deploy/docker-compose.yml`, their own k8s manifest
// or `docker run` got an installation that started normally, answered
// `/api/v1/health` with 200 and executed every request as superuser `grc`
// (BYPASSRLS) — every tenant saw every other tenant's data, without any
// signal.
//
// WP2 closed half of this: `assertRuntimeRoleIsolation()` in
// `packages/db/src/index.ts` terminates the process if the runtime pool
// connects with privileges. But that only takes effect AFTER the first
// connection and only covers the database role. This script is the upstream
// half: it runs BEFORE the application starts, in the entrypoint, needs no
// database and checks the remaining mandatory variables.
//
// Usage (entrypoint, see scripts/prestart.sh):
//   node scripts/assert-runtime-config.mjs --role web|worker
//
// Outside NODE_ENV=production it warns instead of exiting.
// ============================================================================

const roleArg = process.argv.indexOf("--role");
const ROLE =
  roleArg >= 0 ? process.argv[roleArg + 1] : (process.env.ARCTOS_ROLE ?? "web");
const PROD = process.env.NODE_ENV === "production";

const HEX = (n) => new RegExp(`^[0-9a-fA-F]{${n * 2}}$`);
// Apply only to secret values — a URL may contain "example".
const isPlaceholder = (v) =>
  /generate-|generate a |change[-_ ]?me|placeholder|do-not-use|^<.*>$|^\s*$/i.test(
    v ?? "",
  );
const isSecretName = (name) =>
  /(SECRET|KEY|PASSWORD|TOKEN|CREDENTIAL|DATABASE_URL)/.test(name);

/**
 * @type {Array<{
 *   name: string, roles: string[], why: string,
 *   validate?: (v: string) => string | null,
 *   requiredIf?: () => boolean,
 * }>}
 */
const RULES = [
  {
    name: "DATABASE_URL",
    roles: ["web", "worker"],
    why: "Migration/provisioning connection (superuser grc).",
    validate: (v) =>
      /^postgres(ql)?:\/\//.test(v) ? null : "not a postgres:// URL",
  },
  {
    name: "APP_DATABASE_URL",
    roles: ["web"],
    why:
      "Runtime pool of the web app. If it is missing, the code falls back to " +
      "DATABASE_URL (superuser, BYPASSRLS) and RLS has no effect (#S13-09/#S13-10).",
    validate: (v) => {
      if (!/^postgres(ql)?:\/\//.test(v)) return "not a postgres:// URL";
      if (/^postgres(ql)?:\/\/grc:/.test(v))
        return "points at the superuser grc — RLS would be bypassed";
      const m = /^postgres(ql)?:\/\/[^:/@]+:([^@]*)@/.exec(v);
      if (m && m[2] === "")
        return "empty password (GRC_APP_PASSWORD not set) — the connection will fail";
      return null;
    },
  },
  {
    name: "AUTH_SECRET",
    roles: ["web"],
    why: "Signing key of the sessions (Auth.js).",
    validate: (v) => (v.length >= 32 ? null : "shorter than 32 characters"),
  },
  {
    name: "CRON_SECRET",
    roles: ["web", "worker"],
    why: "Shared secret of the worker's /crons/* endpoints.",
    validate: (v) => (v.length >= 16 ? null : "shorter than 16 characters"),
  },
  {
    name: "AUDIT_SEAL_KEY",
    roles: ["web", "worker"],
    why:
      "HMAC seal of the audit anchors (WP4/S03-01). Without it the anchors " +
      "are chained but not signed — the chain then provides an integrity " +
      "check, not tamper evidence against a database superuser.",
    validate: (v) =>
      HEX(32).test(v)
        ? null
        : "not a 64-digit hex value (openssl rand -hex 32)",
  },
  {
    name: "PII_PSEUDONYM_KEY",
    roles: ["web", "worker"],
    why:
      "HMAC key of the pseudonymisation in the audit trail (WP8/S07-03). " +
      "Without it an installation key IN the database is used — the " +
      "'additional information' under Art. 4(5) GDPR would then sit in the " +
      "same dump as the pseudonymised data.",
    validate: (v) =>
      HEX(32).test(v)
        ? null
        : "not a 64-digit hex value (openssl rand -hex 32)",
  },
  {
    name: "WB_ENCRYPTION_KEY",
    roles: ["web", "worker"],
    why: "AES-256-GCM of the whistleblower reports (HinSchG).",
    validate: (v) => (HEX(32).test(v) ? null : "not a 64-digit hex value"),
  },
  {
    name: "CONNECTOR_ENCRYPTION_KEY",
    roles: ["web", "worker"],
    why: "Encryption of stored connector credentials.",
    validate: (v) => (HEX(32).test(v) ? null : "not a 64-digit hex value"),
  },
  {
    name: "SECRET_ENCRYPTION_KEY",
    roles: ["web", "worker"],
    why: "Encryption of individual secret columns (SSO/OIDC, OAuth refresh).",
    validate: (v) =>
      v.length >= 32 ? null : "too short (32 bytes as hex or base64 expected)",
  },
  {
    name: "REDIS_URL",
    roles: ["web"],
    why:
      "Shared rate-limiting backend (WP9/S10-05). Without Redis the limiter " +
      "is process-local: with N web containers the effective limit is " +
      "N × capacity and every restart lifts a login lockout.",
    validate: (v) => (/^rediss?:\/\//.test(v) ? null : "not a redis:// URL"),
  },
  {
    name: "GRC_WORKER_PASSWORD",
    roles: ["worker"],
    why:
      "Password of the worker role grc_worker (WP2/S01-09, BYPASSRLS without " +
      "SUPERUSER). deploy/provision-grc-app.sh must have run with it.",
  },
  {
    name: "AUTH_URL",
    roles: ["web"],
    why: "Public base URL for SSO/SCIM/SAML callbacks.",
    validate: (v) =>
      PROD && !/^https:\/\//.test(v)
        ? "in production the base URL must be https"
        : null,
    requiredIf: () => !process.env.NEXTAUTH_URL,
  },
];

// Additional rules that check not a single variable but a combination.
const CROSS_RULES = [
  {
    check: () =>
      process.env.STORAGE_BACKEND === "s3" &&
      !(
        process.env.S3_BUCKET &&
        process.env.S3_ACCESS_KEY_ID &&
        process.env.S3_SECRET_ACCESS_KEY
      ),
    message:
      "STORAGE_BACKEND=s3, but S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY " +
      "are incomplete — every DMS upload would fail.",
    roles: ["web", "worker"],
  },
  {
    check: () =>
      (process.env.STORAGE_BACKEND ?? "local") === "local" &&
      !process.env.UPLOAD_DIR,
    message:
      "STORAGE_BACKEND=local without UPLOAD_DIR: the DMS files end up in the " +
      "container file system and are gone after the next `docker compose up -d` " +
      "(#S13-09b). Set UPLOAD_DIR and mount it as a volume.",
    roles: ["web"],
    warnOnly: true,
  },
  {
    check: () =>
      ROLE === "web" && process.env.ARCTOS_ALLOW_PRIVILEGED_DB === "true",
    message:
      "ARCTOS_ALLOW_PRIVILEGED_DB=true is set for the WEB app. This " +
      "exception is meant for the worker only; for the web app it removes " +
      "tenant isolation (#S01-10).",
    roles: ["web"],
  },
  {
    check: () =>
      process.env.ALLOW_DEMO_SEED_IN_PROD === "true" ||
      process.env.SEED_DEMO_DATA === "true",
    message:
      "Demo seed enabled in production (ALLOW_DEMO_SEED_IN_PROD / " +
      "SEED_DEMO_DATA). The seed creates accounts with publicly known " +
      "passwords (#SEC-F04, #S13-09e).",
    roles: ["web", "worker"],
  },
];

const errors = [];
const warnings = [];

for (const rule of RULES) {
  if (!rule.roles.includes(ROLE)) continue;
  if (rule.requiredIf && !rule.requiredIf()) continue;
  const value = process.env[rule.name];
  if (value === undefined || value === "") {
    errors.push(`${rule.name} is not set. ${rule.why}`);
    continue;
  }
  if (isSecretName(rule.name) && isPlaceholder(value)) {
    errors.push(
      `${rule.name} still holds the placeholder value from .env.example ("${value.slice(0, 24)}…"). ` +
        rule.why,
    );
    continue;
  }
  const problem = rule.validate?.(value);
  if (problem) errors.push(`${rule.name}: ${problem}. ${rule.why}`);
}

for (const rule of CROSS_RULES) {
  if (!rule.roles.includes(ROLE)) continue;
  let hit = false;
  try {
    hit = rule.check();
  } catch {
    hit = false;
  }
  if (!hit) continue;
  (rule.warnOnly ? warnings : errors).push(rule.message);
}

const label = `[config:${ROLE}]`;
for (const w of warnings) console.warn(`${label} WARNING: ${w}`);

if (!errors.length) {
  console.log(
    `${label} Mandatory configuration complete (${RULES.filter((r) => r.roles.includes(ROLE)).length} variables checked).`,
  );
  process.exit(0);
}

const header = PROD
  ? `${label} FATAL: the mandatory configuration is incomplete — start-up is aborted.`
  : `${label} WARNING: the mandatory configuration is incomplete (not fatal outside NODE_ENV=production).`;
console.error(header);
for (const e of errors) console.error(`  ✗ ${e}`);
console.error(
  `${label} Reference: .env.example, docs/env-vars-reference.md and ` +
    `docs/runbook.md §1 (mandatory operating variables).`,
);
process.exit(PROD ? 78 : 0); // 78 = EX_CONFIG (sysexits.h)
