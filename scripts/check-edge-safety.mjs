#!/usr/bin/env node
// ============================================================================
// [OP-290] No Node built-in may be reachable from an edge-runtime entry point.
//
// WHY THIS EXISTS
//
// `apps/web/src/middleware.ts` runs in the Vercel/Next edge runtime, which has
// no Node built-ins. It imported `authConfig` from `@grc/auth` -- the package
// INDEX -- and the index re-exports Node-only modules on purpose. OP-284 added
// `./account-token` to it, which does
//
//     import { randomBytes, createHash } from "node:crypto";
//
// at top level. The edge bundle then contained `node:crypto`, the runtime
// could not load it, and the middleware threw on MODULE EVALUATION. A
// middleware that throws there does not fall through: it answers EVERY matched
// request with a 500. The whole application was down in any production build.
//
// WHY NOTHING CAUGHT IT
//
//   * `next dev` evaluates middleware in Node, so dev was fine;
//   * `next build` compiles the edge bundle without evaluating it, so the
//     build was green;
//   * the only job that would have noticed is the Playwright E2E, and it
//     reported "Start web server (background) failed" -- which reads like
//     runner flake. The server was up. `/login` was returning 500 to every
//     poll, and `curl -fsS` reports a 500 the same way it reports a refused
//     connection.
//
// So three signals all said something other than what was true. That is the
// argument for a static gate: the property is decidable without a build, a
// server, or a browser.
//
// WHAT IT CHECKS
//
// Entry points are `middleware.ts` plus every file declaring
// `export const runtime = "edge"`. From each, it walks the static import graph
// through our own source -- relative paths, the `@/*` alias, and `@grc/*`
// workspace packages resolved through their `exports` maps -- and fails if the
// graph reaches a Node built-in. Bare third-party imports are not followed:
// they are the bundler's business, and following them would make this gate a
// resolver.
//
// Type-only imports are skipped. `import type { X } from "y"` is erased before
// bundling and cannot drag a runtime module in with it.
//
// The report prints the CHAIN, not just the offending file. The chain is the
// part that was expensive to work out by hand.
// ============================================================================
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { builtinModules } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { globSync } from "node:fs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WEB_SRC = join(REPO, "apps", "web", "src");

/** `node:fs` and bare `fs` are the same hazard. */
const BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
]);

const isBuiltin = (spec) =>
  BUILTINS.has(spec) || BUILTINS.has(`node:${spec.split("/")[0]}`);

const EXTS = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs"];

function resolveFile(base) {
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const e of EXTS) if (existsSync(base + e)) return base + e;
  for (const e of EXTS) {
    const i = join(base, `index${e}`);
    if (existsSync(i)) return i;
  }
  return null;
}

/** Workspace package -> the file its `exports` map points a subpath at. */
const workspaceCache = new Map();
function resolveWorkspace(spec) {
  const m = /^(@grc\/[^/]+)(\/.*)?$/.exec(spec);
  if (!m) return null;
  const [, pkgName, sub] = m;
  const short = pkgName.slice("@grc/".length);

  if (!workspaceCache.has(pkgName)) {
    let dir = null;
    for (const candidate of [
      join(REPO, "packages", short),
      join(REPO, "apps", short),
    ]) {
      if (existsSync(join(candidate, "package.json"))) dir = candidate;
    }
    workspaceCache.set(
      pkgName,
      dir
        ? {
            dir,
            pkg: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")),
          }
        : null,
    );
  }
  const found = workspaceCache.get(pkgName);
  if (!found) return null;

  const key = sub ? `.${sub}` : ".";
  const exp = found.pkg.exports?.[key];
  const target =
    typeof exp === "string"
      ? exp
      : (exp?.import ?? exp?.default ?? (key === "." ? found.pkg.main : null));

  // No exports entry for this subpath: the bundler would fail too, but that is
  // its error to report, not ours.
  if (!target) return null;
  return resolveFile(join(found.dir, target));
}

function resolveSpec(spec, fromFile) {
  if (spec.startsWith("."))
    return resolveFile(resolve(dirname(fromFile), spec));
  if (spec.startsWith("@/")) return resolveFile(join(WEB_SRC, spec.slice(2)));
  if (spec.startsWith("@grc/")) return resolveWorkspace(spec);
  return null; // bare third-party: not ours to follow
}

/**
 * Static import specifiers, minus the type-only ones.
 *
 * Deliberately a regex rather than a parser: a parser is a dependency, and a
 * gate that cannot run because its parser failed to install is worse than one
 * that occasionally follows an import inside a comment. Over-following is
 * safe here -- it can only widen the graph, never narrow it.
 */
