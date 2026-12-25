#!/usr/bin/env node
// ============================================================================
// [ARCTOS-FULL-2026-08-31 · OP-259] What one service writes and the other
// reads must live on a shared volume
// ============================================================================
//
// `packages/reporting/src/generator.ts` writes the report and stores the
// ABSOLUTE path in `report_generation_log.file_path`. The download route
// `apps/web/.../reports/jobs/[id]/download/route.ts:52` then does
// `fs.readFile(log.filePath)`. It is generated in the worker, served by `web`.
//
// Without a shared volume that is correct exactly as long as both services
// are the same process. In `docker-compose.production.yml` they are not: both
// have `read_only: true` and each its OWN `tmpfs: - /tmp`. The default of
// `REPORT_OUTPUT_DIR` is `os.tmpdir()/arctos-reports` — i.e. container-
// private. Every download of a scheduled report ends in production with
// ENOENT, and on restart the file is gone anyway.
//
// `uploads` has always shown how to do it right: the same named volume in
// both services, plus `UPLOAD_DIR` set in both. This check records that every
// path shared in this way meets these three conditions.
// ============================================================================

import { existsSync, readFileSync } from "node:fs";
import yaml from "js-yaml";

// Environment variable → the named volume its path must live on.
// New shared path? Add it here.
const SHARED_PATHS = [
  { env: "UPLOAD_DIR", volume: "uploads", services: ["web", "worker"] },
  { env: "REPORT_OUTPUT_DIR", volume: "reports", services: ["web", "worker"] },
];

const FILES = ["docker-compose.production.yml", "deploy/docker-compose.yml"];

const findings = [];
let checked = 0;

for (const file of FILES) {
  if (!existsSync(file)) {
    findings.push(`${file} is missing — without it this check checks nothing.`);
    continue;
  }
  // `json: false` means: duplicate keys are an ERROR, not the silently kept
  // last one. That is exactly how OP-260 came to light —
  // `TRUSTED_PROXY_HOPS` appeared twice in the same `environment:` block. The
  // value was the same both times, so there was no effect; the setup was
  // what was dangerous. The same class as OP-239 in `ci.yml`, except that
  // there `check-workflow-yaml.mjs` checked it and here, until today, nobody.
  let doc;
  try {
    doc = yaml.load(readFileSync(file, "utf8"), { json: false });
  } catch (e) {
    findings.push(
      `${file}: YAML cannot be loaded — ${e.reason ?? e.message}` +
        (e.mark ? ` (line ${e.mark.line + 1})` : ""),
    );
    continue;
  }
  const composeServices = doc?.services ?? {};
  const volumes = doc?.volumes ?? {};

  for (const { env, volume, services } of SHARED_PATHS) {
    checked++;

    if (!(volume in volumes)) {
      findings.push(
        `${file}: the named volume \`${volume}\` is not declared ` +
          `but is needed for \`${env}\`.`,
      );
    }

    for (const name of services) {
      const svc = composeServices[name];
      if (!svc) {
        findings.push(`${file}: service \`${name}\` is missing.`);
        continue;
      }

      const mounts = (svc.volumes ?? []).map(String);
      const mount = mounts.find((m) => m.split(":")[0] === volume);
      if (!mount) {
        findings.push(
          `${file}: service \`${name}\` does not mount \`${volume}\`. ` +
            `What ${services.join(" and ")} share must be in BOTH ` +
            `— otherwise one of them writes to its own file system (OP-259).`,
        );
        continue;
      }

      const target = mount.split(":")[1];
      const value = svc.environment?.[env];
      if (value == null) {
        findings.push(
          `${file}: service \`${name}\` does not set \`${env}\`. Without the ` +
            `variable the code falls back to a container-private default, ` +
            `and the volume above it has no effect.`,
        );
        continue;
      }

      // `${VAR:-/app/reports}` → the default is what applies without a .env.
      const fallback = String(value).replace(/^\$\{[^:}]+:-(.*)\}$/, "$1");
      if (!fallback.startsWith(target)) {
        findings.push(
          `${file}: service \`${name}\` sets \`${env}=${fallback}\`, but the volume ` +
            `\`${volume}\` is mounted at \`${target}\`. The path is therefore ` +
            `NOT on the shared volume.`,
        );
      }
    }
  }
}

console.log(
  `Shared paths: ${checked} combination(s) of variable and service checked.`,
);
if (findings.length > 0) {
  console.error("\n✗ Shared paths between the services:\n");
  for (const b of findings) console.error(`  - ${b}`);
  console.error("");
  process.exit(1);
}
console.log("\n✓ Every shared path lives on the same volume in both services.");
