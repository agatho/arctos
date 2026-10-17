// ============================================================================
// Gemeinsame Basis für SBOM (#S08-12), NOTICE (#S08-16) und Lizenz-Gate
// (#S08-10). Liest den installierten Baum aus `npm ls` und reichert jeden
// Knoten mit den Lizenzangaben aus seiner package.json und den tatsächlich
// vorhandenen Lizenzdateien an.
//
// Bewusst ohne Netzwerkzugriff und ohne `npx <ungepinntes-paket>`: ein
// Sicherheits-/Compliance-Prüfschritt darf keinen unversionierten Fremdcode
// zur Laufzeit nachladen (das war einer der vier Defekte aus S08-10).
// ============================================================================
import { npmAusfuehren } from "./npm-befehl.mjs";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const LICENSE_FILE_RE =
  /^(LICEN[CS]E|COPYING|NOTICE|UNLICENSE)(\.[A-Za-z0-9._-]+)?$/i;

function npmLs(cwd, omitDev) {
  const args = ["ls", "--all", "--json", "--long"];
  if (omitDev) args.push("--omit=dev");
  let out;
  try {
    out = npmAusfuehren(args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (e) {
    // `npm ls` exitet != 0 bei extraneous/invalid — stdout bleibt gültiges JSON.
    out = e.stdout;
    if (!out) throw e;
  }
  return JSON.parse(out);
}

function walk(node, sink, isRoot = false) {
  for (const [name, dep] of Object.entries(node.dependencies ?? {})) {
    if (dep.version == null) continue; // nicht installiert / link-only
    const key = `${name}@${dep.version}`;
    if (!sink.has(key)) {
      sink.set(key, {
        name,
        version: dep.version,
        path: dep.path ?? null,
        resolved: dep.resolved ?? null,
        integrity: dep._integrity ?? dep.integrity ?? null,
        license: dep.license ?? null,
        description: dep.description ?? null,
        homepage: dep.homepage ?? null,
        author:
          typeof dep.author === "string"
            ? dep.author
            : (dep.author?.name ?? null),
        isWorkspace:
          Boolean(dep.resolved?.startsWith?.("file:")) ||
          dep.linkedFrom != null,
      });
    }
    walk(dep, sink);
  }
  void isRoot;
}

/** Liest Lizenzangaben und -dateien direkt aus dem installierten Paket. */
function enrichFromDisk(entry) {
  if (!entry.path || !existsSync(entry.path)) return entry;
  try {
    const pkg = JSON.parse(
      readFileSync(join(entry.path, "package.json"), "utf8"),
    );
    if (!entry.license) {
      if (typeof pkg.license === "string") entry.license = pkg.license;
      else if (pkg.license?.type) entry.license = pkg.license.type;
      else if (Array.isArray(pkg.licenses))
        entry.license = pkg.licenses.map((l) => l.type ?? l).join(" OR ");
    }
    entry.description ??= pkg.description ?? null;
    entry.homepage ??= pkg.homepage ?? null;
    entry.repository ??=
      typeof pkg.repository === "string"
        ? pkg.repository
        : (pkg.repository?.url ?? null);
    if (!entry.author) {
      entry.author =
        typeof pkg.author === "string"
          ? pkg.author
          : (pkg.author?.name ?? null);
    }
    entry.private = Boolean(pkg.private);
  } catch {
    /* defekte package.json — Knoten bleibt wie er ist */
  }
  const files = [];
  try {
    for (const f of readdirSync(entry.path)) {
      if (!LICENSE_FILE_RE.test(f)) continue;
      const p = join(entry.path, f);
      try {
        if (!statSync(p).isFile()) continue;
        files.push({ file: f, text: readFileSync(p, "utf8") });
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
  entry.licenseFiles = files;
  return entry;
}

/**
 * @param {object} [opts]
 * @param {string} [opts.cwd] Repo-Wurzel.
 * @returns {{ all: Map<string, object>, prodKeys: Set<string> }}
 */
// [OP-289] Platform-constrained packages come from the LOCKFILE, never from
// the installed tree.
//
// A package carrying an `os` or `cpu` constraint installs only on matching
// hosts, so `npm ls` returns a different set on Windows, Linux and macOS. Both
// generators and the licence gate read that tree, which made every artefact a
// description of whoever generated it rather than of the product. Measured
// 2026-10-08: 219 such packages in this lockfile, 90 of them production, 35 of
// those carrying LGPL-3.0-or-later or MPL-2.0 attribution duties.
//
// The consequence was not cosmetic. ARCTOS ships as a Linux container, and
// THIRD-PARTY-LICENSES.md -- generated on Windows -- documented
// `lightningcss-win32-x64-msvc` while omitting every Linux binary the image
// actually contains. CI never said so, because the licence gate sits behind
// `npm audit` in the `security` job and that step failed on every run for
// weeks, short-circuiting the five checks after it.
//
// Two properties follow from reading the lockfile for these:
//
//   * the artefacts describe the SHIPPED set, every platform, not the host's;
//   * the output is identical on every host, so the `--check` gates mean
//     something. No Windows-generated manifest could satisfy them: the licence
//     gate wants a superset of what is installed, while the freshness checks
//     want equality with what CI generates on Linux.
//
// The host's own variant is overridden too, deliberately. Leaving it
// tree-derived would embed its licence TEXT while every other variant carried
// only an identifier -- the same host-dependence, one level further down.
function platformPackagesFromLock(root) {
  const lockPath = join(root, "package-lock.json");
  if (!existsSync(lockPath)) return [];
  let lock;
  try {
    lock = JSON.parse(readFileSync(lockPath, "utf8"));
  } catch {
    return []; // A broken lockfile is not this helper's error to report.
  }
  const out = [];
  for (const [path, meta] of Object.entries(lock.packages ?? {})) {
    if (!path.startsWith("node_modules/")) continue; // workspace entry
    if (!meta.os && !meta.cpu) continue;
    if (!meta.version) continue;
    const name = path.slice(path.lastIndexOf("node_modules/") + 13);
    out.push({
      key: `${name}@${meta.version}`,
      devOnly: Boolean(meta.dev),
      entry: {
        name,
        version: meta.version,
        // No path, so `enrichFromDisk` returns early and nothing from this
        // host's disk reaches the output.
        path: null,
        resolved: meta.resolved ?? null,
        integrity: meta.integrity ?? null,
        license: meta.license ?? null,
        description: null,
        homepage: null,
        author: null,
        isWorkspace: false,
        platformConstrained: true,
        platforms: [
          ...(meta.os ?? []).map((o) => `os:${o}`),
          ...(meta.cpu ?? []).map((c) => `cpu:${c}`),
        ],
        licenseFiles: [],
      },
    });
  }
  return out;
}

export function collectDependencies({ cwd = process.cwd() } = {}) {
  const root = resolve(cwd);
  const all = new Map();
  walk(npmLs(root, false), all, true);
  const prod = new Map();
  walk(npmLs(root, true), prod, true);
  for (const entry of all.values()) enrichFromDisk(entry);

  // After enrichment, so the override cannot be re-enriched from disk.
  for (const { key, devOnly, entry } of platformPackagesFromLock(root)) {
    all.set(key, entry);
    if (devOnly) prod.delete(key);
    else prod.set(key, entry);
  }

  return { all, prodKeys: new Set(prod.keys()) };
}

export function rootManifest(cwd = process.cwd()) {
  return JSON.parse(readFileSync(join(resolve(cwd), "package.json"), "utf8"));
}
