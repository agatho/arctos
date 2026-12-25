// [OP-470] Record access for the platform administration workflows.
//
// Approval requests, review cycles, content requests, data links,
// data-quality rules and reminder rules all point at "a record of some
// module" by (entity type, entity id, field). The registry in
// `@grc/shared` (WORKFLOW_ENTITIES) is what turns a type into a table and a
// field into a column; every identifier below comes from that constant and
// is quoted with `sql.identifier`. Values from requests only ever travel as
// bound parameters. A type or field the registry does not list is refused
// here as well, not only by the route's Zod schema, so a caller that skips
// validation still cannot address an arbitrary table.
//
// Callers pass the executor that carries their org context (a request
// transaction in the web app, an org-scoped transaction in the worker). The
// explicit `org_id = …` predicate is there in addition to RLS, not instead.

import { sql, type SQL } from "drizzle-orm";
import {
  WORKFLOW_ENTITIES,
  workflowFieldKind,
  type DataQualityConfiguration,
  type WorkflowEntityType,
} from "@grc/shared";
import { pgArray } from "./pg-array";
import { toRows, type SqlExecuteResult } from "./sql-result";

export interface WorkflowSqlExecutor {
  execute(query: SQL): PromiseLike<unknown>;
}

async function run<T>(exec: WorkflowSqlExecutor, query: SQL): Promise<T[]> {
  return toRows<T>((await exec.execute(query)) as SqlExecuteResult<T>);
}

function definition(entityType: WorkflowEntityType) {
  const def = WORKFLOW_ENTITIES[entityType];
  if (!def) throw new Error(`Unknown workflow entity type: ${entityType}`);
  return def;
}

function column(entityType: WorkflowEntityType, field: string): SQL {
  if (!workflowFieldKind(entityType, field)) {
    throw new Error(`${entityType} has no addressable field ${field}`);
  }
  return sql`${sql.identifier(field)}`;
}

/**
 * Display names for a set of record references. Key: `${type}:${id}`.
 * Soft-deleted records keep their name, so history stays readable.
 */
export async function lookupWorkflowEntityLabels(
  exec: WorkflowSqlExecutor,
  orgId: string,
  refs: ReadonlyArray<{ entityType: string | null; entityId: string | null }>,
): Promise<Map<string, string>> {
  const byType = new Map<WorkflowEntityType, Set<string>>();
  for (const ref of refs) {
    if (!ref.entityType || !ref.entityId) continue;
    if (!(ref.entityType in WORKFLOW_ENTITIES)) continue;
    const type = ref.entityType as WorkflowEntityType;
    const set = byType.get(type) ?? new Set<string>();
    set.add(ref.entityId);
    byType.set(type, set);
  }
  const labels = new Map<string, string>();
  for (const [type, ids] of byType) {
    const def = definition(type);
    const rows = await run<{ id: string; label: string | null }>(
      exec,
      sql`SELECT id::text AS id, ${sql.identifier(def.labelColumn)}::text AS label
            FROM ${sql.identifier(def.table)}
           WHERE org_id = ${orgId}
             AND id = ANY(${pgArray([...ids], "uuid[]")})`,
    );
    for (const row of rows) labels.set(`${type}:${row.id}`, row.label ?? "");
  }
  return labels;
}

