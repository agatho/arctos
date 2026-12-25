#!/usr/bin/env node
// ============================================================================
// Security audit gate (CI) — replaces the bare `npm audit --audit-level=high`.
//
// Motivation (2026-07-23): upstream advisories without a non-breaking fix
// (e.g. the Next.js batch disclosure GHSA-m99w-… with a fix only in Next 16)
// kept CI permanently red without a sensible immediate fix existing. This
// gate still fails on EVERY new high/critical advisory in production
// dependencies — unless it is in the allowlist below with GHSA ID, PACKAGE
// NAME, justification and EXPIRY DATE. Expired entries fail again.
//
// #S08-06 (WP10, audit 2026-08-31) — three defects fixed:
//   1. The allowlist was matched by GHSA ID only. An advisory accepted for a
//      build tool thereby silenced the same advisory even when the package
//      later turned up in a production location — exactly the brace-expansion
//      case that occurred. `package` is now a MANDATORY FIELD and is checked
//      as well.
//   2. The claim "not in the runtime path" was free text in a comment and
//      demonstrably wrong. It is now derived MECHANICALLY from
//      `npm ls <pkg> --omit=dev`: if the package is in the production tree,
//      `runtimeClaim: "not-in-runtime-path"` is a HARD ERROR, not a comment.
//   3. The header comment claimed "currently empty" while the list carried an
//      entry. The list is now actually empty — all advisories open at the
//      time of the audit are closed by version upgrades and `overrides` in
//      the root package.json (see WP10.md).
//
// Maintenance: add an entry only with `package` + `ghsa` + `reason` + a
// realistic `until`; the list is deliberately visible in the repo (git blame).
// ============================================================================
import { execSync } from "node:child_process";

/**
 * @typedef {object} AllowlistEntry
 * @property {string}  package  Affected npm package (MANDATORY, is checked).
 * @property {string}  ghsa     GHSA ID of the advisory (MANDATORY).
 * @property {string}  reason   Business justification of the risk acceptance.
 * @property {string}  until    ISO date from which the entry fails again.
 * @property {"not-in-runtime-path"|"accepted-in-runtime-path"} [runtimeClaim]
 *   "not-in-runtime-path" is verified against `npm ls --omit=dev` and fails
 *   if the package is in the production tree after all.
 */

/** @type {AllowlistEntry[]} */
const ALLOWLIST = [
  // domutils 3.2.2 arrives only via @react-email/render -> html-to-text ->
  // htmlparser2@8. The fix exists solely in domutils 4.1.x, which is ESM-only
  // and needs domhandler 6; htmlparser2 up to 10.1.0 still pins domutils 3, and
  // html-to-text (latest 10.0.1) pins htmlparser2 ^10.1.0. Forcing domutils 4
  // through an override would break the CommonJS htmlparser2@8. Checked on
  // 2026-12-23: nothing in the installed tree calls removeSubsets(), and
  // getFeed() is reached only through htmlparser2's parseFeed(), which neither
  // html-to-text nor ARCTOS calls. The parser input is the HTML of our own
  // rendered mail templates (packages/email/src/render.ts), not a document an
  // attacker supplies. Remove both entries once html-to-text or
  // @react-email/render ships with htmlparser2 >= 12.
  {
    package: "domutils",
    ghsa: "GHSA-42h4-gpjh-8xhf",
    reason:
      "No fix on the domutils 3 line; removeSubsets() is not called anywhere in the installed tree; input is our own mail-template HTML.",
    until: "2027-03-31",
    runtimeClaim: "accepted-in-runtime-path",
  },
  {
    package: "domutils",
    ghsa: "GHSA-67qx-9g9r-35qr",
    reason:
      "No fix on the domutils 3 line; getFeed() is reachable only via htmlparser2 parseFeed(), which neither html-to-text nor ARCTOS calls.",
    until: "2027-03-31",
    runtimeClaim: "accepted-in-runtime-path",
  },
];

const REQUIRED_FIELDS = ["package", "ghsa", "reason", "until"];
const today = new Date().toISOString().slice(0, 10);
const configErrors = [];

