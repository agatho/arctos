/**
 * schema-drift.ts — deep comparison of the Drizzle schema against a live
 * database.
 *
 * [ARCTOS-FULL-2026-08-31 / WP1 · S09-09]
 * The previous drift check (`/api/v1/health/schema-drift`) compared table
 * NAMES and nothing else. Columns, types, nullability, primary keys, foreign
 * keys and RLS stayed out of scope — so the endpoint reported `healthy: true`
 * for a database in which 23 declared columns were missing, and ADR-014's
 * deploy gate was built on that value. Worse, the value only turned green
 * *because* `create-missing-tables.ts` had created empty shells: the gate
 * rewarded the workaround it was meant to catch.
 *
 * This module is the single implementation of the comparison. It is used by
 *   * `tests/schema-drift-report.ts`      — CLI, used by the CI rehearsal job
 *   * `tests/unit/schema-drift.test.ts`   — regression test
 *   * `apps/web/.../health/schema-drift`  — the runtime endpoint
 */
import { getTableColumns, getTableName, is, Table } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

interface ColumnDrift {
  table: string;
  column: string;
  // [ARCTOS-FULL-2026-08-31 / Restdefekte · O-6] `extra-in-db` is the second
  // direction. Until it existed the check only asked "does the database have
  // everything the code declares?" and never "does the code know everything
  // the database has?" — so `control.source_library_ref` stayed invisible
  // while the report said `column drift: 0`, and 203 further columns did the
  // same. An undeclared column is not cosmetic: `db.select()` silently omits
  // it, `$inferSelect` denies it exists, and every read of it has to leave the
  // ORM for raw SQL.
  kind:
    "missing-in-db" | "extra-in-db" | "type-mismatch" | "nullability-mismatch";
  expected?: string;
  actual?: string;
}

interface TableDrift {
  table: string;
  kind: "missing-in-db" | "rls-missing" | "rls-without-policy";
}

// [ARCTOS-FULL-2026-08-31 · OP-155]
// The drift report compared tables, columns, types, nullability and RLS —
// but not the ENABLE state of the triggers. Why that one in particular
// matters: Wave 1b measured that `ALTER TABLE … ENABLE TRIGGER ALL` knows only
// ONE target state, `'O'` (origin). A trigger that was `ENABLE ALWAYS`
// (`'A'`) before comes back as origin-only and afterwards NO longer fires
// under `session_replication_role = 'replica'`:
//
//   CREATE TRIGGER _probe …; ALTER TABLE _probe ENABLE ALWAYS TRIGGER _probe;
//   -- tgenabled = 'A'
//   ALTER TABLE _probe DISABLE TRIGGER ALL;
//   ALTER TABLE _probe ENABLE  TRIGGER ALL;   -- tgenabled = 'O'
//
// That is exactly how the 17 guards of the audit trail are built. After such
// a downgrade the trigger sits unchanged in `pg_trigger`, with an unchanged
// definition — and is ineffective as soon as someone writes as the
// replication role (seed, data migration, cleanup script). A report that does
// not read the ENABLE state reports `healthy: true` for a database defused
// like this: "guard present" is simply not "guard works".
//
// The four finding classes:
//   `guard-missing`       — a registered guard is missing from the database
//                           entirely;
//   `guard-not-always`    — it is no longer set to ENABLE ALWAYS (the case
//                           from Wave 1b);
//   `trigger-disabled`    — some trigger is set to `'D'`; a disabled trigger
//                           is a removed trigger that looks as if it were
//                           there;
//   `unregistered-always` — ENABLE ALWAYS in the database, but not in the
//                           register (see ALWAYS_ENABLED_GUARDS).
type TriggerDriftKind =
  | "guard-missing"
  | "guard-not-always"
  | "trigger-disabled"
  | "unregistered-always";

interface TriggerDrift {
  table: string;
  trigger: string;
  kind: TriggerDriftKind;
  expected?: string;
  actual?: string;
}

interface DriftReport {
  healthy: boolean;
  expectedTableCount: number;
  dbTableCount: number;
  missingInDb: string[];
  extraInDb: string[];
  columnDrift: ColumnDrift[];
  rlsDrift: TableDrift[];
  triggerDrift: TriggerDrift[];
  generatedAt: string;
}

/** One row of the trigger catalog query, reduced to what we compare. */
export interface DbTrigger {
  table_name: string;
  trigger_name: string;
  /** `pg_trigger.tgenabled`: 'O' origin, 'A' always, 'R' replica, 'D' disabled. */
  tgenabled: string;
}

