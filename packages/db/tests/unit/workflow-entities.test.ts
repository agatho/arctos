// [OP-470] `src/workflow-entities.ts` turns registry entries into SQL. What
// is pinned here: identifiers come from the registry and are quoted, every
// request value is a bound parameter, and a type or field outside the
// registry is refused before any statement is sent.

import { describe, it, expect } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import {
  evaluateDataQualityRule,
  findReminderCandidates,
  lookupWorkflowEntityLabels,
  readWorkflowEntityField,
  workflowEntityExists,
} from "../../src/workflow-entities";

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const dialect = new PgDialect();

function recorder(rows: unknown[][] = []) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  return {
    queries,
    exec: {
      execute: async (query: SQL) => {
        queries.push(dialect.sqlToQuery(query));
        return rows.shift() ?? [];
      },
    },
  };
}

describe("workflow entity SQL", () => {
  it("looks up labels per table with quoted identifiers and bound ids", async () => {
    const r = recorder([[{ id: ID, label: "Outage" }]]);
    const labels = await lookupWorkflowEntityLabels(r.exec, ORG, [
      { entityType: "risk", entityId: ID },
      { entityType: "nonsense", entityId: ID },
      { entityType: null, entityId: null },
    ]);
    expect(labels.get(`risk:${ID}`)).toBe("Outage");
    expect(r.queries).toHaveLength(1);
    expect(r.queries[0]?.sql).toContain('FROM "risk"');
    expect(r.queries[0]?.sql).toContain('"title"::text');
    expect(r.queries[0]?.params).toEqual([ORG, ID]);
  });

  it("checks existence of live records only", async () => {
    const r = recorder([[{ id: ID }]]);
    expect(await workflowEntityExists(r.exec, ORG, "process", ID)).toBe(true);
    expect(r.queries[0]?.sql).toContain('FROM "process"');
    expect(r.queries[0]?.sql).toContain("deleted_at IS NULL");
  });

  it("refuses a field the registry does not list", async () => {
    const r = recorder();
    await expect(
      readWorkflowEntityField(r.exec, ORG, "risk", ID, "password_hash"),
    ).rejects.toThrow(/no addressable field/);
    expect(r.queries).toHaveLength(0);
  });

  it("reports a missing record as not found", async () => {
    const r = recorder([[]]);
    expect(
      await readWorkflowEntityField(r.exec, ORG, "contract", ID, "total_value"),
    ).toEqual({
      found: false,
      value: null,
    });
  });

  it("matches reminder dates on equality and skips finished records", async () => {
    const r = recorder([[]]);
    await findReminderCandidates(r.exec, ORG, {
      entityType: "task",
      conditionType: "days_before_due",
      conditionField: "due_date",
      conditionValue: 7,
    });
    const q = r.queries[0]!;
    expect(q.sql).toContain('("due_date")::date = current_date + $');
    expect(q.sql).toContain('"assignee_id"::text');
    expect(q.params).toEqual(
      expect.arrayContaining([ORG, 7, "done", "cancelled"]),
    );
  });

  it("refuses a reminder on a field that is not a date", async () => {
    const r = recorder();
    await expect(
      findReminderCandidates(r.exec, ORG, {
        entityType: "risk",
        conditionType: "days_overdue",
        conditionField: "title",
        conditionValue: 1,
      }),
    ).rejects.toThrow(/not a date field/);
    expect(r.queries).toHaveLength(0);
  });

  it("binds a data-quality pattern as a parameter", async () => {
    const r = recorder([[{ checked: 5, violations: 2, sample: [ID] }]]);
    const result = await evaluateDataQualityRule(r.exec, ORG, {
      entityType: "vendor",
      fieldName: "tax_id",
      ruleType: "pattern",
      configuration: { pattern: "^DE[0-9]{9}$'; DROP TABLE vendor; --" },
    });
    expect(result).toEqual({ checked: 5, violations: 2, sample: [ID] });
    const q = r.queries[0]!;
    expect(q.sql).not.toContain("DROP TABLE");
    expect(q.params).toContain("^DE[0-9]{9}$'; DROP TABLE vendor; --");
    expect(q.sql).toContain('FROM "vendor"');
  });

  it("evaluates range and uniqueness rules", async () => {
    const r = recorder([[{ checked: 1, violations: 0, sample: null }], []]);
    expect(
      await evaluateDataQualityRule(r.exec, ORG, {
        entityType: "risk",
        fieldName: "risk_score_residual",
        ruleType: "range",
        configuration: { min: 1, max: 25 },
      }),
    ).toEqual({ checked: 1, violations: 0, sample: [] });
    expect(r.queries[0]?.params).toEqual(expect.arrayContaining([1, 25]));

    await evaluateDataQualityRule(r.exec, ORG, {
      entityType: "contract",
      fieldName: "contract_number",
      ruleType: "unique",
      configuration: {},
    });
    expect(r.queries[1]?.sql).toContain("HAVING count(*) > 1");
  });

  it("refuses a rule type it cannot evaluate", async () => {
    const r = recorder();
    await expect(
      evaluateDataQualityRule(r.exec, ORG, {
        entityType: "risk",
        fieldName: "title",
        ruleType: "custom",
        configuration: {},
      }),
    ).rejects.toThrow(/cannot be evaluated/);
    expect(r.queries).toHaveLength(0);
  });
});
