#!/usr/bin/env node
// ============================================================================
// #S08-12 (WP10) — CycloneDX 1.5 SBOM for ARCTOS.
//
// Before: no SBOM, neither generated nor published nor archived. So after a
// new advisory it was not possible to determine which already shipped images
// are affected — `npm audit` only ever describes today's tree.
//
// Generates two files under SBOM/:
//   SBOM/arctos-sbom.cdx.json       — full tree (prod + dev)
//   SBOM/arctos-sbom-prod.cdx.json  — only the shipped production tree
//
// Usage:
//   node scripts/generate-sbom.mjs [--out-dir SBOM] [--check]
//
// `--check` generates the SBOM into a temporary directory and compares it
// with the checked-in version (without the timestamp). That makes the SBOM
// verifiable in CI and it cannot go stale.
//
// Deliberately without network and without unpinned `npx`: the SBOM is built
// from the installed tree (`npm ls`) plus package-lock.json.
// ============================================================================
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { collectDependencies, rootManifest } from "./lib/dep-tree.mjs";

const args = process.argv.slice(2);
const outDirArg = args.indexOf("--out-dir");
const OUT_DIR = resolve(outDirArg >= 0 ? args[outDirArg + 1] : "SBOM");
const CHECK = args.includes("--check");
const ROOT = process.cwd();

function purl(name, version) {
  // pkg:npm/@scope/name@version — the scope slash stays unencoded (PURL spec).
  const [scope, bare] = name.startsWith("@") ? name.split("/") : [null, name];
  const encoded = scope
    ? `${encodeURIComponent(scope)}/${encodeURIComponent(bare)}`
    : encodeURIComponent(bare);
  return `pkg:npm/${encoded}@${encodeURIComponent(version)}`;
}

function licenseNode(expr) {
  if (!expr) return undefined;
  // CycloneDX: simple SPDX ID -> license.id, expression -> expression.
  if (/[()]| OR | AND | WITH /i.test(expr)) return [{ expression: expr }];
  if (
    /^SEE LICENSE IN /i.test(expr) ||
    expr === "UNLICENSED" ||
    expr === "UNKNOWN"
  ) {
    return [{ license: { name: expr } }];
  }
  return [{ license: { id: expr } }];
}

function hashesFor(entry) {
  const integrity = entry.integrity ?? entry.lockIntegrity;
  if (!integrity) return undefined;
  const out = [];
  for (const part of String(integrity).split(/\s+/)) {
    const [alg, b64] = part.split("-");
    const map = { sha512: "SHA-512", sha256: "SHA-256", sha1: "SHA-1" };
    if (!map[alg] || !b64) continue;
    out.push({
      alg: map[alg],
      content: Buffer.from(b64, "base64").toString("hex"),
    });
  }
  return out.length ? out : undefined;
}

function buildBom({ entries, scope, root, lock }) {
  const components = [];
  for (const entry of entries) {
    if (entry.isWorkspace || entry.private) continue; // own workspace packages
    const lockKey = Object.keys(lock.packages ?? {}).find(
      (k) =>
        k.endsWith(`node_modules/${entry.name}`) &&
        lock.packages[k].version === entry.version,
    );
    if (lockKey) {
      entry.lockIntegrity = lock.packages[lockKey].integrity ?? null;
      entry.lockResolved = lock.packages[lockKey].resolved ?? null;
    }

    // [OP-320] The tarball URL comes from the lockfile, not from the installed
    // tree. `npm ls` reports `resolved` only for packages it actually fetched;
    // for a tree reified from one that was already in place it omits the field,
    // and every `externalReferences` entry of type `distribution` then
    // disappears. Both SBOMs still list all 1047 / 518 components with
    // identical purls, so nothing looks missing -- only the download location
    // of each component is gone, which is precisely what an SBOM is consulted
    // for after an advisory.
    //
    // That made this gate depend on the state a runner's node_modules happened
    // to be in: a clean clone reproduced the checked-in files exactly while
    // runner-3 produced a different hash from the same commit and the same
    // lockfile (2026-10-13). OP-319 keeps node_modules between jobs, so the
    // condition is now the normal one here, not the exception.
    const resolved = entry.resolved ?? entry.lockResolved ?? null;
    components.push({
      type: "library",
      "bom-ref": purl(entry.name, entry.version),
      name: entry.name,
      version: entry.version,
      description: entry.description ?? undefined,
      purl: purl(entry.name, entry.version),
      licenses: licenseNode(entry.license),
      hashes: hashesFor(entry),
      externalReferences: [
        entry.homepage ? { type: "website", url: entry.homepage } : null,
        resolved && /^https?:/.test(resolved)
          ? { type: "distribution", url: resolved }
          : null,
      ].filter(Boolean),
      properties: [{ name: "arctos:scope", value: scope }],
    });
  }
  components.sort((a, b) => (a.purl < b.purl ? -1 : a.purl > b.purl ? 1 : 0));
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      tools: [
        {
          vendor: "ARCTOS",
          name: "scripts/generate-sbom.mjs",
          version: "1.0.0",
        },
      ],
      component: {
        type: "application",
        "bom-ref": purl(root.name ?? "grc-platform", root.version ?? "0.0.0"),
        name: root.name ?? "grc-platform",
        version: root.version ?? "0.0.0",
        licenses: licenseNode("PolyForm-Noncommercial-1.0.0"),
      },
      properties: [
        { name: "arctos:tree", value: scope },
        {
          name: "arctos:gitSha",
          value: process.env.GIT_SHA ?? process.env.GITHUB_SHA ?? "unknown",
        },
      ],
    },
    components,
  };
}

function stableWithoutTimestamp(bom) {
  const clone = JSON.parse(JSON.stringify(bom));
  delete clone.metadata.timestamp;
  clone.metadata.properties = (clone.metadata.properties ?? []).filter(
    (p) => p.name !== "arctos:gitSha",
  );
  return JSON.stringify(clone, null, 2);
}

const { all, prodKeys } = collectDependencies({ cwd: ROOT });
const root = rootManifest(ROOT);
const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));

const full = buildBom({ entries: [...all.values()], scope: "all", root, lock });
const prod = buildBom({
  entries: [...all.entries()]
    .filter(([k]) => prodKeys.has(k))
    .map(([, v]) => v),
  scope: "production",
  root,
  lock,
});

const targets = [
  { file: join(OUT_DIR, "arctos-sbom.cdx.json"), bom: full },
  { file: join(OUT_DIR, "arctos-sbom-prod.cdx.json"), bom: prod },
];

if (CHECK) {
  let failed = false;
  for (const { file, bom } of targets) {
    if (!existsSync(file)) {
      console.error(
        `✗ SBOM missing: ${file} — run \`npm run sbom\` and commit.`,
      );
      failed = true;
      continue;
    }
    const onDisk = stableWithoutTimestamp(
      JSON.parse(readFileSync(file, "utf8")),
    );
    const fresh = stableWithoutTimestamp(bom);
    if (onDisk !== fresh) {
      const h = (s) =>
        createHash("sha256").update(s).digest("hex").slice(0, 12);
      console.error(
        `✗ SBOM out of date: ${file} (committed ${h(onDisk)}, expected ${h(fresh)}) — ` +
          `run \`npm run sbom\` and commit.`,
      );
      failed = true;
    } else {
      console.log(
        `✓ ${file} is up to date (${bom.components.length} components).`,
      );
    }
  }
  process.exit(failed ? 1 : 0);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const { file, bom } of targets) {
  writeFileSync(file, JSON.stringify(bom, null, 2) + "\n");
  console.log(`SBOM written: ${file} (${bom.components.length} components)`);
}
