#!/usr/bin/env node
/**
 * check-compose-db-roles.mjs — guard over the database roles in deployment.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-090, OP-091]
 *
 * The predecessor was an inline block in `.github/workflows/ci.yml`
 * ("Verify production runtime connects as non-superuser (grc_app) — web").
 * It checked three things and finished with the line
 *
 *     F-05 OK: web=grc_app (RLS enforced), worker=grc (privileged, cross-org).
 *
 * That line was already wrong at the time of the check: since WP9/S01-09 the
 * worker runs as `grc_worker` (NOSUPERUSER, BYPASSRLS). The guard did not
 * notice the switch because it never checked it — it only knew that the
 * worker must NOT set `APP_DATABASE_URL`, and that holds before and after
 * the switch. Measured: the same block passes green against a version in
 * which the worker line points at `postgresql://grc:${DB_PASSWORD}` again,
 * i.e. at the SUPERUSER. Exactly the regression it was supposed to guard
 * against is the only one it does not see.
 *
 * Hence new here, and as a standalone script instead of a YAML block: a
 * guard that cannot be run locally does not get cross-checked.
 *
 *   node scripts/check-compose-db-roles.mjs
 *   node scripts/check-compose-db-roles.mjs path/to/compose.yml   (single file)
 *
 * Rules checked, per compose file:
 *
 *  1. The web service declares `APP_DATABASE_URL` on `grc_app`.
 *     Without this role RLS is ineffective in production (pentest F-01).
 *  2. No service points `APP_DATABASE_URL` at `grc` (superuser) or at
 *     `grc_worker` (BYPASSRLS). `APP_DATABASE_URL` IS the RLS proof.
 *  3. Worker-like services (`worker`, `ops-metrics`) connect via
 *     `DATABASE_URL` as `grc_worker` — not as `grc`. They need BYPASSRLS for
 *     cross-org system jobs, but neither `COPY … TO PROGRAM` nor
 *     `ALTER SYSTEM` nor ownership rights.
 *  4. They declare no `APP_DATABASE_URL` (otherwise the job would run under
 *     RLS without org context and silently do nothing).
 *  5. The superuser `grc` appears only in the exceptions justified by name.
 *  6. OP-091: Every variable that supplies a password in a `postgresql://`
 *     URL carries the `:?` mandatory check at THIS point. `${VAR:-}` or
 *     `${VAR}` produce a set but invalid URL when the variable is missing —
 *     the service starts and fails later, instead of aborting readably at
 *     `docker compose up`.
 *
 * The guard also aborts if it does NOT find an expected service. A checker
 * that reports green on missing input is the defect Wave 0 found at two
 * other gates.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Services that may use the superuser `grc` — with justification. */
const SUPERUSER_ALLOWED = {
  web: "docker-entrypoint runs the migrations at container start; the runtime itself uses APP_DATABASE_URL (grc_app).",
  postgres: "the database itself.",
  "create-admin":
    "One-off run that creates the first administrator, writes to `user` without an org context.",
  "provision-roles": "creates grc_app/grc_worker — needs CREATEROLE and GRANT.",
};

/** Services that MUST connect as `grc_worker`, if they exist. */
const WORKER_SERVICES = ["worker", "ops-metrics"];

const FILES = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["docker-compose.production.yml", "deploy/docker-compose.yml"];

/**
 * Minimal, indentation-aware scanner instead of a YAML parser: `js-yaml` is
 * only in the tree as a transitive dependency, and a guard must not depend on
 * whether someone else's resolution still ships it tomorrow. All that is
 * needed anyway is "which service, which environment line" — both files are
 * consistently indented by two characters.
 */
function parseServices(text) {
  const lines = text.split("\n");
  const services = new Map();
  let inServices = false;
  let current = null;
  for (const line of lines) {
    if (/^services:\s*$/.test(line)) {
      inServices = true;
      continue;
    }
    if (!inServices) continue;
    // A column-0 line ends the services block.
    if (/^\S/.test(line)) {
      inServices = false;
      current = null;
      continue;
    }
    const svc = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (svc) {
      current = svc[1];
      services.set(current, []);
      continue;
    }
    if (current && line.trim() && !line.trim().startsWith("#")) {
      services.get(current).push(line);
    }
  }
  return services;
}

/** Value of an environment assignment `KEY: value` within a service. */
function envValue(lines, key) {
  const re = new RegExp(`^\\s+${key}:\\s*(.+?)\\s*$`);
  for (const l of lines) {
    const m = l.match(re);
    if (m) return m[1];
  }
  return null;
}

