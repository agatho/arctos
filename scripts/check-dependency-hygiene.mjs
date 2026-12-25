#!/usr/bin/env node
// ============================================================================
// check-dependency-hygiene.mjs
//
// [ARCTOS-FULL-2026-08-31 / WP10 · S08-06 / S08-19]
//
// WHY THIS CHECK EXISTS
//
// During the final verification of this work package it turned out that
// `react-grid-layout@1.5.3` — a PRODUCTION dependency of apps/web — shipped
// the following in its published tarball:
//
//   · `ip_fetcher`     — an executable Mach-O arm64 binary (33 KB)
//   · `ip_fetcher.c`   — its source: a curl example that fetches the
//                        machine's own public IP from https://ifconfig.me
//   · `yarn-error.log` — 374 KB of the maintainer's working-directory log
//
// The cause is a missing `files` field in the package's package.json:
// npm publish included the entire working directory.
//
// TO KEEP THE ASSESSMENT HONEST: the binary was INEFFECTIVE in our tree —
// no `bin` entry, no install hook, referenced by no JS, and for the wrong
// architecture (arm64 Mach-O on an x64 Linux build). The same goes for the
// package's `dev` script, which called `npx @react-grab/claude-code@latest`:
// `dev` never runs when a tarball is installed. So there was NO incident
// here, and this file does not claim one either.
//
// The point is the blind spot: NOTHING in the repository would have noticed
// that a production dependency brings along an executable binary and 374 KB
// of someone else's log. `npm audit` only knows CVEs, Dependabot only
// versions, the licence check only SPDX expressions. Had something effective
// come along through the same gap, it would have passed just the same.
//
// The concrete case is fixed by the jump to 1.5.4 (where all three files and
// the `npx` script are removed). This check makes sure the next case gets
// noticed.
//
// WHAT IS CHECKED (only in the PRODUCTION TREE, `npm ls --omit=dev`):
//
//   1. Executable binary files (ELF, Mach-O, PE) in packages that have no
//      reason for them — i.e. declare neither a `bin` field nor a known
//      native build chain.
//   2. Install hooks (preinstall/install/postinstall) — they run on every
//      `npm install` without `--ignore-scripts` with the caller's rights. In
//      CI and the Dockerfile we install with `--ignore-scripts`; this list
//      says what is being relied on there. `prepare` does NOT count: it only
//      runs when installing from a Git URL.
//   3. Install hooks that load code from the network (`npx <package>@latest`,
//      `curl … | sh`). Deliberately ONLY in the hooks: a package's other
//      scripts (`build`, `dev`, `test`) never run on our side.
//   4. Working files published by accident
//      (yarn-error.log, npm-debug.log, .env, .npmrc with a token).
//
// Known, assessed cases are listed in ACKNOWLEDGED and appear in the report
// separately from the findings — the same stance as in
// scripts/audit-secrets.mjs: a list that permanently shows the same hits is
// no longer read.
//
// Exit 0 = clean, 1 = new findings, 2 = configuration/invocation error.
// ============================================================================

import { runNpm } from "./lib/npm-command.mjs";
import {
  readFileSync,
  readdirSync,
  statSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);

// ── Assessed exceptions ─────────────────────────────────────────────────
// Every entry needs a justification. Entering a package here is a decision,
// not a formality.
const ACKNOWLEDGED = [
  {
    pkg: "esbuild",
    kinds: ["binary", "installHook"],
    reason:
      "Native bundler binaries are the purpose of the package; the install hook picks " +
      "the platform variant. A fixed part of the Next/Vitest chain.",
  },
  {
    pkg: "@esbuild/linux-x64",
    kinds: ["binary"],
    reason: "Platform package of esbuild — contains exactly the one binary.",
  },
  {
    pkg: "@next/swc-linux-x64-gnu",
    kinds: ["binary"],
    reason: "SWC compiler of Next.js, platform-specific native module.",
  },
  {
    pkg: "@next/swc-linux-x64-musl",
    kinds: ["binary"],
    reason: "SWC compiler of Next.js, platform-specific native module.",
  },
  {
    pkg: "sharp",
    kinds: ["binary", "installHook"],
    reason:
      "libvips bindings for image processing; a native dependency by construction.",
  },
  {
    pkg: "lightningcss",
    kinds: ["binary", "installHook"],
    reason: "Native CSS parser of the Tailwind/Next chain.",
  },
  {
    pkg: "@tailwindcss/oxide",
    kinds: ["binary", "installHook"],
    reason: "Native engine of Tailwind 4.",
  },
  {
    pkg: "@parcel/watcher",
    kinds: ["binary", "installHook"],
    reason:
      "Native file-system watcher (Tailwind/Next chain). The install hook " +
      "`node scripts/build-from-source.js` only builds if no matching " +
      "prebuild exists. In CI and the Dockerfile we install with " +
      "--ignore-scripts, so the hook does not run there.",
  },
  {
    pkg: "@swc/core",
    kinds: ["binary", "installHook"],
    reason:
      "Rust compiler bindings (Next.js/Vitest chain). The postinstall hook " +
      "picks the platform binary; likewise switched off by --ignore-scripts " +
      "in CI and the Dockerfile.",
  },
];

