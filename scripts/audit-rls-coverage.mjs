#!/usr/bin/env node
// audit-rls-coverage.mjs
//
// ===========================================================================
// [ARCTOS-FULL-2026-08-31 / WP2 · S01-14, S01-15, S01-24] Rewrite
// ===========================================================================
//
// This script generated `docs/security/rls-coverage-report.md` — the
// artefact with which tenant separation is assured to customers, auditors
// and our own operations team. It had three defects that together caused
// the report to deviate measurably from the database:
//
//  * S01-14: It read MIGRATION TEXTS via regex, not the database. Migration
//    `0379`, which switches RLS OFF again on five tables, did not appear in
//    it — the report showed `session`, `account`, `verification_token` and
//    `audit_log` as "RLS ✅ Policy ✅", while `pg_class` reported
//    `relrowsecurity = false` and zero policies for all four. Anyone
//    following the report considered the session and OAuth token tables
//    protected. In addition it counted 574 tables; 527 actually existed.
//
//  * S01-15: Tables without `org_id` were treated wholesale as
//    `PLATFORM_EXEMPT` — including `user` (password hashes!) and the 18 child
//    tables in which the audit demonstrated cross-tenant access in practice.
//
//  * S01-24: There was no `--check` mode. Every run overwrote the report with
//    the state just measured; a regression produced no error, only a file
//    change. Drift was therefore never noticed.
//
// This version measures against the RUNNING database (`DATABASE_URL`), uses
// the same classification as `packages/db/src/rls-audit.ts` (one source of
// truth for admin UI, system test and report) and has two modes:
//
//     node scripts/audit-rls-coverage.mjs            # write the report
//     node scripts/audit-rls-coverage.mjs --check    # gate: exit 1 on a gap
//                                                    # OR on drift from the
//                                                    # checked-in report
//
// `--check` is the mode for CI. It writes nothing.
// ===========================================================================

import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";

const ROOT = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const OUT_DIR = join(ROOT, "docs/security");
const CHECK = process.argv.includes("--check");

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const AUTH_CORE = new Set(["user", "session", "account", "verification_token"]);
// [OP-284] Deliberately deny-all tables beyond the Auth.js core: RLS + FORCE,
// no policy, no grant to the runtime role. Same list as rls-audit.ts.
const DENY_ALL = new Set(["account_token"]);
const INFRA = new Set(["_arctos_migrations"]);

/**
 * Classifies every object in `public` against the catalogue. Deliberately the
 * same logic as `runRlsAudit()` in packages/db/src/rls-audit.ts — this script
 * is its CLI/CI variant, without a Drizzle dependency.
 */