/**
 * The guards that MUST be `ENABLE ALWAYS`.
 *
 * Why a register in code and not a derivation from the migrations: six of the
 * eighteen are not set as a literal at all, but in a loop —
 * `0401_audit_chain_assign_and_guards.sql:458` writes
 * `EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER %I', t, t ||
 * '_no_truncate')`. A text scan over `drizzle/*.sql` therefore finds only 11 of
 * 18 (measured 2026-09-03), and a derivation that overlooks a third of the
 * guards is worse as a target state than none at all.
 *
 * The register is nevertheless not left to itself: `unregistered-
 * always` reports every trigger that is set to `'A'` in the database and is
 * missing here. A new guard therefore turns the comparison red until it is
 * entered — the list cannot silently fall behind the schema.
 *
 * Measured on 2026-09-03 against a database migrated from zero
 * (427 migrations): exactly these 18, and no others.
 */
export const ALWAYS_ENABLED_GUARDS: readonly {
  readonly table: string;
  readonly trigger: string;
  readonly why: string;
}[] = [
  {
    table: "access_log",
    trigger: "access_log_no_truncate",
    why: "TRUNCATE on a log table is a deletion without a trace.",
  },
  {
    table: "audit_anchor",
    trigger: "audit_anchor_append_only_trg",
    why: "Once set, the external anchor must not be changed again.",
  },
  {
    table: "audit_anchor",
    trigger: "audit_anchor_no_truncate",
    why: "As above, for the path through TRUNCATE.",
  },
  {
    table: "audit_anchor_seal",
    trigger: "audit_anchor_seal_immutable_trg",
    why: "The anchor's seal is the proof; a proof that can be changed is none.",
  },
  {
    table: "audit_anchor_seal",
    trigger: "audit_anchor_seal_no_truncate",
    why: "As above, for the path through TRUNCATE.",
  },
  {
    table: "audit_chain_verification",
    trigger: "audit_chain_verification_immutable_trg",
    why: "The verification record of the hash chain must not be smoothed over afterwards.",
  },
  {
    table: "audit_log",
    trigger: "audit_log_chain_assign_trg",
    why: "Assigns scope, previous_hash and entry_hash (0401). If it does not fire, rows arise outside the chain.",
  },
  {
    table: "audit_log",
    trigger: "audit_log_no_truncate",
    why: "TRUNCATE would remove the entire trail without a trace.",
  },
  {
    table: "audit_log",
    trigger: "audit_log_redaction_event_trg",
    why: "Every redaction is itself an event that must be logged.",
  },
  {
    table: "audit_log",
    trigger: "audit_log_refuse_delete_trg",
    why: "Append-only. Without it the audit trail can be deleted.",
  },
  {
    table: "audit_log",
    trigger: "audit_log_tombstone_guard",
    why: "Separates the one permitted exception (tombstone) from free modification.",
  },
  {
    // [Wave 4b · OP-087] The only CONSTRAINT TRIGGER in the register and the
    // only one that preserves nothing but restores something: it fires
    // at COMMIT and closes a tenant table that the transaction left
    // open (Migration 0477). Set to `ENABLE ALWAYS`, because otherwise
    // `SET session_replication_role = 'replica'` switches it off exactly
    // when someone is working around the safeguards anyway.
    table: "arctos_rls_guard_event",
    trigger: "arctos_rls_guard_settle_trg",
    why: "Restores RLS, FORCE and the org policy before the transaction commits (0477).",
  },
  {
    table: "audit_log_write_attempt",
    trigger: "audit_log_write_attempt_no_truncate",
    why: "The table holds the rejected write attempts — it above all.",
  },
  {
    table: "data_export_log",
    trigger: "data_export_log_no_truncate",
    why: "Data exports are GDPR-relevant and must remain provable.",
  },
  {
    table: "document_signature",
    trigger: "document_signature_append_only_trg",
    why: "A signature decision once made is a link in the chain (0421).",
  },
  {
    table: "document_version",
    trigger: "document_version_file_immutable_trg",
    why: "Prevents swapping the file behind a released version (0422).",
  },
  {
    table: "whistleblowing_audit_log",
    trigger: "wb_audit_log_append_only_trg",
    why: "HinSchG §8: the whistleblowing log is immutable.",
  },
  {
    table: "whistleblowing_audit_log",
    trigger: "whistleblowing_audit_log_no_truncate",
    why: "As above, for the path through TRUNCATE.",
  },
];

