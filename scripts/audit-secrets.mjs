#!/usr/bin/env node
// audit-secrets.mjs
//
// Local secret-pattern scanner. Runs a set of regex patterns against all
// tracked files (except known exclusions) and reports potential secrets.
//
// This is NOT a replacement for gitleaks (which has better entropy analysis)
// but useful for:
//   - Pre-commit local checks
//   - Developers running on a laptop without network to fetch gitleaks
//   - CI offline environments
//
// Output: stdout list of findings. Exit 1 if any found. Writes
// docs/security/secret-scan-report.md for PR review.

import { readFile, readdir, stat, writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";
import { format as prettierFormat, resolveConfig } from "prettier";

const ROOT = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const OUT = join(ROOT, "docs/security/secret-scan-report.md");

// ============================================================================
// [ARCTOS-FULL-2026-08-31 / WP10 · S08-14]
//
// Four documented defects of this scanner, all fixed here:
//
//  1. EXCLUDE_DIRS contained the BASE NAME "security" and `walk()` checked
//     `EXCLUDE_DIRS.has(entry.name)` at EVERY position in the tree. As a
//     result `apps/web/src/app/api/v1/security/**` and every other directory
//     named `security/` silently dropped out of the scan — only
//     `docs/security` was meant (self-exclusion of its own report). The same
//     applied to `build/` and `coverage/`, and the .gitignore shows that API
//     paths named `coverage` exist. Now: PATH PREFIXES instead of base
//     names, and the self-exclusion only applies to the one report file.
//  2. Pattern gaps: `sk-[A-Za-z0-9]{48,}` does not catch modern OpenAI keys
//     of the form `sk-proj-…` (they contain `-` and `_`);
//     `github_pat_[…]{82}` demanded EXACTLY 82 characters; for Slack
//     webhooks, Stripe, SendGrid, Resend, npm and GitLab tokens, Azure
//     `AccountKey=` and connection strings with a password there were no
//     patterns at all. Added.
//  3. The scan was HEAD-only. A secret committed once and removed later was
//     invisible. The recurring history scan now runs weekly in
//     .github/workflows/secret-scanning.yml (job `full-history-scan`); this
//     script deliberately stays the fast workstation scan.
//  4. Desensitisation: the six hits reported permanently were without
//     exception test fixtures. They are now listed as named, justified
//     exceptions in KNOWN_TEST_FIXTURES and appear in the report in a
//     section of their own instead of in the list of findings — the report
//     is meaningful again.
// ============================================================================

// Patterns mapped to { name, regex, severity }.
// Keep conservative -- too broad = noisy, too narrow = misses real leaks.
const PATTERNS = [
  {
    name: "AWS Access Key",
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
    severity: "critical",
  },
  // AWS Secret Access Keys are unprefixed 40-char base64 -- detection is
  // pure entropy-heuristic territory, use gitleaks for that. We skip here
  // to avoid the ~200 false positives from SHA-1 hashes, etags, etc.
  {
    name: "Google API Key",
    regex: /\bAIza[0-9A-Za-z-_]{35}\b/g,
    severity: "critical",
  },
  {
    name: "GitHub PAT (classic)",
    regex: /\bghp_[A-Za-z0-9]{36}\b/g,
    severity: "critical",
  },
  // #S08-14: was fixed to EXACTLY 82 characters; other lengths slipped
  // through.
  {
    name: "GitHub PAT (fine-grained)",
    regex: /\bgithub_pat_[A-Za-z0-9_]{70,}/g,
    severity: "critical",
  },
  {
    name: "GitHub OAuth/Server Token",
    regex: /\bgh[ousr]_[A-Za-z0-9]{36,}/g,
    severity: "critical",
  },
  {
    name: "Slack Bot Token",
    regex: /\bxoxb-[0-9]+-[0-9]+-[A-Za-z0-9]+\b/g,
    severity: "high",
  },
  {
    name: "Anthropic API Key",
    regex: /\bsk-ant-[A-Za-z0-9\-_]{80,}/g,
    severity: "critical",
  },
  // #S08-14: `sk-proj-…`, `sk-svcacct-…` and the classic form. The old
  // character class [A-Za-z0-9] did not match modern OpenAI keys, because
  // they contain `-` and `_`.
  {
    name: "OpenAI API Key",
    regex: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9\-_]{20,}/g,
    severity: "critical",
  },
  {
    name: "OpenAI API Key (legacy)",
    regex: /\bsk-[A-Za-z0-9]{48,}\b/g,
    severity: "critical",
  },
  {
    name: "Backblaze B2 Key ID",
    regex: /\bK00[0-9]\w{25}\b/g,
    severity: "high",
  },
  {
    name: "Private Key Header",
    regex: /-----BEGIN (?:RSA |DSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g,
    severity: "critical",
  },
  {
    name: "JWT-looking string",
    regex: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    severity: "medium",
  },
  // [WP10 · S08-15, Finding WP11 2026-09-01] The pattern above is a JWS
  // pattern: three segments, each with content. An Auth.js session token,
  // however, is a JWE — five segments, and with `alg: "dir"` (the Auth.js
  // default) the second segment, the encrypted key, is EMPTY. `{10,}` at
  // that position could never match it.
  //
  // Effect of the defect: `apps/web/e2e/.auth/admin.json` was tracked in the
  // repository and contained a 1523-character `authjs.session-token` of the
  // seed admin. This scanner reported "0 findings" for the same tree. A
  // pattern that does not match the most common token form of its own auth
  // stack is a control that does not keep its promise — exactly the class
  // that S08-14/S08-15 describe.
  {
    name: "JWE-looking string (Auth.js session token)",
    regex:
      /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{8,}/g,
    severity: "high",
  },
  // Playwright storage state and related session dumps. Also matches when
  // the token itself does not look like a JWT/JWE.
  {
    name: "Browser storage state with session cookie",
    regex:
      /"name"\s*:\s*"(?:[a-z0-9_.-]*(?:session[_.-]?token|__Secure-[a-z0-9_.-]*session)[a-z0-9_.-]*)"\s*,\s*"value"\s*:\s*"[^"]{32,}"/gi,
    severity: "high",
  },
  {
    name: "Generic password assignment",
    regex: /(password|passwd|pwd)\s*[:=]\s*["'][^"'\s]{8,}["']/gi,
    severity: "medium",
  },

  // ── #S08-14: added patterns ──────────────────────────────────────────
  {
    name: "Slack Webhook",
    regex:
      /https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]{16,}/g,
    severity: "high",
  },
  {
    name: "Slack Token (any)",
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
    severity: "high",
  },
  {
    name: "Stripe Secret Key",
    regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}/g,
    severity: "critical",
  },
  {
    name: "SendGrid API Key",
    regex: /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g,
    severity: "critical",
  },
  { name: "Resend API Key", regex: /\bre_[A-Za-z0-9]{20,}/g, severity: "high" },
  {
    name: "npm Token",
    regex: /\bnpm_[A-Za-z0-9]{36}\b/g,
    severity: "critical",
  },
  {
    name: "GitLab PAT",
    regex: /\bglpat-[A-Za-z0-9_-]{20,}/g,
    severity: "critical",
  },
  {
    name: "Azure Storage AccountKey",
    regex: /AccountKey=[A-Za-z0-9+/=]{60,}/g,
    severity: "critical",
  },
  {
    name: "Twilio Account SID",
    regex: /\bAC[0-9a-fA-F]{32}\b/g,
    severity: "high",
  },
  // Connection strings with an embedded password. Exactly the class that
  // `trufflehog --only-verified` by design NEVER reports (S08-15).
  {
    name: "DB/Broker connection string with password",
    regex:
      /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^:/\s"']+:[^@\s"']{4,}@/g,
    severity: "high",
  },
  {
    name: "HTTP Basic-Auth URL",
    regex: /\bhttps?:\/\/[^:/\s"']+:[^@\s"']{4,}@[^\s"']+/g,
    severity: "medium",
  },
  {
    name: "Certificate/Key file content",
    regex: /-----BEGIN (?:ENCRYPTED |RSA )?PRIVATE KEY-----/g,
    severity: "critical",
  },
];

