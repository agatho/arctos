#!/usr/bin/env node
// ============================================================================
// #S08-05 / #S08-08 (WP10) — every GitHub Action must be pinned by commit
// SHA.
//
// State at the time of the audit: 42 of 50 action references were bound to
// movable tags, among them `aquasecurity/trivy-action@master` in a job with
// `packages: write` and `secrets.GITHUB_TOKEN` (#S08-05) — exactly the
// sequence of the tj-actions/changed-files compromise of 2025. At the same
// time the comment in `coverage.yml:37` claimed all actions were SHA-pinned.
// A claimed control that is not delivered is the more serious defect in a
// GRC product.
//
// This script makes the promise checkable:
//   - every `uses:` reference to an action (owner/repo[@...]) must carry a
//     40-character commit SHA;
//   - every one must carry a comment with the matching tag, so that
//     Dependabot bumps stay readable;
//   - `@master`/`@main` and tag references fail hard;
//   - local (`./…`) and Docker references (`docker://…`) are exempt.
//
// Usage: node scripts/check-action-pinning.mjs
// ============================================================================
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const DIR = resolve(process.cwd(), ".github/workflows");
const SHA_RE = /^[0-9a-f]{40}$/;
const USES_RE = /^\s*(?:-\s*)?uses:\s*(\S+)\s*(#.*)?$/;

let files;
try {
  files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f));
} catch {
  console.error(`✗ ${DIR} not found.`);
  process.exit(2);
}

const problems = [];
let checked = 0;

for (const f of files) {
  const path = join(DIR, f);
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    const m = USES_RE.exec(line);
    if (!m) return;
    const ref = m[1];
    const comment = m[2] ?? "";
    if (
      ref.startsWith("./") ||
      ref.startsWith("docker://") ||
      ref.startsWith(".\\")
    )
      return;
    checked++;
    const at = ref.lastIndexOf("@");
    const loc = `${f}:${i + 1}`;
    if (at < 0) {
      problems.push(`${loc}: "${ref}" without a version.`);
      return;
    }
    const version = ref.slice(at + 1);
    if (!SHA_RE.test(version)) {
      const kind = /^(master|main|develop)$/.test(version) ? "BRANCH" : "TAG";
      problems.push(
        `${loc}: "${ref}" is referenced by ${kind}, not by commit SHA. ` +
          `Movable — a taken-over maintainer account runs foreign code in this ` +
          `runner on the next run (#S08-05/#S08-08).`,
      );
      return;
    }
    if (!/#\s*v?\S+/.test(comment)) {
      problems.push(
        `${loc}: "${ref}" is pinned but carries no tag comment ` +
          `(\`# v1.2.3\`). Without it there is no telling which version runs.`,
      );
    }
  });
}

console.log(
  `Action pinning: ${checked} references in ${files.length} workflows checked.`,
);
if (problems.length) {
  console.error(`\n✗ Unpinned or uncommented actions (${problems.length}):`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  console.error(
    "\nFind the SHA: git ls-remote --tags --refs https://github.com/<owner>/<repo> | grep '/<tag>$'",
  );
  process.exit(1);
}
console.log(
  "✓ All actions are pinned by commit SHA and carry their tag as a comment.",
);