/**
 * Compares the ENABLE state of the triggers against the register.
 *
 * Four finding classes — see `TriggerDriftKind`.
 */
export function compareTriggers(dbTriggers: DbTrigger[]): TriggerDrift[] {
  const byKey = new Map<string, DbTrigger>();
  for (const t of dbTriggers) {
    byKey.set(`${t.table_name}.${t.trigger_name}`, t);
  }
  const registered = new Set(
    ALWAYS_ENABLED_GUARDS.map((g) => `${g.table}.${g.trigger}`),
  );

  const out: TriggerDrift[] = [];
  for (const guard of ALWAYS_ENABLED_GUARDS) {
    const key = `${guard.table}.${guard.trigger}`;
    const found = byKey.get(key);
    if (!found) {
      out.push({
        table: guard.table,
        trigger: guard.trigger,
        kind: "guard-missing",
        expected: "A",
      });
      continue;
    }
    if (found.tgenabled !== "A") {
      out.push({
        table: guard.table,
        trigger: guard.trigger,
        kind: "guard-not-always",
        expected: "A",
        actual: found.tgenabled,
      });
    }
  }

  for (const t of dbTriggers) {
    const key = `${t.table_name}.${t.trigger_name}`;
    if (t.tgenabled === "D") {
      out.push({
        table: t.table_name,
        trigger: t.trigger_name,
        kind: "trigger-disabled",
        expected: "O",
        actual: "D",
      });
      continue;
    }
    if (t.tgenabled === "A" && !registered.has(key)) {
      out.push({
        table: t.table_name,
        trigger: t.trigger_name,
        kind: "unregistered-always",
        actual: "A",
      });
    }
  }

  out.sort((a, b) =>
    `${a.table}.${a.trigger}` < `${b.table}.${b.trigger}` ? -1 : 1,
  );
  return out;
}

/** One row of `information_schema.columns` reduced to what we compare. */
export interface DbColumn {
  table_name: string;
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: string;
}

export interface DbTableFlags {
  table_name: string;
  relrowsecurity: boolean;
  policy_count: number;
  has_org_id: boolean;
}

/**
 * Map a Drizzle column to the `udt_name` PostgreSQL reports for it. Drizzle's
 * `getSQLType()` produces the DDL spelling (`varchar(500)`, `timestamp with
 * time zone`, `jsonb`, an enum's type name); `udt_name` is the internal name
 * (`varchar`, `timestamptz`, `jsonb`, the enum's type name). Normalising both
 * to the internal spelling keeps the comparison free of false positives from
 * length modifiers, which PostgreSQL reports separately anyway.
 */
export function normalizeType(sqlType: string): string {
  let t = sqlType.trim().toLowerCase();
  t = t.replace(/\s*\(.*?\)\s*$/, ""); // drop length/precision modifiers
  const arrayDepth = (t.match(/\[\]/g) ?? []).length;
  t = t.replace(/\[\]/g, "").trim();
  const map: Record<string, string> = {
    "timestamp with time zone": "timestamptz",
    "timestamp without time zone": "timestamp",
    "time with time zone": "timetz",
    "time without time zone": "time",
    "character varying": "varchar",
    character: "bpchar",
    char: "bpchar",
    "double precision": "float8",
    "double-precision": "float8",
    boolean: "bool",
    integer: "int4",
    int: "int4",
    smallint: "int2",
    bigint: "int8",
    serial: "int4",
    bigserial: "int8",
    real: "float4",
    decimal: "numeric",
  };
  t = map[t] ?? t;
  return arrayDepth > 0 ? "_".repeat(arrayDepth) + t : t;
}

/** Same normalisation from the database side. */
export function normalizeDbType(dataType: string, udtName: string): string {
  if (dataType.toLowerCase() === "array") {
    // udt_name of an array column is already `_int4`, `_text`, …
    return udtName.toLowerCase();
  }
  return normalizeType(udtName || dataType);
}

/** Every `pgTable` exported by `@grc/db`, de-duplicated by SQL table name. */
export function expectedTables(
  schemaExports: Record<string, unknown>,
): Map<string, Table> {
  const out = new Map<string, Table>();
  for (const value of Object.values(schemaExports)) {
    if (value && is(value as never, Table)) {
      const t = value as unknown as Table;
      const name = getTableName(t);
      // S09-08: two `pgTable` definitions can claim the same SQL table. The
      // first wins here; `duplicateTableDefinitions` reports the conflict.
      if (!out.has(name)) out.set(name, t);
    }
  }
  return out;
}