// #S08-14 (4): Known test fixtures. They are necessary for the subject
// matter (Zod schema tests for password rules, crypto test vectors) and were
// the reason the report permanently showed the same six "medium" hits and
// was therefore no longer read. They now appear in a report section of
// their own, not in the list of findings.
//
// [Wave 5c] New: the optional field `patterns`. An entry WITHOUT this field
// removes a file from the list of findings for ALL patterns — right for a
// test fixture, too coarse for a prose file. With `patterns` the exception
// applies only to the patterns named there; every other one still fires in
// the same file.
const KNOWN_TEST_FIXTURES = [
  {
    path: "packages/shared/tests/schemas.test.ts",
    reason:
      "Zod schema tests of the password rules — the values ARE the subject of the test.",
  },
  {
    path: "packages/shared/tests/wb-crypto.test.ts",
    reason:
      "Crypto test vectors (64-digit hex key 0123…) from the specification.",
  },
  {
    path: "packages/db/tests/helpers.ts",
    reason: "Dev database URL against localhost.",
  },
  {
    path: "packages/db/src/seed.ts",
    reason: "Demo seed; refuses to run in NODE_ENV=production (#SEC-F04).",
  },
  {
    path: ".env.example",
    reason:
      "Template with placeholders; scripts/check-env-example.mjs enforces that no placeholder looks like a value (#S08-18).",
  },
  {
    path: ".github/workflows/ci.yml",
    reason: "CI test passwords against the runner's service container.",
  },
  {
    path: "packages/auth/tests/fixtures/idp-test-key.pem",
    reason:
      "IdP key pair generated solely for the SAML test suite (WP3). It " +
      "belongs to no real identity and is read by no deployment — the " +
      "production IdP configuration comes from sso_config. Deliberately in " +
      "the repository so that the signature verification tests are deterministic.",
  },
  {
    path: "packages/shared/tests/identity-schemas.test.ts",
    reason:
      "Zod schema test of the password rules — the value IS the subject of the test.",
  },
  {
    path: "packages/shared/tests/logger-scrubbing.test.ts",
    reason:
      // [Wave 5b] Introduced by Wave 4b-2 (OP-152) and invisible for two
      // waves, because this scanner ran in CI with `continue-on-error: true`
      // AND `|| true` — the ninth gate of this audit that could not fire.
      //
      // The values are the INPUTS of the test that proves the scrubber
      // redacts them: an invented JWT header, an `sk-` pattern made from the
      // alphabet, a connection string whose password IS the word `geheim`
      // ("secret"), and a PEM header line without key material. If the
      // scanner did not find them, the test would be worthless — it checks
      // exactly this detection.
      "Input values of the scrubbing test: invented patterns without key " +
      "material, which the test proves to be detected.",
  },
  {
    // [Wave 5c] The wave documentation of this audit QUOTES the PEM header
    // line to explain what Wave 5b found in
    // packages/shared/tests/logger-scrubbing.test.ts. The checked-in report
    // from 2026-09-05T01:17 reported "0 findings" for it — it had been
    // generated BEFORE this line and was therefore an artefact of an earlier
    // run, not a measurement of the tree it accompanies. Regenerated, the
    // same scanner reported two CRITICAL on the file that explains this.
    //
    // The exception is limited to the two patterns that fire on a PEM header
    // without key material. A token, a password or a connection string in
    // the same file is still reported.
    path: "docs/UMSETZUNG-WELLE-5B.md",
    patterns: ["Private Key Header", "Certificate/Key file content"],
    reason:
      "Wave documentation that quotes the PEM header line from the scrubbing " +
      "test — a header line without key material, not a secret.",
  },
  // [OP-549] Six files that came in after the report of 2026-09-09 and were
  // never reflected in it. Each is limited to the one pattern that fires, so
  // anything else in the same file is still reported.
  {
    path: "apps/web/src/__tests__/api/change-password.test.ts",
    patterns: ["Generic password assignment"],
    reason:
      "Route test of the password change — old and new passwords ARE the " +
      "subject of the test (OP-287).",
  },
  {
    path: "apps/web/src/__tests__/api/password-reset.test.ts",
    patterns: ["Generic password assignment"],
    reason:
      "Route test of the password reset — the new password IS the subject " +
      "of the test (OP-284..OP-288).",
  },
  {
    path: "apps/web/src/__tests__/api/set-password.test.ts",
    patterns: ["Generic password assignment"],
    reason:
      "Route test of setting a password from an invitation — the password " +
      "IS the subject of the test (OP-284..OP-288).",
  },
  {
    path: "apps/web/src/__tests__/components/bi-share-links-panel.test.tsx",
    patterns: ["Generic password assignment"],
    reason:
      "Component test of the share-link password field — the typed value " +
      "IS the subject of the test (OP-357).",
  },
  {
    path: "apps/web/src/__tests__/rls-route-chain/bi-share-rls.test.ts",
    patterns: ["Generic password assignment"],
    reason:
      "Share-link passwords that the test hashes, verifies and has " +
      "migration 0544 remove (OP-357).",
  },
  {
    path: "apps/web/src/__tests__/api/admin-messaging-reminders-routes.test.ts",
    patterns: ["Slack Webhook"],
    reason:
      "Invented webhook URL of the messaging route test; it is sealed and " +
      "masked, and never called (deliverMessagingMessage is mocked).",
  },
  {
    path: "docs/superpowers/plans/2026-10-07-credential-lifecycle.md",
    patterns: ["Generic password assignment"],
    reason:
      "Implementation plan that quotes the test code of the credential " +
      "lifecycle (OP-284..OP-288) — the same test passwords as above.",
  },
  {
    path: "apps/web/e2e/document-signature.spec.ts",
    reason:
      "Playwright credentials for the demo-seed account of the throwaway E2E " +
      "database. The demo seed refuses to run in NODE_ENV=production (#SEC-F04).",
  },
  {
    path: "packages/db/sql/fix_umlauts_v3.sql",
    reason:
      "Dev invocation example in the header comment (localhost, grc_dev_password).",
  },
  {
    path: "apps/web/src/app/(dashboard)/access-log/page.tsx",
    reason:
      // The example value is deliberately NOT spelled out here: otherwise
      // this scanner reports its own documentation as a finding. What is
      // meant is the mapping of the key `password` to its display label.
      "Not a secret: label mapping of the sign-in method for the UI " +
      "(key `password` to its display text).",
  },
];