async function measure(sql) {
  const relations = await sql`
    SELECT c.relname AS name, c.relkind::text AS kind,
           c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
           COALESCE(array_to_string(c.reloptions, ','), '') AS reloptions,
           COALESCE(
             (SELECT has_table_privilege('grc_app', c.oid, 'SELECT')
               WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_app')),
             false) AS readable_by_app
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r','v','m')
     ORDER BY c.relname`;

  const orgCols = await sql`
    SELECT table_name FROM information_schema.columns
     WHERE table_schema = 'public'
       AND column_name IN ('org_id','organization_id')`;
  const tenantSet = new Set(orgCols.map((r) => r.table_name));

  const fkRows = await sql`
    SELECT src.relname AS child, tgt.relname AS parent
      FROM pg_constraint con
      JOIN pg_class src ON src.oid = con.conrelid
      JOIN pg_class tgt ON tgt.oid = con.confrelid
      JOIN pg_namespace n ON n.oid = src.relnamespace
     WHERE con.contype = 'f' AND n.nspname = 'public'`;
  const parentsOf = new Map();
  for (const f of fkRows) {
    if (f.child === f.parent) continue;
    parentsOf.set(f.child, [...(parentsOf.get(f.child) ?? []), f.parent]);
  }
  const reachesTenant = (t) => {
    const seen = new Set([t]);
    let frontier = parentsOf.get(t) ?? [];
    for (let d = 0; d < 4 && frontier.length; d++) {
      const next = [];
      for (const p of frontier) {
        if (tenantSet.has(p)) return true;
        if (seen.has(p)) continue;
        seen.add(p);
        next.push(...(parentsOf.get(p) ?? []));
      }
      frontier = next;
    }
    return false;
  };

  const policies = await sql`
    SELECT tablename, policyname, cmd, qual, with_check
      FROM pg_policies WHERE schemaname = 'public'`;
  const polByTable = new Map();
  for (const p of policies) {
    const slot = polByTable.get(p.tablename) ?? {
      names: [],
      cmds: new Set(),
      defects: [],
    };
    slot.names.push(p.policyname);
    const cmd = p.cmd.toUpperCase();
    slot.cmds.add(cmd);
    const expr = `${p.qual ?? ""} ${p.with_check ?? ""}`;
    const writeCmd = cmd === "ALL" || cmd === "INSERT" || cmd === "UPDATE";
    if (expr.includes("app.bypass_rls"))
      slot.defects.push(`${p.policyname}: app.bypass_rls (S01-02)`);
    if (
      cmd !== "INSERT" &&
      ((p.qual ?? "").trim() === "true" ||
        (p.with_check ?? "").trim() === "true")
    )
      slot.defects.push(`${p.policyname}: USING/CHECK (true) on ${cmd}`);
    if (writeCmd && expr.includes("org_id IS NULL"))
      slot.defects.push(`${p.policyname}: org_id IS NULL writable (S01-07)`);
    if (
      expr.includes("current_setting('app.current_org_id'") &&
      !expr.includes("NULLIF(current_setting('app.current_org_id'")
    )
      slot.defects.push(`${p.policyname}: no NULLIF guard (S01-18)`);
    if (expr.includes("(org_id)::text = current_setting"))
      slot.defects.push(`${p.policyname}: text comparison (S01-25)`);
    polByTable.set(p.tablename, slot);
  }

  const triggers = await sql`
    SELECT c.relname AS tablename
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_proc p ON p.oid = t.tgfoid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND NOT t.tgisinternal
       AND p.proname = 'audit_trigger'`;
  const auditTriggered = new Set(triggers.map((t) => t.tablename));

  const rows = [];
  for (const r of relations) {
    const pol = polByTable.get(r.name) ?? {
      names: [],
      cmds: new Set(),
      defects: [],
    };
    const base = {
      table: r.name,
      rls: r.rls,
      forced: r.forced,
      policies: pol.names.length,
      audit: auditTriggered.has(r.name),
      defects: pol.defects,
    };

    if (r.kind === "v") {
      const invoker = r.reloptions.includes("security_invoker=true");
      rows.push({
        ...base,
        scope: "VIEW",
        status: invoker ? "OK" : "VIEW_NOT_INVOKER",
      });
      continue;
    }
    if (r.kind === "m") {
      rows.push({
        ...base,
        scope: "MATVIEW",
        status: r.readable_by_app ? "MATVIEW_READABLE" : "OK",
      });
      continue;
    }
    if (INFRA.has(r.name)) {
      rows.push({ ...base, scope: "INFRA", status: "PLATFORM_EXEMPT" });
      continue;
    }

    const scope = tenantSet.has(r.name)
      ? "TENANT"
      : AUTH_CORE.has(r.name)
        ? "AUTH"
        : reachesTenant(r.name)
          ? "TENANT_CHILD"
          : "PLATFORM";

    if (scope === "PLATFORM") {
      rows.push({ ...base, scope, status: "PLATFORM_EXEMPT" });
      continue;
    }
    let status;
    if (!r.rls) status = "RLS_MISSING";
    else if (pol.names.length === 0)
      status =
        (AUTH_CORE.has(r.name) || DENY_ALL.has(r.name)) && !r.readable_by_app
          ? "OK"
          : "POLICY_MISSING";
    else if (
      !pol.cmds.has("ALL") &&
      ["SELECT", "INSERT", "UPDATE", "DELETE"].some((c) => !pol.cmds.has(c))
    )
      status = "POLICY_MISSING";
    else if (pol.defects.length > 0) status = "WEAK_POLICY";
    else if (!r.forced) status = "FORCE_MISSING";
    else status = "OK";
    rows.push({ ...base, scope, status });
  }
  return rows;
}