/**
 * S09-08: report SQL table names that more than one `pgTable` export claims.
 * Two definitions with disjoint column sets mean one of them is guaranteed to
 * produce `column … does not exist` at runtime.
 */
export function duplicateTableDefinitions(
  schemaExports: Record<string, unknown>,
): { table: string; exports: string[] }[] {
  const byName = new Map<string, string[]>();
  for (const [exportName, value] of Object.entries(schemaExports)) {
    if (value && is(value as never, Table)) {
      const name = getTableName(value as unknown as Table);
      byName.set(name, [...(byName.get(name) ?? []), exportName]);
    }
  }
  return [...byName.entries()]
    .filter(([, exports]) => exports.length > 1)
    .map(([table, exports]) => ({ table, exports: exports.sort() }))
    .sort((a, b) => (a.table < b.table ? -1 : 1));
}

/**
 * Deliberately accepted type differences: cases in which the DATABASE is
 * stricter than the TypeScript declaration. Aligning the database to the code
 * would remove a real constraint, so the code side is the one that has to
 * catch up — which belongs to the work package that owns the module. Every
 * entry names that owner. The list is short and explicit on purpose: it is
 * not a baseline that silently absorbs new drift, because the comparison
 * still fails on anything not listed here.
 */
const ACCEPTED_TYPE_DRIFT: Record<string, string> = {
  // [ARCTOS-FULL-2026-08-31 · OP-137] The five entries that stood here are
  // done: `*_sign_off.ip_address` is now `inet` in the schema, and
  // `catalog_entry_mapping.relationship`/`.mapping_source` use the
  // pgEnum declarations from `schema/phase3-extras.ts`. That leaves this list
  // empty — and that is the state it should aim for: an accepted deviation
  // is an unanswered question, not an answer.
  //
  // A new row here needs the same proof as back then: WHY the database MAY
  // be stricter than the code, and who brings the code side into line.
  // "Nobody will notice" is not a justification — it was exactly the reason
  // these five came into being in the first place.
};

