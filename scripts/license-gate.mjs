#!/usr/bin/env node
// ============================================================================
// #S08-10 (WP10) — a licence gate that does its job.
//
// Replaces:
//     npx license-checker --production \
//       --failOn "GPL-2.0;GPL-3.0;AGPL-1.0;AGPL-3.0" --excludePrivatePackages
//
// Four documented defects of the old invocation:
//   1. `--failOn` compared strings. Modern packages declare
//      `GPL-3.0-only` / `GPL-3.0-or-later`; the old short forms never matched
//      them. Here the SPDX expression is parsed and assessed per component.
//   2. Gaps in the deny list (SSPL, CC-BY-SA, EUPL, BUSL, OSL, CDDL, Elastic,
//      Commons Clause) — now complete.
//   3. Custom licences were invisible: `bpmn-js` declares
//      "SEE LICENSE IN LICENSE" and passed the gate while the watermark
//      violation from #S08-02 was active. "UNKNOWN" and "SEE LICENSE IN …"
//      are now a separate error class that forces an approval by name in
//      ACKNOWLEDGED below — and for bpmn-js the watermark condition is
//      verified technically.
//   4. `npx license-checker` pulled unversioned third-party code from the
//      registry at run time — in a security check step. This gate runs
//      offline from the installed tree.
//
// Usage: node scripts/license-gate.mjs [--json]
// Exit 0 = compliant, 1 = violation, 2 = configuration error.
// ============================================================================
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { collectDependencies } from "./lib/dep-tree.mjs";

const ROOT = process.cwd();
const JSON_OUT = process.argv.includes("--json");

// SPDX components that must not occur in the shipped product. Compared
// case-insensitively against the normalised identifier; `GPL-3.0` therefore
// also matches `GPL-3.0-only` and `GPL-3.0-or-later`.
const DENY_PREFIXES = [
  "AGPL-1.0",
  "AGPL-3.0",
  "GPL-1.0",
  "GPL-2.0",
  "GPL-3.0",
  "SSPL",
  "CC-BY-SA",
  "CC-BY-NC",
  "EUPL",
  "BUSL",
  "OSL",
  "CDDL",
  "Elastic-2.0",
  "CPAL",
  "RPL",
  "Parity",
  "Commons Clause",
  "Aladdin",
  "JSON", // "JSON License" — the "shall be used for Good, not Evil" clause
];

// LGPL is permitted, but only with the additional obligations from NOTICE /
// THIRD-PARTY-LICENSES.md (licence text, copyright, possibility to relink).
const REQUIRE_ATTRIBUTION_PREFIXES = ["LGPL-", "MPL-", "CC-BY-4.0", "EPL-"];

// Packages with an UNKNOWN or custom licence that have been assessed and
// approved by name. A new package of this class fails the gate until it is
// listed here with a justification — that is the control that would have
// found S08-02.
const ACKNOWLEDGED = {
  "bpmn-js": {
    license: "SEE LICENSE IN LICENSE",
    reason:
      "Custom licence of Camunda Services GmbH, MIT-like with a hard " +
      "additional condition: the bpmn.io watermark must be neither removed " +
      "nor covered. Condition met — see the watermark check " +
      "below (#S08-02).",
    requiresWatermark: true,
  },
  "bpmn-js-properties-panel": {
    license: "*",
    reason: "Same bpmn.io licence family as bpmn-js; no additional condition.",
  },
  buffers: {
    license: "UNKNOWN",
    reason:
      "Last release 2012, no licence file in the tarball. Transitive via " +
      "@grc/reporting -> exceljs -> unzipper -> binary. Legally unresolved; " +
      "accepted as a risk and earmarked in S08-23 for replacing exceljs.",
  },
  "png-js": {
    license: "UNKNOWN",
    reason:
      "No licence file in the tarball; the repository names MIT. Transitive via " +
      "the PDF generation. Accepted as a low risk.",
  },
  chainsaw: {
    license: "MIT/X11",
    reason: "MIT-equivalent, outdated spelling.",
  },
  traverse: {
    license: "MIT/X11",
    reason: "MIT-equivalent, outdated spelling.",
  },
  jszip: {
    license: "(MIT OR GPL-3.0-or-later)",
    reason:
      "Dual-licensed. ARCTOS chooses MIT; the choice is expressly documented " +
      "in NOTICE and THIRD-PARTY-LICENSES.md (#S08-16).",
  },
  pako: { license: "(MIT AND Zlib)", reason: "Both components permissive." },
};