function render(rows, dbName) {
  const counts = rows.reduce((a, r) => {
    a[r.status] = (a[r.status] ?? 0) + 1;
    return a;
  }, {});
  const gaps = rows.filter(
    (r) => r.status !== "OK" && r.status !== "PLATFORM_EXEMPT",
  );

  const md = [
    `# RLS Coverage Report`,
    ``,
    `**Source: the running database** (\`pg_class\`, \`pg_policies\`,`,
    `\`pg_trigger\`, \`information_schema\`) — not the migration texts.`,
    ``,
    `Generated with \`node scripts/audit-rls-coverage.mjs\` against \`${dbName}\`.`,
    `The cross-check \`node scripts/audit-rls-coverage.mjs --check\` fails`,
    `if there is a gap **or** this report deviates from the measured`,
    `state.`,
    ``,
    `> This file was switched to a measurement as part of the remediation`,
    `> (WP2, findings S01-14, S01-15, S01-24). The previous version read the`,
    `> migration texts with a regex and therefore reported \`session\`,`,
    `> \`account\`, \`verification_token\` and \`audit_log\` as RLS-protected,`,
    `> although migration \`0379\` had switched RLS off on them.`,
    ``,
    `## Summary`,
    ``,
    `| Status | Count |`,
    `|---|---|`,
    ...Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `| ${k} | ${v} |`),
    `| **Objects total** | **${rows.length}** |`,
    `| **Gaps** | **${gaps.length}** |`,
    ``,
    `## Scopes`,
    ``,
    `| Scope | Meaning |`,
    `|---|---|`,
    `| \`TENANT\` | Table with \`org_id\`/\`organization_id\` |`,
    `| \`TENANT_CHILD\` | no \`org_id\` of its own, but a foreign-key path to an org-scoped table — needs a policy via the parent relation (S01-03) |`,
    `| \`AUTH\` | \`user\`/\`session\`/\`account\`/\`verification_token\` — tenant-relevant via the membership, not via \`org_id\` (S01-04) |`,
    `| \`VIEW\` | must carry \`security_invoker = true\`, otherwise it is evaluated with the owner's privileges (S01-08) |`,
    `| \`MATVIEW\` | cannot carry RLS — read access must be revoked from the runtime role (S01-08) |`,
    `| \`PLATFORM\` | neither \`org_id\` nor an FK path to it — truly global |`,
    ``,
    `## Status values`,
    ``,
    `- \`RLS_MISSING\` — tenant-scoped, but \`relrowsecurity = false\``,
    `- \`POLICY_MISSING\` — RLS active, but no policy set for all four commands`,
    `- \`FORCE_MISSING\` — RLS active, but no \`FORCE\`: the owner bypasses its own policies (S01-20)`,
    `- \`WEAK_POLICY\` — policy present, expression defective (\`app.bypass_rls\`, \`USING (true)\`, writable \`org_id IS NULL\`, \`::uuid\` cast without \`NULLIF\`, text comparison)`,
    `- \`VIEW_NOT_INVOKER\` / \`MATVIEW_READABLE\` — see above`,
    `- \`OK\` / \`PLATFORM_EXEMPT\``,
    ``,
  ];

  if (gaps.length > 0) {
    md.push(`## Open gaps (${gaps.length})`, ``);
    md.push(`| Object | Scope | Status | RLS | FORCE | Policies | Finding |`);
    md.push(`|---|---|---|---|---|---|---|`);
    for (const g of gaps) {
      md.push(
        `| \`${g.table}\` | ${g.scope} | ${g.status} | ${g.rls ? "✅" : "❌"} | ${g.forced ? "✅" : "❌"} | ${g.policies} | ${g.defects.join("; ") || "—"} |`,
      );
    }
    md.push(``);
  } else {
    md.push(
      `## Open gaps`,
      ``,
      `None. Every object with a tenant relation carries RLS, FORCE and a`,
      `complete, defect-free policy set; every view runs with`,
      `\`security_invoker\`; no materialized view is readable for \`grc_app\`.`,
      ``,
      `The proof that this configuration also WORKS — cross-tenant reads`,
      `and writes with data in two real orgs as role \`grc_app\` —`,
      `is in \`packages/db/tests/rls/tenant-isolation-systemtest.test.ts\`.`,
      `A green report without this test would be exactly the claim that`,
      `finding S01-14 objected to.`,
      ``,
    );
  }

  md.push(`## Complete object list`, ``);
  md.push(
    `| Object | Scope | RLS | FORCE | Policies | audit_trigger | Status |`,
  );
  md.push(`|---|---|---|---|---|---|---|`);
  for (const r of rows) {
    md.push(
      `| \`${r.table}\` | ${r.scope} | ${r.rls ? "✅" : "❌"} | ${r.forced ? "✅" : "❌"} | ${r.policies} | ${r.audit ? "✅" : "❌"} | ${r.status} |`,
    );
  }
  md.push(``);
  return md.join("\n") + "\n";
}