// #S08-14 (1): Base names that may be excluded at ANY position in the tree,
// because they cannot contain application code anywhere.
const EXCLUDE_DIR_NAMES = new Set([
  "node_modules",
  ".next",
  ".turbo",
  ".git",
  "backups",
  "audit-test-2026-04-17",
  ".playwright-cache",
  "playwright-report",
]);
// #S08-14 (1): These ONLY as a path prefix from the repository root. Before,
// "build", "coverage", "dist" and "security" were base names in the same
// list — as a result `apps/web/src/app/api/v1/security/**` and every
// `**/coverage/` directory (the .gitignore shows that such API paths exist)
// silently dropped out of the scan.
const EXCLUDE_PATH_PREFIXES = [
  "dist/",
  "coverage/",
  "build/",
  "SBOM/",
  "packages/db/drizzle/",
];
// Self-exclusion: ONLY its own report, not the entire docs/security/
// directory (which holds, among others, lod-coverage.csv and the RLS
// coverage reports, which very much need to be scanned).
const EXCLUDE_FILES = new Set(["docs/security/secret-scan-report.md"]);
// Skip environment-variable references like $DB_PASSWORD, ${FOO}
const ENV_REF = /\$\{?[A-Z_][A-Z0-9_]*\}?/;
const EXCLUDE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".pdf",
  ".dump",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".zip",
  ".gz",
]);

