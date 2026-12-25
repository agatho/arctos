// [OP-538] Automation conditions on risks named `residual_score`,
// `inherent_score` and `category`, which the risk table does not have, and
// most event payloads are Drizzle rows with camelCase keys. A risk rule
// therefore never matched.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ENTITY_FIELD_MAP } from "../entity-fields";
import { evaluateConditions, readField } from "../condition-evaluator";
import { interpolate } from "../template-interpolator";

const RISK_SCHEMA = readFileSync(
  path.resolve(__dirname, "../../../db/src/schema/risk.ts"),
  "utf8",
);

/** The column names of `pgTable("risk", { … })`. */
function riskColumns(): Set<string> {
  const start = RISK_SCHEMA.indexOf('pgTable(\n  "risk",');
  expect(start).toBeGreaterThan(-1);
  const next = RISK_SCHEMA.indexOf("pgTable(", start + 10);
  const body = RISK_SCHEMA.slice(start, next < 0 ? undefined : next);
  return new Set(
    [...body.matchAll(/^\s*\w+:\s*[\w.]+\(\s*"(\w+)"/gm)].map((m) => m[1]!),
  );
}

describe("risk fields of the condition builder (OP-538)", () => {
  it("offers only columns the risk table has", () => {
    const columns = riskColumns();
    for (const { field } of ENTITY_FIELD_MAP.risk ?? []) {
      expect(columns.has(field), field).toBe(true);
    }
    const fields = (ENTITY_FIELD_MAP.risk ?? []).map((f) => f.field);
    expect(fields).toContain("risk_score_residual");
    expect(fields).toContain("risk_score_inherent");
    expect(fields).not.toContain("residual_score");
    expect(fields).not.toContain("inherent_score");
  });
});

describe("readField (OP-538)", () => {
  it("reads a column name from a camelCase payload, the exact key first", () => {
    expect(readField({ riskScoreResidual: 20 }, "risk_score_residual")).toBe(
      20,
    );
    expect(readField({ risk_score_residual: 7 }, "risk_score_residual")).toBe(
      7,
    );
    expect(
      readField(
        { risk_score_residual: 7, riskScoreResidual: 20 },
        "risk_score_residual",
      ),
    ).toBe(7);
    expect(
      readField({ riskScoreResidual: 20 }, "residual_score"),
    ).toBeUndefined();
    expect(readField({ title: "x" }, "constructor")).toBeUndefined();
  });

  it("lets the built-in appetite rule fire on a risk update payload", () => {
    // The shape PATCH /api/v1/risks/:id emits (a Drizzle row).
    const after = {
      title: "Ransomware",
      riskCategory: "cyber",
      riskScoreResidual: 20,
    };
    const conditions = {
      operator: "AND" as const,
      rules: [
        { field: "risk_score_residual", op: ">" as const, value: 15 },
        { field: "risk_category", op: "=" as const, value: "cyber" },
      ],
    };
    expect(evaluateConditions(conditions, after)).toBe(true);
    expect(
      evaluateConditions(conditions, { ...after, riskScoreResidual: 10 }),
    ).toBe(false);
    expect(
      interpolate(
        "Risk {entity.title} exceeds the appetite (score {entity.risk_score_residual})",
        after,
      ),
    ).toBe("Risk Ransomware exceeds the appetite (score 20)");
  });
});
