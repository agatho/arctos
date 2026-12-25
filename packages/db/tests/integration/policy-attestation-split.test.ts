import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-487] Migration 0513 turns every policy attestation campaign into one
 * policy distribution per document, carrying target group, deadline,
 * reminder days, status and every answer, keeps the campaign for the
 * record and forbids new policy campaigns.
 *
 * On a fresh test database there is nothing to convert when the migration
 * runs, so this test recreates the situation inside a rolled-back
 * transaction — the constraint the migration adds is dropped, a policy
 * campaign of the old kind is written — and re-runs the migration's
 * conversion block (read from the migration file itself, so the test and
 * the migration cannot drift apart).
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0513_op487_policy_attestation_split.sql"),
  "utf8",
);
const CONVERSION = MIGRATION.slice(
  MIGRATION.indexOf("DO $$"),
  MIGRATION.indexOf("END $$;") + "END $$;".length,
);

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1 });
});

afterAll(async () => {
  await client.end();
});

async function inRolledBackTx(fn: (tx: postgres.Sql) => Promise<void>) {
  await client.unsafe("BEGIN");
  try {
    await fn(client);
  } finally {
    await client.unsafe("ROLLBACK");
  }
}

async function seed(tx: postgres.Sql, dueDate: string) {
  const [org] = await tx`
    INSERT INTO organization (name) VALUES ('OP-487 test organisation') RETURNING id`;
  const orgId = org!.id as string;
  const users: string[] = [];
  for (const n of [1, 2, 3]) {
    const [u] = await tx`
      INSERT INTO "user" (email, name, password_hash)
      VALUES (${`op487-${n}-${Date.now()}@example.test`}, ${`User ${n}`}, 'x')
      RETURNING id`;
    users.push(u!.id as string);
  }
  const [docA] = await tx`
    INSERT INTO document (org_id, title, category, current_version)
    VALUES (${orgId}, 'Information security policy', 'policy', 3) RETURNING id`;
  const [docB] = await tx`
    INSERT INTO document (org_id, title, category)
    VALUES (${orgId}, 'Acceptable use policy', 'policy') RETURNING id`;
  await tx.unsafe(
    "ALTER TABLE attestation_campaign DROP CONSTRAINT attestation_campaign_no_policy_type",
  );
  const [campaign] = await tx`
    INSERT INTO attestation_campaign
      (org_id, name, campaign_type, target_role, target_users, policy_ids,
       due_date, status, started_at, created_by, reminder_days)
    VALUES (${orgId}, 'Policy acknowledgement 2026', 'policy', 'risk_manager',
            ${`{${users.join(",")}}`}::uuid[],
            ${`{${docA!.id},${docB!.id}}`}::uuid[],
            ${dueDate}::date, 'active', now(), ${users[0]!}, '{5,2}')
    RETURNING id`;
  const answers: Array<[number, string, string, string | null]> = [
    [0, docA!.id, "acknowledged", "2026-10-20T10:00:00Z"],
    [0, docB!.id, "acknowledged", "2026-10-20T10:05:00Z"],
    [1, docA!.id, "declined", "2026-10-21T09:00:00Z"],
    [1, docB!.id, "pending", null],
    [2, docA!.id, "expired", null],
  ];
  for (const [u, doc, response, at] of answers) {
    await tx`
      INSERT INTO attestation_response
        (campaign_id, user_id, policy_id, response, attested_at)
      VALUES (${campaign!.id}, ${users[u]!}, ${doc}, ${response},
              ${at}::timestamptz)`;
  }
  return {
    orgId,
    users,
    docA: docA!.id as string,
    docB: docB!.id as string,
    campaignId: campaign!.id as string,
  };
}

describe("migration 0513 (OP-487)", () => {
  it("converts a policy campaign into one distribution per document", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx, "2999-12-31");
      await tx.unsafe(CONVERSION);

      const dists = await tx`
        SELECT id, document_id, document_version, title, status,
               target_scope::text AS scope, reminder_days_before::text AS days,
               to_char(deadline AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') AS deadline
          FROM policy_distribution WHERE org_id = ${s.orgId}
         ORDER BY title`;
      expect(dists.map((d) => d.title)).toEqual([
        "Acceptable use policy",
        "Information security policy",
      ]);
      const isp = dists.find((d) => d.document_id === s.docA)!;
      expect(isp).toMatchObject({
        document_version: 3,
        status: "active",
        deadline: "2999-12-31 23:59",
      });
      expect(JSON.parse(isp.days as string)).toEqual([5, 2]);
      expect(JSON.parse(isp.scope as string)).toMatchObject({
        roles: ["risk_manager"],
        userIds: s.users,
        allUsers: false,
      });

      const acks = await tx`
        SELECT user_id, status, acknowledged_at IS NOT NULL AS has_time
          FROM policy_acknowledgment WHERE distribution_id = ${isp.id}
         ORDER BY status, user_id`;
      const byUser = new Map(acks.map((a) => [a.user_id, a]));
      expect(byUser.get(s.users[0])).toMatchObject({
        status: "acknowledged",
        has_time: true,
      });
      // Declined and expired answers: the policy must still be acknowledged.
      expect(byUser.get(s.users[1])!.status).toBe("overdue");
      expect(byUser.get(s.users[2])!.status).toBe("overdue");

      const aup = dists.find((d) => d.document_id === s.docB)!;
      const aupAcks = await tx`
        SELECT user_id, status FROM policy_acknowledgment
         WHERE distribution_id = ${aup.id}`;
      expect(
        new Map(aupAcks.map((a) => [a.user_id, a.status])).get(s.users[1]),
      ).toBe("pending");

      const [campaign] = await tx`
        SELECT converted_to_distribution_at IS NOT NULL AS converted, status
          FROM attestation_campaign WHERE id = ${s.campaignId}`;
      expect(campaign).toMatchObject({ converted: true, status: "active" });
    });
  });

  it("marks open answers of a campaign past its due date as overdue", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx, "2020-01-31");
      await tx.unsafe(CONVERSION);
      const rows = await tx`
        SELECT a.status FROM policy_acknowledgment a
          JOIN policy_distribution d ON d.id = a.distribution_id
         WHERE d.org_id = ${s.orgId} AND d.document_id = ${s.docB}
           AND a.user_id = ${s.users[1]!}`;
      expect(rows[0]!.status).toBe("overdue");
    });
  });

  it("converts each campaign once", async () => {
    await inRolledBackTx(async (tx) => {
      const s = await seed(tx, "2999-12-31");
      await tx.unsafe(CONVERSION);
      await tx.unsafe(CONVERSION);
      const [n] = await tx`
        SELECT count(*)::int AS n FROM policy_distribution WHERE org_id = ${s.orgId}`;
      expect(n!.n).toBe(2);
    });
  });

  it("refuses a new policy campaign", async () => {
    await inRolledBackTx(async (tx) => {
      const [org] = await tx`
        INSERT INTO organization (name) VALUES ('OP-487 refusal') RETURNING id`;
      await tx.unsafe("SAVEPOINT before_insert");
      await expect(
        tx`INSERT INTO attestation_campaign (org_id, name, campaign_type, due_date)
           VALUES (${org!.id}, 'x', 'policy', '2999-12-31')`,
      ).rejects.toThrow(/attestation_campaign_no_policy_type/);
      await tx.unsafe("ROLLBACK TO SAVEPOINT before_insert");
      const [def] = await tx`
        SELECT column_default FROM information_schema.columns
         WHERE table_name = 'attestation_campaign' AND column_name = 'campaign_type'`;
      expect(def!.column_default).toContain("access_review");
    });
  });
});