/** Live records of a type for the pickers, optionally filtered by name. */
export async function listWorkflowEntityRecords(
  exec: WorkflowSqlExecutor,
  orgId: string,
  entityType: WorkflowEntityType,
  search: string | null,
  limit: number,
): Promise<Array<{ id: string; label: string }>> {
  const def = definition(entityType);
  const label = sql.identifier(def.labelColumn);
  const filter = search
    ? sql`AND ${label}::text ILIKE ${`%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`
    : sql``;
  return run<{ id: string; label: string }>(
    exec,
    sql`SELECT id::text AS id, coalesce(${label}::text, '') AS label
          FROM ${sql.identifier(def.table)}
         WHERE org_id = ${orgId}
           AND deleted_at IS NULL
           ${filter}
         ORDER BY 2
         LIMIT ${limit}`,
  );
}

/** Does a live record exist? */
export async function workflowEntityExists(
  exec: WorkflowSqlExecutor,
  orgId: string,
  entityType: WorkflowEntityType,
  entityId: string,
): Promise<boolean> {
  const def = definition(entityType);
  const rows = await run<{ id: string }>(
    exec,
    sql`SELECT id::text AS id
          FROM ${sql.identifier(def.table)}
         WHERE org_id = ${orgId}
           AND id = ${entityId}
           AND deleted_at IS NULL`,
  );
  return rows.length > 0;
}

/**
 * One field of one live record, as text. `found: false` when the record does
 * not exist (or is soft-deleted).
 */
export async function readWorkflowEntityField(
  exec: WorkflowSqlExecutor,
  orgId: string,
  entityType: WorkflowEntityType,
  entityId: string,
  field: string,
): Promise<{ found: boolean; value: string | null }> {
  const def = definition(entityType);
  const col = column(entityType, field);
  const rows = await run<{ value: string | null }>(
    exec,
    sql`SELECT ${col}::text AS value
          FROM ${sql.identifier(def.table)}
         WHERE org_id = ${orgId}
           AND id = ${entityId}
           AND deleted_at IS NULL`,
  );
  const row = rows[0];
  return row
    ? { found: true, value: row.value }
    : { found: false, value: null };
}

interface ReminderCandidate {
  id: string;
  label: string;
  ownerId: string | null;
  date: string;
}

/**
 * Records whose date field hits the rule's condition TODAY. Matching on
 * equality (not "within N days") makes a daily run fire exactly once per
 * record and threshold.
 *
 *   days_before_due  field = current_date + N
 *   days_overdue     field = current_date - N
 *   no_activity      updated_at = current_date - N
 *
 * Records in a finished status are skipped.
 */
export async function findReminderCandidates(
  exec: WorkflowSqlExecutor,
  orgId: string,
  rule: {
    entityType: WorkflowEntityType;
    conditionType: string;
    conditionField: string;
    conditionValue: number;
  },
  limit = 500,
): Promise<ReminderCandidate[]> {
  const def = definition(rule.entityType);
  const field =
    rule.conditionType === "no_activity" ? "updated_at" : rule.conditionField;
  if (workflowFieldKind(rule.entityType, field) !== "date") {
    throw new Error(`${rule.entityType}.${field} is not a date field`);
  }
  const day = sql`(${sql.identifier(field)})::date`;
  const offset = Math.trunc(rule.conditionValue);
  let condition: SQL;
  if (rule.conditionType === "days_before_due") {
    condition = sql`${day} = current_date + ${offset}::int`;
  } else if (
    rule.conditionType === "days_overdue" ||
    rule.conditionType === "no_activity"
  ) {
    condition = sql`${day} = current_date - ${offset}::int`;
  } else {
    throw new Error(`Unknown reminder condition: ${rule.conditionType}`);
  }
  const statusFilter =
    def.inactiveStatuses.length > 0
      ? sql`AND NOT (status::text = ANY(${pgArray([...def.inactiveStatuses], "text[]")}))`
      : sql``;
  const owner = def.ownerColumn
    ? sql`${sql.identifier(def.ownerColumn)}::text`
    : sql`NULL::text`;
  return run<ReminderCandidate>(
    exec,
    sql`SELECT id::text AS id,
               coalesce(${sql.identifier(def.labelColumn)}::text, '') AS label,
               ${owner} AS "ownerId",
               ${day}::text AS date
          FROM ${sql.identifier(def.table)}
         WHERE org_id = ${orgId}
           AND deleted_at IS NULL
           AND ${condition}
           ${statusFilter}
         ORDER BY id
         LIMIT ${limit}`,
  );
}

interface DataQualityEvaluation {
  checked: number;
  violations: number;
  sample: string[];
}

const SAMPLE_SIZE = 50;

/**
 * Evaluate one data-quality rule against the live records of its entity
 * type. Throws when the rule cannot be evaluated (unknown type, a pattern
 * Postgres rejects); the caller records that as a failed run.
 */
export async function evaluateDataQualityRule(
  exec: WorkflowSqlExecutor,
  orgId: string,
  rule: {
    entityType: WorkflowEntityType;
    fieldName: string;
    ruleType: string;
    configuration: DataQualityConfiguration;
  },
): Promise<DataQualityEvaluation> {
  const def = definition(rule.entityType);
  const kind = workflowFieldKind(rule.entityType, rule.fieldName);
  const col = column(rule.entityType, rule.fieldName);
  const table = sql.identifier(def.table);
  const scope = sql`org_id = ${orgId} AND deleted_at IS NULL`;

  let violation: SQL;
  switch (rule.ruleType) {
    case "required":
      violation =
        kind === "text" || kind === "enum"
          ? sql`(${col} IS NULL OR btrim(${col}::text) = '')`
          : sql`${col} IS NULL`;
      break;
    case "range": {
      const { min, max } = rule.configuration;
      if (min === undefined && max === undefined) {
        throw new Error("A range rule needs a minimum, a maximum or both");
      }
      const below =
        min === undefined ? sql`false` : sql`${col}::numeric < ${min}`;
      const above =
        max === undefined ? sql`false` : sql`${col}::numeric > ${max}`;
      violation = sql`(${col} IS NOT NULL AND (${below} OR ${above}))`;
      break;
    }
    case "pattern": {
      const { pattern } = rule.configuration;
      if (!pattern) throw new Error("A pattern rule needs a pattern");
      violation = sql`(${col} IS NOT NULL AND NOT (${col}::text ~ ${pattern}))`;
      break;
    }
    case "unique":
      violation = sql`(${col} IS NOT NULL AND ${col} IN (
          SELECT ${col} FROM ${table}
           WHERE ${scope} AND ${col} IS NOT NULL
           GROUP BY ${col} HAVING count(*) > 1))`;
      break;
    default:
      throw new Error(`Rule type ${rule.ruleType} cannot be evaluated`);
  }

  const rows = await run<{
    checked: number;
    violations: number;
    sample: string[] | null;
  }>(
    exec,
    sql`SELECT count(*)::int AS checked,
               (count(*) FILTER (WHERE ${violation}))::int AS violations,
               (array_agg(id::text ORDER BY id) FILTER (WHERE ${violation}))[1:${sql.raw(String(SAMPLE_SIZE))}] AS sample
          FROM ${table}
         WHERE ${scope}`,
  );
  const row = rows[0];
  return {
    checked: row?.checked ?? 0,
    violations: row?.violations ?? 0,
    sample: row?.sample ?? [],
  };
}