function relPath(full) {
  return relative(ROOT, full).replace(/\\/g, "/");
}

async function walk(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDE_DIR_NAMES.has(entry.name)) continue;
    const full = join(dir, entry.name);
    const rel = relPath(full);
    if (entry.isDirectory()) {
      // #S08-14: path prefix, not base name.
      if (EXCLUDE_PATH_PREFIXES.some((p) => (rel + "/").startsWith(p)))
        continue;
      await walk(full, out);
    } else {
      if (EXCLUDE_FILES.has(rel)) continue;
      const ext = entry.name.includes(".")
        ? "." + entry.name.split(".").pop()
        : "";
      if (EXCLUDE_EXTENSIONS.has(ext)) continue;
      out.push(full);
    }
  }
  return out;
}

/**
 * #S08-14: Scan only TRACKED files. This script's header comment always
 * promised that ("all tracked files"), but `walk()` ran over the working
 * directory — and thereby reported local `.env` files, coverage HTML and
 * other ignored artefacts as hits. Exactly this noise made the report
 * unreadable. `walk()` stays as a fallback in case no Git is available (the
 * header comment names offline use as a use case).
 */
async function trackedFiles() {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const rels = out.split("\0").filter(Boolean);
    return rels
      .filter((rel) => !EXCLUDE_FILES.has(rel))
      .filter(
        (rel) =>
          !EXCLUDE_PATH_PREFIXES.some((pre) => (rel + "/").startsWith(pre)),
      )
      .filter((rel) => {
        const base = rel.split("/").pop() ?? rel;
        const ext = base.includes(".") ? "." + base.split(".").pop() : "";
        return !EXCLUDE_EXTENSIONS.has(ext);
      })
      .map((rel) => join(ROOT, rel));
  } catch {
    console.warn(
      "git ls-files not available — falling back to a directory walk.",
    );
    return walk(ROOT);
  }
}