const ackFor = (name) => ACKNOWLEDGED.find((a) => a.pkg === name);

// ── Determine the production tree ───────────────────────────────────────
function productionPackages() {
  let out;
  try {
    out = runNpm(["ls", "--omit=dev", "--all", "--json", "--long"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (e) {
    // `npm ls` ends with exit != 0 as soon as there is a peer warning
    // anywhere. The JSON output is still complete and usable.
    out = e.stdout?.toString() ?? "";
  }
  if (!out.trim()) {
    console.error(
      "check-dependency-hygiene: `npm ls --omit=dev` returned no output.",
    );
    console.error(
      "  Has `npm ci` run? Without node_modules nothing can be checked.",
    );
    process.exit(2);
  }
  let tree;
  try {
    tree = JSON.parse(out);
  } catch {
    console.error(
      "check-dependency-hygiene: the output of `npm ls` is not valid JSON.",
    );
    process.exit(2);
  }

  const found = new Map(); // path -> { name, version, path }
  const walk = (node) => {
    for (const [name, dep] of Object.entries(node.dependencies ?? {})) {
      if (dep.path && !found.has(dep.path)) {
        found.set(dep.path, { name, version: dep.version, path: dep.path });
        walk(dep);
      }
    }
  };
  walk(tree);
  return [...found.values()];
}

// ── Binary file detection via magic bytes ───────────────────────────────
const MAGIC = [
  { name: "ELF", bytes: [0x7f, 0x45, 0x4c, 0x46] },
  { name: "Mach-O 64", bytes: [0xcf, 0xfa, 0xed, 0xfe] },
  { name: "Mach-O 32", bytes: [0xce, 0xfa, 0xed, 0xfe] },
  { name: "Mach-O universal", bytes: [0xca, 0xfe, 0xba, 0xbe] },
  { name: "PE/EXE", bytes: [0x4d, 0x5a] },
];

function magicOf(file) {
  let fd;
  try {
    fd = openSync(file, "r");
    const buf = Buffer.alloc(4);
    const n = readSync(fd, buf, 0, 4, 0);
    if (n < 2) return null;
    for (const m of MAGIC) {
      if (m.bytes.every((b, i) => buf[i] === b)) return m.name;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// `.node` is the regular format of native Node add-ons — it IS an ELF/Mach-O
// and would otherwise be permanent noise. Such files only count if the
// package declares no native build at all; nativeByDesign() checks that.
const NATIVE_EXT = /\.(node|wasm)$/;
const SKIP_DIRS = new Set(["node_modules", ".git", ".bin"]);
const STRAY_FILES = new Set([
  "yarn-error.log",
  "npm-debug.log",
  "yarn-debug.log",
  ".env",
  ".env.local",
  ".npmrc",
  ".pypirc",
  "id_rsa",
]);

function scanPackageDir(dir, limit = 4000) {
  const binaries = [];
  const strays = [];
  let seen = 0;
  const walk = (d, depth) => {
    if (seen > limit || depth > 8) return;
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (seen > limit) return;
      const p = join(d, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        walk(p, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      seen++;
      if (STRAY_FILES.has(e.name)) {
        let size = 0;
        try {
          size = statSync(p).size;
        } catch {
          /* never mind — the existence is the finding, not the size */
        }
        strays.push({ file: p, size });
        continue;
      }
      if (NATIVE_EXT.test(e.name)) continue;
      const magic = magicOf(p);
      if (magic) binaries.push({ file: p, magic });
    }
  };
  walk(dir, 0);
  return { binaries, strays };
}

// A package may bring binaries along if it declares them as `bin` or is
// recognisably built natively.
function nativeByDesign(manifest, dir) {
  if (manifest.bin && Object.keys(manifest.bin).length > 0) return true;
  if (manifest.gypfile === true) return true;
  try {
    statSync(join(dir, "binding.gyp"));
    return true;
  } catch {
    /* not a node-gyp package */
  }
  return false;
}

// ONLY these three run when a published tarball is installed. `prepare` is
// deliberately NOT included: it runs when installing from a Git URL and in
// the package's own development workflow, not on our side. Counting it here
// produced 30+ permanent hits (postgres, preact, xml-crypto …) and thereby
// exactly the desensitisation that S08-14 is aimed against.
const INSTALL_HOOKS = ["preinstall", "install", "postinstall"];
// Patterns for "loads third-party code from the network". Applied ONLY to
// the install hooks — a package's other scripts (`build`, `dev`, `docs`,
// `test`) never run on our machines and are not a finding, even if they
// contain `npx`.
const REMOTE_EXEC = [
  {
    name: "npx on a third-party package",
    re: /\bnpx\s+(?:-y\s+|--yes\s+)?[@\w][\w@/.-]*/,
  },
  {
    name: "curl|wget into a shell",
    re: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba)?sh\b/,
  },
  {
    name: "node -e with a network fetch",
    re: /\bnode\s+-e\b[^\n]*\b(?:https?|fetch|request)\b/,
  },
];

// ── Evaluation ──────────────────────────────────────────────────────────
const pkgs = productionPackages();
if (pkgs.length === 0) {
  console.error(
    "check-dependency-hygiene: the production tree is empty — that cannot be right.",
  );
  process.exit(2);
}

const findings = [];
const acknowledged = [];

for (const p of pkgs) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(p.path, "package.json"), "utf8"));
  } catch {
    continue;
  }
  const ack = ackFor(p.name);
  const label = `${p.name}@${p.version ?? manifest.version ?? "?"}`;
  const rel = relative(ROOT, p.path) || ".";

  const record = (kind, detail) => {
    const entry = { pkg: label, kind, detail, path: rel };
    if (ack?.kinds.includes(kind))
      acknowledged.push({ ...entry, reason: ack.reason });
    else findings.push(entry);
  };

  // (2) Install hooks — and (3) network loading WITHIN these hooks.
  for (const h of INSTALL_HOOKS) {
    const s = manifest.scripts?.[h];
    if (typeof s !== "string" || s.length === 0) continue;
    record("installHook", `${h}: ${s}`);
    for (const m of REMOTE_EXEC) {
      if (m.re.test(s)) record("remoteExec", `${h}: ${s}  [${m.name}]`);
    }
  }

  // (1) + (4) File system
  const { binaries, strays } = scanPackageDir(p.path);
  if (binaries.length && !nativeByDesign(manifest, p.path)) {
    for (const b of binaries.slice(0, 5)) {
      record("binary", `${relative(p.path, b.file)} (${b.magic})`);
    }
  }
  for (const s of strays.slice(0, 5)) {
    record("stray", `${relative(p.path, s.file)} (${s.size} Bytes)`);
  }
}

// ── Report ──────────────────────────────────────────────────────────────
const KIND_TEXT = {
  binary: "Executable binary without a declared reason",
  installHook: "Install hook (runs on npm install without --ignore-scripts)",
  remoteExec: "Script loads third-party code from the network",
  stray: "Work file published by accident",
};

console.log(
  `Dependency hygiene: ${pkgs.length} packages in the production tree checked ` +
    `(binaries, install hooks, network loading, work files).`,
);

if (acknowledged.length) {
  console.log(`\nAssessed exceptions (${acknowledged.length}):`);
  const byPkg = new Map();
  for (const a of acknowledged) {
    if (!byPkg.has(a.pkg)) byPkg.set(a.pkg, a);
  }
  for (const a of byPkg.values()) console.log(`  · ${a.pkg} — ${a.reason}`);
}

if (findings.length === 0) {
  console.log(
    "\n✓ No unexplained binaries, install hooks, network loading or work files.",
  );
  process.exit(0);
}

console.log(`\n✗ Unassessed findings (${findings.length}):`);
for (const f of findings) {
  console.log(`  ✗ [${f.kind}] ${f.pkg}`);
  console.log(`      ${KIND_TEXT[f.kind]}`);
  console.log(`      ${f.detail}`);
  console.log(`      ${f.path}`);
}
console.log(
  "\nEvery finding is a decision: switch/update the package, or enter it with\n" +
    "a reason in ACKNOWLEDGED in this file. Do not extend the list without\n" +
    "comment — the reason is the actual content of the list.",
);
process.exit(1);