export function compareSchema(
  schemaExports: Record<string, unknown>,
  dbTables: string[],
  dbColumns: DbColumn[],
  dbFlags: DbTableFlags[],
  // [ARCTOS-FULL-2026-08-31 · OP-155] Mandatory parameter, no default value.
  // An optional `dbTriggers = []` would have reported "17 guards missing" for
  // every caller that forgets it — loud, but in the wrong place. An optional
  // "then just don't compare" would be the other direction: silent, and
  // exactly the state OP-155 describes. Every caller therefore decides
  // explicitly.
  dbTriggers: DbTrigger[],
): DriftReport {
  const expected = expectedTables(schemaExports);
  const dbTableSet = new Set(dbTables);

  const missingInDb = [...expected.keys()]
    .filter((t) => !dbTableSet.has(t))
    .sort();
  const extraInDb = dbTables.filter((t) => !expected.has(t)).sort();

  const colsByTable = new Map<string, Map<string, DbColumn>>();
  for (const c of dbColumns) {
    let m = colsByTable.get(c.table_name);
    if (!m) colsByTable.set(c.table_name, (m = new Map()));
    m.set(c.column_name, c);
  }

  const columnDrift: ColumnDrift[] = [];
  for (const [tableName, table] of expected) {
    const actual = colsByTable.get(tableName);
    if (!actual) continue; // whole table missing — already reported
    const declaredNames = new Set<string>();
    for (const col of Object.values(
      getTableColumns(table) as Record<string, PgColumn>,
    )) {
      declaredNames.add(col.name);
      const found = actual.get(col.name);
      if (!found) {
        columnDrift.push({
          table: tableName,
          column: col.name,
          kind: "missing-in-db",
          expected: normalizeType(col.getSQLType()),
        });
        continue;
      }
      const want = normalizeType(col.getSQLType());
      const have = normalizeDbType(found.data_type, found.udt_name);
      if (want !== have && !ACCEPTED_TYPE_DRIFT[`${tableName}.${col.name}`]) {
        columnDrift.push({
          table: tableName,
          column: col.name,
          kind: "type-mismatch",
          expected: want,
          actual: have,
        });
      }
      const dbNullable = found.is_nullable === "YES";
      // Only flag the dangerous direction: the code promises NOT NULL but the
      // database allows NULL, so a read can hand `null` to a non-nullable type.
      if (col.notNull && dbNullable) {
        columnDrift.push({
          table: tableName,
          column: col.name,
          kind: "nullability-mismatch",
          expected: "NOT NULL",
          actual: "NULL",
        });
      }
    }

    // O-6 — the other direction: columns the database has and the Drizzle
    // declaration does not. Only for tables the code claims: a table that is
    // entirely unknown to the schema is `extraInDb` and stays informational
    // (a number of tables predate the TypeScript schema and are managed by
    // SQL alone). There is deliberately NO exception list here — the five
    // GENERATED columns are declared with `.generatedAlwaysAs(...)`, which
    // keeps them out of the insert/update types, so "the ORM must not write
    // it" is expressed in the schema instead of in a waiver.
    for (const [columnName, dbCol] of actual) {
      if (declaredNames.has(columnName)) continue;
      columnDrift.push({
        table: tableName,
        column: columnName,
        kind: "extra-in-db",
        actual: normalizeDbType(dbCol.data_type, dbCol.udt_name),
      });
    }
  }

  // RLS: every table the code knows and that carries an org_id must have row
  // level security enabled AND at least one policy. RLS without a policy is a
  // deny-all table, which is a defect of its own (S01-19).
  const rlsDrift: TableDrift[] = [];
  for (const f of dbFlags) {
    if (!expected.has(f.table_name)) continue;
    if (!f.has_org_id) continue;
    if (!f.relrowsecurity) {
      rlsDrift.push({ table: f.table_name, kind: "rls-missing" });
    } else if (f.policy_count === 0) {
      rlsDrift.push({ table: f.table_name, kind: "rls-without-policy" });
    }
  }
  rlsDrift.sort((a, b) => (a.table < b.table ? -1 : 1));

  // [OP-155] The ENABLE state is part of health, not an extra: a downgraded
  // guard is exactly the difference between "guard present" and "guard
  // works", and it is not visible from the outside.
  const triggerDrift = compareTriggers(dbTriggers);

  return {
    healthy:
      missingInDb.length === 0 &&
      columnDrift.length === 0 &&
      rlsDrift.length === 0 &&
      triggerDrift.length === 0,
    expectedTableCount: expected.size,
    dbTableCount: dbTableSet.size,
    missingInDb,
    extraInDb,
    columnDrift,
    rlsDrift,
    triggerDrift,
    generatedAt: new Date().toISOString(),
  };
}

/** The queries the comparison needs, as plain SQL text. */
export const DRIFT_QUERIES = {
  tables: `
    SELECT table_name
    FROM information_schema.tables
    WHERE table_type = 'BASE TABLE'
      AND table_schema = 'public'`,
  // [OP-464] information_schema lists only tables the current role holds a
  // privilege on. The web endpoint runs as the app role, which deliberately
  // has no grant on the Auth.js token tables (deny-all), so they looked
  // "missing" and the endpoint answered 503 on every call. pg_class sees
  // them; the route reports such tables separately instead of as missing.
  hiddenTables: `
    SELECT c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind IN ('r', 'p')
      AND NOT has_table_privilege(c.oid, 'SELECT, INSERT, UPDATE, DELETE')`,
  columns: `
    SELECT table_name, column_name, data_type, udt_name, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'`,
  flags: `
    SELECT c.relname AS table_name,
           c.relrowsecurity,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policy_count,
           EXISTS (
             SELECT 1 FROM information_schema.columns col
             WHERE col.table_schema = 'public'
               AND col.table_name = c.relname
               AND col.column_name = 'org_id'
           ) AS has_org_id
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind = 'r'`,
  // [ARCTOS-FULL-2026-08-31 · OP-155] `NOT tgisinternal` excludes the
  // RI constraint triggers that PostgreSQL creates itself (36 on `document`
  // alone). They carry the same `tgenabled` state, but belong to the
  // foreign-key machinery and not to the audit trail — reporting them here
  // would fill the report with hundreds of rows and bury the 17 guards in
  // it.
  triggers: `
    SELECT c.relname  AS table_name,
           t.tgname   AS trigger_name,
           t.tgenabled::text AS tgenabled
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE NOT t.tgisinternal`,
} as const;
