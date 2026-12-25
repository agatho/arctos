import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-538] Automation rules on risks named `residual_score`,
 * `inherent_score` and `category`, which risk does not have. Migration 0542
 * rewrites stored rules and templates whose trigger is a risk; rules of other
 * entity types stay as they are, and a second run changes nothing.
 *
 * The integration database is migrated but not seeded. The case runs in a
 * transaction that is rolled back; the migration is replayed inside it.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0542_op538_automation_risk_fields.sql"),
  "utf8",
);

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await client.end();
});

function one<T>(rows: readonly T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`${what}: no row`);
  return row;
}

describe("0542: automation rules on risks name real columns (OP-538)", () => {
  it("left no built-in template on residual_score after migrating", async () => {
    const rows = await client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM automation_rule_template
       WHERE trigger_config->>'entityType' = 'risk'
         AND (conditions::text ~ '\\mresidual_score\\M'
              OR actions::text ~ '\\mresidual_score\\M'
              OR trigger_config::text ~ '\\mresidual_score\\M')`;
    expect(one(rows, "count").n).toBe(0);
  });

  it("rewrites risk rules once and leaves other entity types alone", async () => {
    await client.unsafe("BEGIN");
    try {
      const org = one(
        await client<{ id: string }[]>`
          INSERT INTO organization (name, type, country, is_eu, is_data_controller)
          VALUES (${`op538-${Date.now()}`}, 'subsidiary', 'DE', true, true)
          RETURNING id`,
        "org",
      ).id;
      await client`SELECT set_config('app.current_org_id', ${org}, true)`;
      const insertRule = (entityType: string) =>
        client<{ id: string }[]>`
          INSERT INTO automation_rule (org_id, name, trigger_type, trigger_config, conditions, actions)
          VALUES (${org}, ${`rule ${entityType}`}, 'entity_change',
            ${client.json({ entityType, events: ["updated"], field: "residual_score" })},
            ${client.json({
              operator: "AND",
              rules: [
                { field: "residual_score", op: ">", value: 15 },
                { field: "category", op: "=", value: "cyber" },
                { field: "max_residual_score", op: ">", value: 1 },
              ],
            })},
            ${client.json([
              {
                type: "escalate",
                config: {
                  message:
                    "{entity.title}: {entity.residual_score} / {entity.inherent_score} ({entity.category})",
                },
              },
            ])})
          RETURNING id`;
      const riskRule = one(await insertRule("risk"), "risk rule").id;
      const controlRule = one(await insertRule("control"), "control rule").id;
      await client`SELECT set_config('app.current_org_id', '', true)`;

      await client.unsafe(MIGRATION);

      const read = async (id: string) =>
        one(
          await client<
            { trigger: string; conditions: string; actions: string }[]
          >`SELECT trigger_config::text AS trigger, conditions::text AS conditions,
                   actions::text AS actions
              FROM automation_rule WHERE id = ${id}`,
          "rule",
        );
      const risk = await read(riskRule);
      expect(risk.trigger).toContain('"field": "risk_score_residual"');
      expect(risk.conditions).toContain('"field": "risk_score_residual"');
      expect(risk.conditions).toContain('"field": "risk_category"');
      // Another word that merely contains the name is not touched.
      expect(risk.conditions).toContain('"field": "max_residual_score"');
      expect(risk.actions).toContain(
        "{entity.title}: {entity.risk_score_residual} / {entity.risk_score_inherent} ({entity.risk_category})",
      );

      const control = await read(controlRule);
      expect(control.conditions).toContain('"field": "residual_score"');

      // Second run: nothing changes.
      await client.unsafe(MIGRATION);
      expect(await read(riskRule)).toEqual(risk);
    } finally {
      await client.unsafe("ROLLBACK");
    }
  });
});