/** Role from a `postgresql://<role>:…` URL. */
function roleOf(url) {
  const m = url && url.match(/postgres(?:ql)?:\/\/([A-Za-z0-9_]+):/);
  return m ? m[1] : null;
}

const errors = [];
const notes = [];

for (const rel of FILES) {
  const file = path.isAbsolute(rel) ? rel : path.join(REPO, rel);
  if (!fs.existsSync(file)) {
    errors.push(`${rel}: file not found.`);
    continue;
  }
  const text = fs.readFileSync(file, "utf8");
  const services = parseServices(text);
  if (services.size === 0) {
    errors.push(`${rel}: no services: block recognised — the guard is blind.`);
    continue;
  }

  // ── Rule 1/2: web runs as grc_app ───────────────────────────────────
  const web = services.get("web");
  if (!web) {
    errors.push(`${rel}: service 'web' is missing — expected.`);
  } else {
    const appUrl = envValue(web, "APP_DATABASE_URL");
    if (!appUrl) {
      errors.push(
        `${rel} · web: APP_DATABASE_URL is missing. Without the non-superuser role grc_app, RLS has no effect in production (F-01/F-05).`,
      );
    } else if (roleOf(appUrl) !== "grc_app") {
      errors.push(
        `${rel} · web: APP_DATABASE_URL connects as '${roleOf(appUrl)}' instead of 'grc_app'.`,
      );
    } else {
      notes.push(`${rel} · web: APP_DATABASE_URL = grc_app`);
    }
  }

  for (const [name, lines] of services) {
    const appUrl = envValue(lines, "APP_DATABASE_URL");
    const dbUrl = envValue(lines, "DATABASE_URL");

    // ── Rule 2: APP_DATABASE_URL is the RLS proof ─────────────────────
    if (appUrl) {
      const r = roleOf(appUrl);
      if (r === "grc" || r === "grc_worker") {
        errors.push(
          `${rel} · ${name}: APP_DATABASE_URL connects as '${r}' — this role bypasses RLS (BYPASSRLS or SUPERUSER).`,
        );
      }
    }

    // ── Rule 3/4: worker services ─────────────────────────────────────
    if (WORKER_SERVICES.includes(name)) {
      if (!dbUrl) {
        errors.push(`${rel} · ${name}: DATABASE_URL is missing.`);
      } else if (roleOf(dbUrl) !== "grc_worker") {
        errors.push(
          `${rel} · ${name}: DATABASE_URL connects as '${roleOf(dbUrl)}' instead of 'grc_worker' (S01-09). ` +
            `SUPERUSER brings COPY … TO PROGRAM, ALTER SYSTEM and owner privileges — a cron job needs none of them.`,
        );
      } else {
        notes.push(`${rel} · ${name}: DATABASE_URL = grc_worker`);
      }
      if (appUrl) {
        errors.push(
          `${rel} · ${name}: declares APP_DATABASE_URL (${appUrl}). The service runs cross-org system jobs; under an RLS-filtered role without an org context it would silently do nothing.`,
        );
      }
    }

    // ── Rule 5: superuser only in named exceptions ────────────────────
    if (dbUrl && roleOf(dbUrl) === "grc" && !(name in SUPERUSER_ALLOWED)) {
      errors.push(
        `${rel} · ${name}: DATABASE_URL connects as superuser 'grc'. That is allowed only for: ${Object.keys(
          SUPERUSER_ALLOWED,
        ).join(", ")}.`,
      );
    }
  }

  // ── Rule 6 (OP-091): passwords in DB URLs require :? ────────────────
  // The search covers the whole file, not just services: a healthcheck or
  // a command can carry a URL too.
  const urlLines = text
    .split("\n")
    .filter((l) => /postgres(?:ql)?:\/\//.test(l) && !l.trim().startsWith("#"));
  for (const l of urlLines) {
    for (const m of l.matchAll(
      /postgres(?:ql)?:\/\/[A-Za-z0-9_]+:\$\{([A-Z_0-9]+)(:[-?][^}]*)?\}/g,
    )) {
      const [, varName, guard] = m;
      if (!guard || !guard.startsWith(":?")) {
        errors.push(
          `${rel}: \${${varName}${guard ?? ""}} supplies a DB password without the :? mandatory check. ` +
            `Compose then SETS the variable empty — there is no fallback but a valid-looking URL with an empty password (S01-11/S08-17).`,
        );
      }
    }
  }
}

if (errors.length) {
  console.error(
    `\n✗ ${errors.length} violation(s) of the role separation in the deployment:\n`,
  );
  for (const e of errors) console.error(`    ${e}`);
  console.error("");
  process.exit(1);
}

console.log("✓ Role separation in the deployment is in order:");
for (const n of notes) console.log(`    ${n}`);