function importsOf(file) {
  const src = readFileSync(file, "utf8");
  const specs = new Set();

  // `import ... from "x"` / `export ... from "x"`, skipping `import type`.
  const re =
    /(?:^|\n)\s*(?:import|export)\s+(type\s+)?([\s\S]*?)\s*from\s*["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m[1]) continue; // `import type { ... } from` -- erased
    specs.add(m[3]);
  }

  // Side-effect imports: `import "x";`
  for (const s of src.matchAll(/(?:^|\n)\s*import\s*["']([^"']+)["']/g)) {
    specs.add(s[1]);
  }

  // `import("x")` and `require("x")`
  for (const s of src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']/g)) {
    specs.add(s[1]);
  }
  for (const s of src.matchAll(/\brequire\s*\(\s*["']([^"']+)["']/g)) {
    specs.add(s[1]);
  }

  return [...specs];
}

/** Entry points: the middleware, plus anything declaring the edge runtime. */
function entryPoints() {
  const entries = [];
  // `proxy.*` is included because Next 16 is renaming `middleware` to
  // `proxy` and already prints the codemod hint on every build. Without it,
  // running that codemod would leave this gate with no entry point to check.
  // It would exit 1 rather than pass vacuously -- but a gate that fails
  // because it cannot find its subject invites being switched off, so it
  // recognises both names instead.
  for (const name of [
    "middleware.ts",
    "middleware.tsx",
    "middleware.js",
    "proxy.ts",
    "proxy.tsx",
    "proxy.js",
  ]) {
    const p = join(WEB_SRC, name);
    if (existsSync(p)) entries.push(p);
  }
  const candidates = globSync("**/*.{ts,tsx}", { cwd: WEB_SRC });
  for (const rel of candidates) {
    const p = join(WEB_SRC, rel);
    if (entries.includes(p)) continue;
    let src;
    try {
      src = readFileSync(p, "utf8");
    } catch {
      continue;
    }
    if (/export\s+const\s+runtime\s*=\s*["']edge["']/.test(src))
      entries.push(p);
  }
  return entries;
}

/** Breadth-first, so the reported chain is the SHORTEST route to the hazard. */
function findBuiltinChain(entry) {
  const queue = [[entry]];
  const seen = new Set([entry]);

  while (queue.length > 0) {
    const chain = queue.shift();
    const file = chain[chain.length - 1];

    let specs;
    try {
      specs = importsOf(file);
    } catch {
      continue;
    }

    for (const spec of specs) {
      if (isBuiltin(spec)) return { chain, spec };
      const next = resolveSpec(spec, file);
      if (!next || seen.has(next)) continue;
      seen.add(next);
      queue.push([...chain, next]);
    }
  }
  return null;
}

const rel = (p) => relative(REPO, p).replace(/\\/g, "/");

// Exported so the gate's own behaviour can be asserted, and so a test can
// point the walker at a fixture tree instead of this repository. See
// packages/db/tests/unit/edge-safety.test.ts -- a gate nobody has watched
// fail is a gate that proves nothing.
export { isBuiltin, importsOf, resolveSpec, findBuiltinChain, entryPoints };

function main() {
  const entries = entryPoints();
  if (entries.length === 0) {
    console.error(
      "check-edge-safety: no edge entry point found -- is this the repo root?",
    );
    process.exit(1);
  }

  const failures = [];
  for (const entry of entries) {
    const hit = findBuiltinChain(entry);
    if (hit) failures.push({ entry, ...hit });
  }

  if (failures.length === 0) {
    console.log(
      `check-edge-safety: OK -- ${entries.length} edge entry point(s) reach no Node built-in`,
    );
    for (const e of entries) console.log(`  entry: ${rel(e)}`);
    process.exit(0);
  }

  console.error("check-edge-safety: FAILED\n");
  for (const { entry, chain, spec } of failures) {
    console.error(
      `Edge entry point ${rel(entry)} can reach the Node built-in "${spec}":\n`,
    );
    chain.forEach((f, i) =>
      console.error(`  ${"  ".repeat(i)}${i === 0 ? "" : "-> "}${rel(f)}`),
    );
    console.error(
      `  ${"  ".repeat(chain.length)}-> ${spec}   <-- not available in the edge runtime\n`,
    );
  }
  console.error(
    [
      "The edge runtime has no Node built-ins. A middleware that imports one throws",
      "on module evaluation, and every matched request answers 500 -- in production",
      "builds only, which is why dev and `next build` both stay quiet about it.",
      "",
      "Fix it by importing from a narrow, edge-safe module instead of a package",
      "index that also re-exports Node-only code (see OP-290).",
    ].join("\n"),
  );
  process.exit(1);
}

// Only when invoked as a command, so importing this file for a test does not
// exit the test runner.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