async function main() {
  const files = await trackedFiles();
  console.log(`Scanning ${files.length} files...`);
  const findings = [];
  const acknowledged = [];
  for (const file of files) {
    try {
      const info = await stat(file);
      if (info.size > 1_000_000) continue; // skip >1 MB files (likely binary)
      const content = await readFile(file, "utf8");
      for (const pat of PATTERNS) {
        let m;
        pat.regex.lastIndex = 0;
        while ((m = pat.regex.exec(content)) !== null) {
          const lineStart = content.lastIndexOf("\n", m.index) + 1;
          const lineEnd = content.indexOf("\n", m.index);
          const line = content.slice(
            lineStart,
            lineEnd > 0 ? lineEnd : content.length,
          );
          const lineNum = content.slice(0, m.index).split("\n").length;
          // Skip obvious false positives
          if (
            pat.name === "AWS Secret Access Key" &&
            /^[0-9a-f]{40}$/i.test(m[0])
          )
            continue; // SHA-1 hash
          // [Wave 5c] This rule now checks the MATCH, not the whole LINE.
          // Before, the word "example" anywhere in the same line was enough
          // to discard every finding in it — a real key next to an
          // example.com address, a `# Example:` comment or a placeholder in
          // the same table row was invisible. Measured on 2026-09-05:
          // against today's tree the line version discards NOTHING (finding
          // count 0 with and without it), so it protects nothing and only
          // hides. The match version still lets `AKIAPLACEHOLDER…`,
          // `sk-dummy…` and `password: "changeme"` through — that was the
          // purpose.
          if (/placeholder|example|dummy|changeme|xxxxx/i.test(m[0])) continue;
          // #S08-14: sed/grep expressions that TAKE APART a connection string
          // are not findings. Recognisable by regex metacharacters in the
          // "password" part.
          if (/[[\]()*+\\]|\.\*/.test(m[0])) continue;
          // env-variable references like $DB_PASSWORD or ${FOO} are not secrets
          if (pat.name === "Generic password assignment" && ENV_REF.test(line))
            continue;
          const rel = relPath(file);
          // #S08-14: shell/compose variable references are not values.
          if (/\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/.test(m[0])) continue;
          // #S08-14 (4): known test fixtures out of the list of findings,
          // into their own report section. A report that permanently shows
          // the same six false positives is no longer read.
          // [Wave 5c] `patterns` limits an exception to individual patterns.
          // Without the field it applies to the whole file as before.
          let fixture = KNOWN_TEST_FIXTURES.find(
            (f) =>
              rel === f.path &&
              (f.patterns === undefined || f.patterns.includes(pat.name)),
          );
          // #S08-14 / #S08-18: A connection string against `localhost`,
          // `127.0.0.1` or a compose service name (host name without a dot)
          // cannot by construction relate to production. It stays in the
          // report, but as an assessed finding — otherwise a real hit
          // against an external host drowns in 30 dev defaults.
          if (
            !fixture &&
            /connection string with password|Basic-Auth URL/i.test(pat.name)
          ) {
            // The match fragment ends at the `@` (the regex anchors there);
            // the host name follows it, which is why the context is read.
            const after = content.slice(
              m.index + m[0].length,
              m.index + m[0].length + 128,
            );
            const host =
              (/@([^:/?#\s"']+)/.exec(m[0]) ?? [])[1] ??
              (/^([^:/?#\s"']+)/.exec(after) ?? [])[1] ??
              "";
            const isLocal =
              /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|host\.docker\.internal)$/i.test(
                host,
              ) ||
              (host !== "" && !host.includes("."));
            if (isLocal) {
              fixture = {
                path: rel,
                reason:
                  `Binds to \`${host}\` — localhost or a compose service name. ` +
                  `No production relation; the production passwords are generated by ` +
                  `deploy/setup-hetzner.sh and deploy/create-tenant.sh via ` +
                  `\`openssl rand\` (#S08-18).`,
              };
            }
          }
          const entry = {
            file: rel,
            line: lineNum,
            pattern: pat.name,
            severity: pat.severity,
            match: m[0].slice(0, 12) + "…[len=" + m[0].length + "]",
          };
          if (fixture) {
            acknowledged.push({ ...entry, reason: fixture.reason });
          } else {
            findings.push(entry);
          }
        }
      }
    } catch {}
  }

  await mkdir(join(ROOT, "docs/security"), { recursive: true });

  const md = [
    `# Secret-Scan Report`,
    ``,
    `_Generated: ${new Date().toISOString()}_`,
    ``,
    `Files scanned: ${files.length}. Findings: ${findings.length}.`,
    ``,
  ];
  if (findings.length === 0) {
    md.push(`✅ **No potential secrets found.**`);
    md.push(``);
    md.push(
      `This scan uses conservative regex patterns (see scripts/audit-secrets.mjs). It is NOT a guarantee of secret-free code -- pair with gitleaks (CI) and GitHub Secret-Scanning.`,
    );
  } else {
    md.push(`| File | Line | Pattern | Severity | Match |`);
    md.push(`|---|---|---|---|---|`);
    for (const f of findings) {
      md.push(
        `| \`${f.file}\` | ${f.line} | ${f.pattern} | ${f.severity} | \`${f.match}\` |`,
      );
    }
  }

  // #S08-14 (4)
  md.push(``);
  md.push(`## Known, assessed test fixtures (${acknowledged.length})`);
  md.push(``);
  md.push(
    `These hits are necessary for the subject matter and have been checked. ` +
      `They are deliberately NOT in the list of findings above: until the ` +
      `audit of 2026-08-31 this report permanently showed the same six hits, ` +
      `and that is exactly why it was no longer read (#S08-14). A NEW hit ` +
      `appears above and therefore stands out.`,
  );
  md.push(``);
  if (acknowledged.length === 0) {
    md.push(`_None._`);
  } else {
    md.push(`| File | Line | Pattern | Reason |`);
    md.push(`|---|---|---|---|`);
    for (const f of acknowledged) {
      md.push(`| \`${f.file}\` | ${f.line} | ${f.pattern} | ${f.reason} |`);
    }
  }
  md.push(``);
  md.push(`## Limits of this scan`);
  md.push(``);
  md.push(
    `This scan runs exclusively over the WORKING TREE (HEAD). A secret ` +
      `committed once and removed later is invisible here. The complete ` +
      `history scan is run weekly by the job ` +
      `\`full-history-scan\` in \`.github/workflows/secret-scanning.yml\` ` +
      `(gitleaks over all refs, result as an artefact, 90 days) — ` +
      `see #S08-14 and #S08-15.`,
  );
  // [Wave 5c] Through Prettier, as audit-dead-exports.mjs already does.
  // Without that, a grown exception table produces lines that
  // `npx prettier --check .` objects to — the report would then on every
  // run be a reason why the format gate is red, and the obvious reaction to
  // that is to stop running the scanner.
  const cfg = (await resolveConfig(OUT)) ?? {};
  const formatted = await prettierFormat(md.join("\n") + "\n", {
    ...cfg,
    filepath: OUT,
    parser: "markdown",
  });
  await writeFile(OUT, formatted);
  console.log(`→ Wrote ${OUT}`);
  console.log(`  Findings: ${findings.length}`);
  if (findings.length > 0) {
    console.log(
      `  Critical: ${findings.filter((f) => f.severity === "critical").length}`,
    );
    console.log(
      `  High:     ${findings.filter((f) => f.severity === "high").length}`,
    );
    console.log(
      `  Medium:   ${findings.filter((f) => f.severity === "medium").length}`,
    );
  }
  // [OP-549] Every finding fails the run, not only a CRITICAL one. With
  // exit 1 on CRITICAL alone, one HIGH (a Slack webhook URL) and 42 MEDIUM
  // hits came in between 2026-09-09 and 2026-11-04 while the committed
  // report still said 0: the step stayed green and nobody re-ran it. A hit
  // that is not a secret goes into KNOWN_TEST_FIXTURES with its reason,
  // scoped to the pattern that fires.
  process.exit(findings.length > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