for (const [i, entry] of ALLOWLIST.entries()) {
  for (const f of REQUIRED_FIELDS) {
    if (typeof entry?.[f] !== "string" || entry[f].trim() === "") {
      configErrors.push(
        `ALLOWLIST[${i}]: required field "${f}" is missing or empty.`,
      );
    }
  }
  if (
    entry?.runtimeClaim &&
    !["not-in-runtime-path", "accepted-in-runtime-path"].includes(
      entry.runtimeClaim,
    )
  ) {
    configErrors.push(
      `ALLOWLIST[${i}] (${entry.package}): unknown runtimeClaim "${entry.runtimeClaim}".`,
    );
  }
}

/** Is the package in the production tree? Determined mechanically, not claimed. */
function isInProductionTree(pkg) {
  try {
    const out = execSync(
      `npm ls ${JSON.stringify(pkg)} --omit=dev --all --json`,
      {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    return JSON.stringify(JSON.parse(out)).includes(`"${pkg}"`);
  } catch (e) {
    // `npm ls` exits != 0 on "extraneous"/"invalid" — stdout stays valid.
    const out = e?.stdout;
    if (!out) return true; // when in doubt, treat as production (fail-closed)
    try {
      return JSON.stringify(JSON.parse(out)).includes(`"${pkg}"`);
    } catch {
      return true;
    }
  }
}

for (const entry of ALLOWLIST) {
  if (entry.runtimeClaim !== "not-in-runtime-path") continue;
  if (isInProductionTree(entry.package)) {
    configErrors.push(
      `ALLOWLIST (${entry.package}/${entry.ghsa}): runtimeClaim "not-in-runtime-path" is ` +
        `WRONG — according to \`npm ls ${entry.package} --omit=dev\` the package is in ` +
        `the production tree. Correct the reason or fix the advisory.`,
    );
  }
}

if (configErrors.length) {
  console.error("audit-gate: allowlist configuration invalid:");
  for (const c of configErrors) console.error(`  ✗ ${c}`);
  process.exit(2);
}

let auditJson;
try {
  auditJson = execSync("npm audit --omit=dev --json", {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (e) {
  // npm audit exits != 0 on findings — stdout still contains the JSON.
  auditJson = e.stdout;
}

const report = JSON.parse(auditJson);
const vulns = report.vulnerabilities ?? {};
const failures = [];
const allowed = [];

for (const [pkg, info] of Object.entries(vulns)) {
  if (!["high", "critical"].includes(info.severity)) continue;
  for (const via of info.via ?? []) {
    if (typeof via !== "object" || !via.url) continue; // transitive references
    if (!["high", "critical"].includes(via.severity)) continue;
    const ghsa = (via.url.match(/GHSA-[a-z0-9-]+/i) ?? [null])[0];
    // #S08-06: package AND GHSA must match. `via.name` is the package that is
    // actually vulnerable; `pkg` the node at which npm reports it.
    const affected = via.name ?? pkg;
    const entry = ALLOWLIST.find(
      (a) => a.ghsa === ghsa && (a.package === affected || a.package === pkg),
    );
    if (entry && entry.until >= today) {
      allowed.push(
        `${pkg}: ${ghsa} (${via.title}) — until ${entry.until}: ${entry.reason}`,
      );
    } else if (entry) {
      failures.push(
        `${pkg}: ${ghsa} — allowlist entry EXPIRED (${entry.until}): ${via.title}`,
      );
    } else {
      const sameGhsaOtherPkg = ALLOWLIST.find((a) => a.ghsa === ghsa);
      const hint = sameGhsaOtherPkg
        ? ` (the allowlist knows ${ghsa} only for "${sameGhsaOtherPkg.package}", affected here: "${affected}")`
        : "";
      failures.push(
        `${pkg}: ${ghsa ?? via.url} [${via.severity}] ${via.title}${hint}`,
      );
    }
  }
}

if (allowed.length) {
  console.log(`Allowlisted (${allowed.length}):`);
  for (const a of [...new Set(allowed)]) console.log(`  ~ ${a}`);
}
if (failures.length) {
  console.error(
    `\nHigh/critical advisories not on the allowlist (${failures.length}):`,
  );
  for (const f of [...new Set(failures)]) console.error(`  ✗ ${f}`);
  console.error(
    "\nApply the fix or — only with package name, reason and expiry date — " +
      "add it to the allowlist in scripts/audit-gate.mjs.",
  );
  process.exit(1);
}
console.log(
  "audit-gate: OK (no new high/critical advisories in production dependencies)",
);
