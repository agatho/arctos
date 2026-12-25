// Sprint 43: Continuous Audit Rule Runner (per rule schedule)
// Executes active rules based on their schedule (daily/weekly/monthly)

import {
  db,
  continuousAuditRule,
  continuousAuditResult,
  continuousAuditException,
} from "@grc/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  conflictingRolePairs,
  validateBuiltinAuditRule,
  validateCustomAuditSql,
} from "@grc/shared";
import { runApiCheck } from "@grc/shared/lib/continuous-audit-api-check";
import { withCronInstrumentation } from "../lib/cron-instrument";

interface ContinuousAuditRunnerResult {
  processed: number;
  passed: number;
  exceptionsFound: number;
  errors: number;
}

export const processContinuousAuditRunner = withCronInstrumentation(
  "continuous-audit-runner",
  async (): Promise<ContinuousAuditRunnerResult> => {
    const now = new Date();
    void now;
    let passed = 0;
    let exceptionsFound = 0;
    let errors = 0;

    // Find active rules due for execution based on schedule
    const dueRules = await db
      .select()
      .from(continuousAuditRule)
      .where(
        and(
          eq(continuousAuditRule.isActive, true),
          // [OP-360] lastExecutedAt is written after the rule ran, so on the
          // next daily tick fewer than 24 hours have passed. A strict
          // "older than 1 day" skipped every other run: daily rules ran every
          // two days, weekly ones every eight. One hour of slack absorbs the
          // execution time and the scheduler's start jitter.
          sql`(
          ${continuousAuditRule.lastExecutedAt} IS NULL
          OR (${continuousAuditRule.schedule} = 'daily' AND ${continuousAuditRule.lastExecutedAt} < NOW() - INTERVAL '1 day' + INTERVAL '1 hour')
          OR (${continuousAuditRule.schedule} = 'weekly' AND ${continuousAuditRule.lastExecutedAt} < NOW() - INTERVAL '7 days' + INTERVAL '1 hour')
          OR (${continuousAuditRule.schedule} = 'monthly' AND ${continuousAuditRule.lastExecutedAt} < NOW() - INTERVAL '30 days' + INTERVAL '1 hour')
        )`,
        ),
      );

    for (const rule of dueRules) {
      const startTime = Date.now();
      try {
        // Execute rule based on type
        let ruleExceptions: Array<{
          description: string;
          entityType?: string;
          entityId?: string;
          detail?: Record<string, unknown>;
        }> = [];

        if (rule.ruleType === "builtin") {
          ruleExceptions = await executeBuiltinRule(rule);
        } else if (rule.ruleType === "custom_sql") {
          ruleExceptions = await executeCustomSqlRule(rule);
        } else if (rule.ruleType === "api_check") {
          ruleExceptions = await executeApiCheckRule(rule);
        } else {
          // [OP-361] An unknown type fell through with an empty list and was
          // stored as "pass" without anything having been checked. The
          // schema admits only the three types above; a row with another
          // one is an error result.
          throw new Error(
            `Rule "${rule.name}" has unknown type "${rule.ruleType}"`,
          );
        }

        const executionTimeMs = Date.now() - startTime;
        const resultStatus =
          ruleExceptions.length > 0 ? "exceptions_found" : "pass";

        // Store immutable result
        const [result] = await db
          .insert(continuousAuditResult)
          .values({
            ruleId: rule.id,
            orgId: rule.orgId,
            resultStatus,
            exceptionCount: ruleExceptions.length,
            executionTimeMs,
          })
          .returning();

        // [OP-362] A record that stays non-compliant used to get a new
        // exception on every run, so a daily rule piled up one per day for
        // the same finding or contract, and a false positive came back the
        // next morning. A record that already has an exception for this
        // rule, in any status, is not flagged again: open ones are still
        // being handled, escalated ones live on as their finding, and false
        // positives were decided. The result still counts every row the run
        // returned. Rows without an id cannot be matched and are always new.
        const flaggedIds = ruleExceptions
          .map((e) => e.entityId)
          .filter((v): v is string => typeof v === "string");
        const known = new Set(
          flaggedIds.length === 0
            ? []
            : (
                await db
                  .select({ entityId: continuousAuditException.entityId })
                  .from(continuousAuditException)
                  .where(
                    and(
                      eq(continuousAuditException.ruleId, rule.id),
                      inArray(continuousAuditException.entityId, flaggedIds),
                    ),
                  )
              ).map((r) => r.entityId),
        );
        const newExceptions = ruleExceptions.filter(
          (e) => !e.entityId || !known.has(e.entityId),
        );

        // Store exceptions
        if (newExceptions.length > 0) {
          await db.insert(continuousAuditException).values(
            newExceptions.map((e) => ({
              resultId: result.id,
              ruleId: rule.id,
              orgId: rule.orgId,
              description: e.description,
              entityType: e.entityType,
              entityId: e.entityId,
              detail: e.detail ?? {},
            })),
          );
        }
        if (ruleExceptions.length > 0) {
          exceptionsFound++;
        } else {
          passed++;
        }

        // Update last executed
        await db
          .update(continuousAuditRule)
          .set({ lastExecutedAt: new Date() })
          .where(eq(continuousAuditRule.id, rule.id));
      } catch (error) {
        const executionTimeMs = Date.now() - startTime;
        await db.insert(continuousAuditResult).values({
          ruleId: rule.id,
          orgId: rule.orgId,
          resultStatus: "error",
          exceptionCount: 0,
          executionTimeMs,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
        errors++;
      }
    }

    return { processed: dueRules.length, passed, exceptionsFound, errors };
  },
);

// ── [N-2 · Wave 6a] A built-in rule always passed, without any check ──
//
// Noticed via `noUnusedLocals`: `checkType` was read from
// `rule.dataSource.check_type` and never used; the function returned
// `[]`, and an empty result means "no exceptions" in this runner, i.e.
// PASSED. Since Wave 6a it therefore refused.
//
// [OP-403] The built-in checks now run (list and validation in
// @grc/shared/continuous-audit-builtins). Each query names the rule's
// organisation explicitly: the worker connection is not bound to one. A
// check type or condition the runner does not know is an error result, never
// a pass.
type RuleException = {
  description: string;
  entityType?: string;
  entityId?: string;
  detail?: Record<string, unknown>;
};

const FIRST_LINE_ROLES = ["process_owner", "control_owner"];

async function executeBuiltinRule(
  rule: typeof continuousAuditRule.$inferSelect,
): Promise<RuleException[]> {
  const dataSource = (rule.dataSource ?? {}) as Record<string, unknown>;
  const condition = (rule.condition ?? {}) as Record<string, unknown>;
  const invalid = validateBuiltinAuditRule(dataSource, condition);
  if (invalid) throw new Error(`Rule "${rule.name}": ${invalid}`);

  switch (dataSource.check_type) {
    case "segregation_of_duties": {
      const pairs = conflictingRolePairs(condition.conflicting_roles)!;
      const out: RuleException[] = [];
      for (const [a, b] of pairs) {
        const rows = (await db.execute(sql`
          SELECT u.id, u.name
            FROM "user" u
           WHERE EXISTS (SELECT 1 FROM user_organization_role r
                          WHERE r.user_id = u.id AND r.org_id = ${rule.orgId}
                            AND r.role = ${a} AND r.deleted_at IS NULL)
             AND EXISTS (SELECT 1 FROM user_organization_role r
                          WHERE r.user_id = u.id AND r.org_id = ${rule.orgId}
                            AND r.role = ${b} AND r.deleted_at IS NULL)
           ORDER BY u.name
        `)) as unknown as Array<{ id: string; name: string | null }>;
        for (const r of rows) {
          out.push({
            description: `${r.name ?? r.id} holds both ${a} and ${b}`,
            entityType: "user",
            entityId: r.id,
            detail: { roles: [a, b] },
          });
        }
      }
      return out;
    }
    case "lines_of_defense_independence": {
      const rows = (await db.execute(sql`
        SELECT u.id, u.name,
               array_agg(DISTINCT r1.role::text ORDER BY r1.role::text) AS first_line
          FROM "user" u
          JOIN user_organization_role r3
            ON r3.user_id = u.id AND r3.org_id = ${rule.orgId}
           AND r3.role = 'auditor' AND r3.deleted_at IS NULL
          JOIN user_organization_role r1
            ON r1.user_id = u.id AND r1.org_id = ${rule.orgId}
           AND r1.role::text = ANY(ARRAY[${sql.join(
             FIRST_LINE_ROLES.map((r) => sql`${r}`),
             sql`, `,
           )}]::text[])
           AND r1.deleted_at IS NULL
         GROUP BY u.id, u.name
         ORDER BY u.name
      `)) as unknown as Array<{
        id: string;
        name: string | null;
        first_line: string[];
      }>;
      return rows.map((r) => ({
        description:
          `${r.name ?? r.id} is auditor (third line) and ` +
          `${r.first_line.join(", ")} (first line)`,
        entityType: "user",
        entityId: r.id,
        detail: { firstLineRoles: r.first_line },
      }));
    }
    case "stale_control_tests": {
      const maxAgeDays = Number(condition.max_age_days ?? 365);
      const rows = (await db.execute(sql`
        SELECT c.id, c.title,
               (SELECT max(t.test_date)::text FROM control_test t
                 WHERE t.control_id = c.id AND t.status = 'completed'
                   AND t.deleted_at IS NULL) AS last_test
          FROM control c
         WHERE c.org_id = ${rule.orgId} AND c.deleted_at IS NULL
           AND c.status <> 'retired'
           AND NOT EXISTS (
             SELECT 1 FROM control_test t
              WHERE t.control_id = c.id AND t.status = 'completed'
                AND t.deleted_at IS NULL
                AND t.test_date >= current_date - ${maxAgeDays}::int
           )
         ORDER BY c.title
      `)) as unknown as Array<{
        id: string;
        title: string;
        last_test: string | null;
      }>;
      return rows.map((r) => ({
        description: r.last_test
          ? `${r.title}: last completed test ${r.last_test}, more than ${maxAgeDays} days ago`
          : `${r.title}: never tested`,
        entityType: "control",
        entityId: r.id,
        detail: { lastTest: r.last_test, maxAgeDays },
      }));
    }
    default:
      // validateBuiltinAuditRule admits only the cases above.
      throw new Error(`Rule "${rule.name}": unknown built-in check`);
  }
}

// [OP-426] An API check records at most one exception per run: one line per
// deviation from the rule's condition. It has no record id, so every failing
// run is a new exception: each is a separate observation of the endpoint.
async function executeApiCheckRule(
  rule: typeof continuousAuditRule.$inferSelect,
): Promise<RuleException[]> {
  const dataSource = (rule.dataSource ?? {}) as Record<string, unknown>;
  const condition = (rule.condition ?? {}) as Record<string, unknown>;
  let outcome;
  try {
    outcome = await runApiCheck(dataSource, condition);
  } catch (err) {
    throw new Error(
      `Rule "${rule.name}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (outcome.violations.length === 0) return [];
  return [
    {
      description: `${String(dataSource.url)}: ${outcome.violations.join("; ")}`,
      entityType: "api_endpoint",
      detail: {
        url: dataSource.url,
        httpStatus: outcome.httpStatus,
        responseTimeMs: outcome.responseTimeMs,
        violations: outcome.violations,
      },
    },
  ];
}

// #S04-01 (ARCTOS-FULL-2026-08-31, Critical) — arbitrary SQL execution as
// DB superuser.
//
// The old implementation was:
//
//   const rows = await db.execute(
//     sql.raw(`SET LOCAL statement_timeout = '60s'; ${query}`),
//   );
//
// `query` came verbatim from `continuous_audit_rule.data_source->>'query'`.
// Three compounding defects:
//
//   1. String concatenation with a leading `SET` made the payload a
//      MULTI-STATEMENT batch by construction. Anything after a `;` ran too
//      (empirically proven: evidence/S04/pg-multistatement-proof.txt).
//   2. The only gate was a keyword blocklist applied at rule-CREATION time
//      (`isReadOnlySql`), bypassed by `SELECT … INTO`, `DO $$…$$`,
//      `COPY … FROM PROGRAM` (RCE), `GRANT`, and plain `;`-chaining
//      (evidence/S04/isreadonlysql-bypass.txt). Rows written by seeds,
//      migrations or any future import path skipped the gate entirely.
//   3. The worker connects as the superuser `grc` (BYPASSRLS) by design
//      (docker-compose.production.yml) — so the query ran with no tenant
//      boundary, could rewrite the audit trail, and could execute shell
//      commands via COPY FROM PROGRAM.
//
// The fix mirrors the already-hardened sister endpoint
// `apps/web/src/app/api/v1/bi-reports/queries/execute/route.ts` and adds
// runtime re-validation:
//
//   a) `validateCustomAuditSql` (allowlist: single SELECT, no `;`, no
//      comments, no dollar-quoting, no DDL/DCL keywords, no file/program/
//      sleep functions) runs HERE, at execution time, not just at creation.
//   b) The statement runs inside ONE transaction that first issues
//      `SET LOCAL ROLE grc_app` — demoting the superuser session to the
//      non-privileged runtime role, so RLS applies and COPY FROM PROGRAM /
//      GRANT are refused by Postgres itself even if (a) were bypassed.
//   c) `SET LOCAL app.current_org_id` scopes the query to the rule's own
//      tenant, so a custom rule can no longer read other orgs' rows.
//   d) `SET TRANSACTION READ ONLY` blocks every write at the engine level.
//   e) `statement_timeout` is a SEPARATE statement, never concatenated.
//   f) A hard `LIMIT` caps the result set.
//
// Fail-closed: if `grc_app` does not exist the transaction throws, the rule
// is recorded as `error` by the caller, and the query is NEVER executed
// unguarded. Any validation failure is likewise surfaced as an error result
// instead of being silently swallowed (the old `catch { return []; }` made a
// rejected payload look like a passing rule).
const CUSTOM_SQL_EXEC_ROLE = "grc_app";
const CUSTOM_SQL_STATEMENT_TIMEOUT = "30s";
const CUSTOM_SQL_MAX_ROWS = 1000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function executeCustomSqlRule(
  rule: typeof continuousAuditRule.$inferSelect,
) {
  const dataSource = rule.dataSource as Record<string, unknown>;
  const rawQuery = dataSource?.query;
  if (rawQuery === undefined || rawQuery === null || rawQuery === "") return [];

  const validation = validateCustomAuditSql(rawQuery);
  if (!validation.ok || !validation.sql) {
    // Do NOT execute, and do NOT pretend the rule passed. Throwing puts the
    // rule into the `error` bucket with a persisted errorMessage, which is
    // what an operator needs to see.
    throw new Error(
      `Rule ${rule.id}: custom SQL rejected by validator — ${validation.reason ?? "invalid"}`,
    );
  }
  const safeSql = validation.sql;

  const rows = await db.transaction(async (tx) => {
    // (b) Demote FIRST. `SET LOCAL ROLE` works whether the worker
    // authenticated as the superuser `grc` (a superuser may assume any
    // role) or already as `grc_app`. The role name is a fixed internal
    // constant, never user input.
    await tx.execute(sql.raw(`SET LOCAL ROLE ${CUSTOM_SQL_EXEC_ROLE}`));
    // (c) Tenant scope for the RLS policies, set after the demotion so it
    // is the grc_app session that carries it.
    await tx.execute(
      sql`SELECT set_config('app.current_org_id', ${rule.orgId}, true)`,
    );
    // (e) Timeout as its own statement — no concatenation with user input.
    await tx.execute(
      sql.raw(
        `SET LOCAL statement_timeout = '${CUSTOM_SQL_STATEMENT_TIMEOUT}'`,
      ),
    );
    // (d) Engine-level write ban.
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    // (f) The validated single SELECT, bounded.
    return tx.execute(
      sql`SELECT * FROM (${sql.raw(safeSql)}) AS custom_audit_rule LIMIT ${CUSTOM_SQL_MAX_ROWS}`,
    );
  });

  // [OP-362] A returned `id` that is a uuid identifies the flagged record,
  // so a later run can tell it was already reported. `entityType` in the
  // rule's data source names the table for the exception list.
  const entityType =
    typeof dataSource.entityType === "string"
      ? dataSource.entityType.slice(0, 50)
      : undefined;
  return (rows as unknown as Record<string, unknown>[]).map((r) => ({
    description: JSON.stringify(r),
    entityType,
    entityId: typeof r.id === "string" && UUID_RE.test(r.id) ? r.id : undefined,
    detail: r,
  }));
}