/** Splits an SPDX expression into its licence components. */
function spdxParts(expr) {
  if (!expr) return [];
  return expr
    .replace(/[()]/g, " ")
    .split(/\s+(?:OR|AND|WITH)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isDenied(part) {
  const p = part.toUpperCase();
  return DENY_PREFIXES.some((d) => p.startsWith(d.toUpperCase()));
}

/**
 * #S08-02 regression guard: no stylesheet and no script may hide or cover
 * the bpmn.io watermark.
 */
function checkBpmnWatermark() {
  const roots = [join(ROOT, "apps"), join(ROOT, "packages")];
  const hits = [];
  const SUSPICIOUS = [
    /\.bjs-powered-by[^{}]*\{[^{}]*display\s*:\s*none/is,
    /\.bjs-powered-by[^{}]*\{[^{}]*visibility\s*:\s*hidden/is,
    /\.bjs-powered-by[^{}]*\{[^{}]*opacity\s*:\s*0(?!\.)/is,
    /\.bjs-powered-by[^{}]*\{[^{}]*content\s*:\s*none/is,
    /querySelector\w*\(\s*["'`][^"'`]*bjs-powered-by[^"'`]*["'`]\s*\)[\s\S]{0,120}?(remove\(\)|display\s*=\s*["'`]none)/i,
  ];
  const exts = /\.(css|scss|sass|less|ts|tsx|js|jsx|mjs)$/i;
  const skip = new Set([
    "node_modules",
    ".next",
    "dist",
    ".turbo",
    "coverage",
    ".git",
  ]);
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (skip.has(name)) continue;
      const p = join(dir, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        walk(p);
        continue;
      }
      if (!exts.test(name)) continue;
      let text;
      try {
        text = readFileSync(p, "utf8");
      } catch {
        continue;
      }
      if (!text.includes("bjs-powered-by")) continue;
      // Strip comments — otherwise the comment documenting the fixed
      // violation triggers. What is checked is the effective code.
      const code = text
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
      if (!code.includes("bjs-powered-by")) continue;
      for (const re of SUSPICIOUS) {
        if (re.test(code)) {
          hits.push(p.replace(ROOT + "/", ""));
          break;
        }
      }
    }
  };
  for (const r of roots) walk(r);
  return hits;
}

// ---------------------------------------------------------------------------
const { all, prodKeys } = collectDependencies({ cwd: ROOT });
const prod = [...all.entries()]
  .filter(([k, v]) => prodKeys.has(k) && !v.isWorkspace && !v.private)
  .map(([, v]) => v);

const violations = [];
const unreviewed = [];
const attributionNeeded = [];

for (const e of prod) {
  const license = e.license ?? "UNKNOWN";
  const ack = ACKNOWLEDGED[e.name];
  const parts = spdxParts(license);

  for (const part of parts) {
    if (!isDenied(part)) continue;
    // For dual licences with "OR", one permitted branch is enough — provided
    // the choice is documented (ACKNOWLEDGED). Otherwise it is a violation.
    const dual = / OR /i.test(license);
    if (dual && ack) continue;
    violations.push(
      `${e.name}@${e.version}: licence component "${part}" is denied (full expression: ${license}).`,
    );
  }

  if (
    license === "UNKNOWN" ||
    /^SEE LICENSE IN /i.test(license) ||
    license === "UNLICENSED"
  ) {
    if (!ack) {
      unreviewed.push(
        `${e.name}@${e.version}: licence "${license}" cannot be assessed mechanically and ` +
          `is not in ACKNOWLEDGED (scripts/license-gate.mjs). Read the licence file, ` +
          `assess it and enter it with a reason — or replace the dependency.`,
      );
    }
  } else if (!parts.length) {
    unreviewed.push(`${e.name}@${e.version}: empty licence expression.`);
  }

  for (const part of parts) {
    if (
      REQUIRE_ATTRIBUTION_PREFIXES.some((p) =>
        part.toUpperCase().startsWith(p.toUpperCase()),
      )
    ) {
      attributionNeeded.push(`${e.name}@${e.version} (${part})`);
    }
  }
}

// Licences that require attribution must be listed in THIRD-PARTY-LICENSES.md.
const tplPath = join(resolve(ROOT), "THIRD-PARTY-LICENSES.md");
const noticePath = join(resolve(ROOT), "NOTICE");
if (!existsSync(tplPath) || !existsSync(noticePath)) {
  violations.push(
    "NOTICE and/or THIRD-PARTY-LICENSES.md are missing — run `npm run notice` (#S08-16).",
  );
} else {
  const tpl = readFileSync(tplPath, "utf8");
  for (const item of attributionNeeded) {
    const name =
      item.split("@").slice(0, -1).join("@").replace(/ \(.*/, "") || item;
    const pkgName = item.replace(/@[^@]*\s\(.*$/, "");
    if (!tpl.includes(pkgName) && !tpl.includes(name)) {
      violations.push(
        `${item}: licence requires attribution, but is not in THIRD-PARTY-LICENSES.md (#S08-16).`,
      );
    }
  }
}

const watermarkHits = checkBpmnWatermark();
const wantsWatermark = prod.some(
  (e) => ACKNOWLEDGED[e.name]?.requiresWatermark,
);
if (wantsWatermark && watermarkHits.length) {
  violations.push(
    `#S08-02 LICENCE VIOLATION: the bpmn.io watermark is hidden or ` +
      `covered in: ${watermarkHits.join(", ")}. The bpmn-js licence forbids this ` +
      `verbatim ("the watermark must stay fully visible"). Remove the rule or prove a ` +
      `commercial bpmn.io licence.`,
  );
}

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        packages: prod.length,
        violations,
        unreviewed,
        attributionNeeded,
        watermarkHits,
      },
      null,
      2,
    ),
  );
}

const summary = new Map();
for (const e of prod)
  summary.set(
    e.license ?? "UNKNOWN",
    (summary.get(e.license ?? "UNKNOWN") ?? 0) + 1,
  );

if (!JSON_OUT) {
  console.log(`Licence gate: ${prod.length} packages in the production tree.`);
  for (const [l, n] of [...summary.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(4)}  ${l}`);
  }
}

let exit = 0;
if (unreviewed.length) {
  console.error(`\nUnassessed licences (${unreviewed.length}):`);
  for (const u of unreviewed) console.error(`  ✗ ${u}`);
  exit = 1;
}
if (violations.length) {
  console.error(`\nLicence violations (${violations.length}):`);
  for (const v of violations) console.error(`  ✗ ${v}`);
  exit = 1;
}
if (exit === 0) {
  console.log(
    "\n✓ No denied licences, no unassessed licences, " +
      "attribution obligations covered in THIRD-PARTY-LICENSES.md, " +
      "bpmn.io watermark visible.",
  );
}
process.exit(exit);
