#!/usr/bin/env node
// A mail setting set in the server's `.env` reaches a container only if the
// compose file names it under that service's `environment:` — there is no
// `env_file`. Until 2026-10-23 neither production compose file forwarded
// RESEND_WEBHOOK_SECRET (the webhook answered 503 forever), RESEND_FROM_NAME
// or the MAIL_* tuning values, and docker-compose.production.yml dropped
// RESEND_FROM_EMAIL too, so mail went out from the built-in placeholder.
//
// This check reads every RESEND_*/MAIL_*/EMAIL_* variable the source reads and
// fails unless both compose files forward it to both `web` and `worker`.
//
// Usage: node scripts/check-compose-mail-env.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(process.cwd());
const COMPOSE_FILES = [
  "docker-compose.production.yml",
  "deploy/docker-compose.yml",
];
const SERVICES = ["web", "worker"];
const SOURCE_DIRS = [
  "apps/web/src",
  "apps/worker/src",
  "packages/email/src",
  "packages/mail/src",
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "node_modules" && name !== "__tests__") walk(p, out);
    } else if (/\.(ts|tsx|mjs|js)$/.test(name) && !/\.test\./.test(name)) {
      out.push(p);
    }
  }
  return out;
}

const vars = new Set();
for (const dir of SOURCE_DIRS) {
  for (const file of walk(join(ROOT, dir))) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(
      /process\.env\.((?:RESEND|MAIL|EMAIL)_[A-Z0-9_]+)/g,
    )) {
      vars.add(m[1]);
    }
  }
}

// The `environment:` keys of one top-level service, read by indentation.
function serviceKeys(text, service) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l === `  ${service}:`);
  if (start < 0) return null;
  const keys = new Set();
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^ {0,2}\S/.test(line)) break;
    const m = line.match(/^\s{6}([A-Z0-9_]+):/);
    if (m) keys.add(m[1]);
  }
  return keys;
}

const problems = [];
for (const file of COMPOSE_FILES) {
  const text = readFileSync(join(ROOT, file), "utf8");
  for (const service of SERVICES) {
    const keys = serviceKeys(text, service);
    if (!keys) {
      problems.push(`${file}: service "${service}" not found`);
      continue;
    }
    for (const v of [...vars].sort()) {
      if (!keys.has(v))
        problems.push(`${file}: ${service} does not forward ${v}`);
    }
  }
}

if (vars.size === 0)
  problems.push("no mail variables found in the source; the pattern is stale");

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `compose mail env: ${vars.size} variables forwarded to web and worker in ${COMPOSE_FILES.length} files`,
);