function renderCsv(rows) {
  return (
    [
      "object,scope,rls_enabled,force_rls,policy_count,audit_trigger,status,defects",
      ...rows.map(
        (r) =>
          `${r.table},${r.scope},${r.rls},${r.forced},${r.policies},${r.audit},${r.status},"${r.defects.join("; ")}"`,
      ),
    ].join("\n") + "\n"
  );
}

async function main() {
  const sql = postgres(DATABASE_URL, { max: 1 });
  let rows;
  try {
    rows = await measure(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }

  const dbName = DATABASE_URL.replace(/:[^:@/]*@/, ":***@");
  const md = render(rows, dbName);
  const csv = renderCsv(rows);
  const gaps = rows.filter(
    (r) => r.status !== "OK" && r.status !== "PLATFORM_EXEMPT",
  );

  if (CHECK) {
    let failed = false;
    if (gaps.length > 0) {
      console.error(`✗ ${gaps.length} RLS gap(s) in the database:`);
      for (const g of gaps) {
        console.error(
          `    ${g.status.padEnd(18)} ${g.scope.padEnd(13)} ${g.table}` +
            (g.defects.length ? `  — ${g.defects.join("; ")}` : ""),
        );
      }
      failed = true;
    }
    // Drift between report and actual state — the actual S01-14/-24 fix.
    const stripGenerated = (s) =>
      s
        .replace(/^Generated with .*$/gm, "")
        .replace(/\s+/g, " ")
        .trim();
    let committed = null;
    try {
      committed = await readFile(
        join(OUT_DIR, "rls-coverage-report.md"),
        "utf8",
      );
    } catch {
      console.error("✗ docs/security/rls-coverage-report.md is missing.");
      failed = true;
    }
    if (committed && stripGenerated(committed) !== stripGenerated(md)) {
      console.error(
        "✗ docs/security/rls-coverage-report.md deviates from the measured state.\n" +
          "  Regenerate: node scripts/audit-rls-coverage.mjs",
      );
      failed = true;
    }
    if (failed) process.exit(1);
    console.log(
      `✓ RLS coverage complete (${rows.length} objects, 0 gaps) and report up to date.`,
    );
    return;
  }

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(join(OUT_DIR, "rls-coverage-report.md"), md);
  await writeFile(join(OUT_DIR, "rls-coverage-report.csv"), csv);
  console.log(
    `→ docs/security/rls-coverage-report.{md,csv} written — ${rows.length} objects, ${gaps.length} gap(s).`,
  );
  if (gaps.length > 0) {
    for (const g of gaps) console.log(`    ${g.status} ${g.table}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
