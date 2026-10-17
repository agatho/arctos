import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { currentControlMaturity } from "../../src/current-control-maturity";

/**
 * [OP-345] control_maturity holds one row per control AND assessment run.
 * Every reader of "the" maturity of a control has to see the newest row only;
 * summing the table mixed every run an organisation ever did. These tests run
 * the real helper against a real database, inside a transaction that is
 * rolled back, so nothing is left behind.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1 });
});

afterAll(async () => {
  await client.end();
});

/**
 * Runs `fn` inside a transaction that is always rolled back. The client has a
 * single connection, so a plain BEGIN/ROLLBACK covers every query -- the raw
 * inserts and the Drizzle reads alike. (Drizzle cannot bind to a postgres.js
 * TransactionSql, which is why `client.begin()` is not used.)
 */
async function inRolledBackTx(fn: (tx: postgres.Sql) => Promise<void>) {
  await client.unsafe("BEGIN");
  try {
    await fn(client);
  } finally {
    await client.unsafe("ROLLBACK");
  }
}

/** Seeds one organisation with two controls and two assessment runs. */
async function seed(tx: postgres.Sql) {
  const [org] = await tx`
    INSERT INTO organization (name) VALUES ('OP-345 test organisation') RETURNING id`;
  const orgId = org!.id as string;
  const [a] = await tx`
    INSERT INTO control (org_id, title, control_type)
    VALUES (${orgId}, 'Control A', 'preventive') RETURNING id`;
  const [b] = await tx`
    INSERT INTO control (org_id, title, control_type)
    VALUES (${orgId}, 'Control B', 'detective') RETURNING id`;
  const [run1] = await tx`
    INSERT INTO assessment_run (org_id, name) VALUES (${orgId}, 'Run 2025') RETURNING id`;
  const [run2] = await tx`
    INSERT INTO assessment_run (org_id, name) VALUES (${orgId}, 'Run 2026') RETURNING id`;
  return {
    orgId,
    controlA: a!.id as string,
    controlB: b!.id as string,
    run1: run1!.id as string,
    run2: run2!.id as string,
  };
}

async function readCurrent(tx: postgres.Sql, orgId: string) {
  const cm = currentControlMaturity(orgId);
  return drizzle(tx)
    .select({
      controlId: cm.controlId,
      current: cm.currentMaturity,
      target: cm.targetMaturity,
      runId: cm.assessmentRunId,
    })
    .from(cm);
}

describe("currentControlMaturity (OP-345)", () => {
  it("returns exactly one row per control, the newest assessment", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx);
      await tx`
        INSERT INTO control_maturity
          (org_id, control_id, assessment_run_id, current_maturity, target_maturity, assessed_at)
        VALUES
          (${s.orgId}, ${s.controlA}, ${s.run1}, 2, 4, '2025-11-20T10:00:00Z'),
          (${s.orgId}, ${s.controlA}, ${s.run2}, 4, 4, '2026-09-15T10:00:00Z'),
          (${s.orgId}, ${s.controlB}, ${s.run1}, 3, 4, '2025-11-20T10:00:00Z')`;

      const rows = await readCurrent(tx, s.orgId);
      expect(rows).toHaveLength(2);
      const a = rows.find((r) => r.controlId === s.controlA);
      const b = rows.find((r) => r.controlId === s.controlB);
      // A was reassessed in 2026: the 2026 value, not the 2025 one.
      expect(a).toMatchObject({ current: 4, runId: s.run2 });
      // B was not reassessed: its last known value still counts.
      expect(b).toMatchObject({ current: 3, runId: s.run1 });
    });
  });

  it("gives the score a direct sum would have got wrong", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx);
      await tx`
        INSERT INTO control_maturity
          (org_id, control_id, assessment_run_id, current_maturity, target_maturity, assessed_at)
        VALUES
          (${s.orgId}, ${s.controlA}, ${s.run1}, 1, 4, '2025-11-20T10:00:00Z'),
          (${s.orgId}, ${s.controlA}, ${s.run2}, 4, 4, '2026-09-15T10:00:00Z')`;

      const [direct] = await tx`
        SELECT sum(current_maturity)::int AS c, sum(target_maturity)::int AS t
        FROM control_maturity WHERE org_id = ${s.orgId}`;
      const cm = currentControlMaturity(s.orgId);
      const [current] = await drizzle(tx)
        .select({
          c: sql<number>`sum(${cm.currentMaturity})::int`,
          t: sql<number>`sum(${cm.targetMaturity})::int`,
        })
        .from(cm);

      // The old way: (1 + 4) / (4 + 4) = 62.5 %, a control counted twice.
      expect(direct).toMatchObject({ c: 5, t: 8 });
      // The current way: the one control at its newest value, 100 %.
      expect(current).toMatchObject({ c: 4, t: 4 });
    });
  });

  it("breaks a tie on the assessment date by the newer row", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx);
      // Same assessed_at -- e.g. two runs evaluated on one day. created_at is
      // set explicitly: inside one transaction now() is the same instant.
      await tx`
        INSERT INTO control_maturity
          (org_id, control_id, assessment_run_id, current_maturity, target_maturity, assessed_at, created_at)
        VALUES
          (${s.orgId}, ${s.controlA}, ${s.run1}, 2, 4, '2026-03-01T10:00:00Z', '2026-03-01T10:00:00Z'),
          (${s.orgId}, ${s.controlA}, ${s.run2}, 3, 4, '2026-03-01T10:00:00Z', '2026-03-01T11:00:00Z')`;

      const rows = await readCurrent(tx, s.orgId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ current: 3, runId: s.run2 });
    });
  });

  it("only sees the organisation it was asked for", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx);
      const other = await seed(tx);
      await tx`
        INSERT INTO control_maturity
          (org_id, control_id, assessment_run_id, current_maturity, target_maturity, assessed_at)
        VALUES
          (${s.orgId}, ${s.controlA}, ${s.run1}, 2, 4, '2026-01-10T10:00:00Z'),
          (${other.orgId}, ${other.controlA}, ${other.run1}, 5, 5, '2026-01-10T10:00:00Z')`;

      const rows = await readCurrent(tx, s.orgId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.controlId).toBe(s.controlA);
    });
  });
});
