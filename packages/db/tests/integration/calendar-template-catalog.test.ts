import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-500] The compliance calendar templates (migration 0104) inserted their
 * catalog with the source/version pair of the KRI templates (0103), so on a
 * fresh install the catalog insert was skipped and no template existed. Their
 * texts were German, transliterated, in the English columns. Migration 0519
 * gives the catalog its own source, writes bilingual texts, and repairs every
 * state an existing instance can be in:
 *   - 0104 skipped (fresh install and every instance migrated after WP1);
 *   - 0104 won the pair because 0103 had failed — catalog under the KRI
 *     source, with or without its entries, KRI catalog missing;
 *   - calendar entries filed under the KRI catalog.
 *
 * The integration database is migrated (0519 included). Each case rebuilds
 * the broken state inside a transaction that is rolled back.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const DRIZZLE = join(__dirname, "../../drizzle");
const MIGRATION_0104 = readFileSync(
  join(DRIZZLE, "0104_default_compliance_calendar_templates.sql"),
  "utf8",
);
const MIGRATION_0519 = readFileSync(
  join(DRIZZLE, "0519_op500_calendar_template_catalog.sql"),
  "utf8",
);

// [OP-527] 0532 runs after 0519 on every instance and corrects the KRI
// catalog's English description; a repaired instance is only equal to a
// fresh one once both have run.
const MIGRATION_0532 = readFileSync(
  join(DRIZZLE, "0532_op527_catalog_names_de.sql"),
  "utf8",
);
const REPAIR = `${MIGRATION_0519}\n${MIGRATION_0532}`;

const KRI = "c1030000-0000-0000-0000-000000000000";
const CALENDAR = "c1040000-0000-0000-0000-000000000000";

const CODES = [
  "BCP_EXERCISE",
  "BIA_REVIEW",
  "CSRD_DATA_COLLECTION",
  "DPIA_REVIEW",
  "GDPR_BREACH_REGISTER_REVIEW",
  "INTERNAL_AUDIT_PLAN_REVIEW",
  "MGMT_REVIEW_Q1",
  "MGMT_REVIEW_Q3",
  "NIS2_REPORT_Q",
  "PENTEST_ANNUAL",
  "RISK_APPETITE_REVIEW",
  "SECURITY_AWARENESS_TRAINING",
  "SOA_REVIEW",
  "VENDOR_REVIEW_CRITICAL",
  "VULN_SCAN_MONTHLY",
];

/** Transliterated German words that 0104 wrote. */
const TRANSLITERATED =
  /(^|[^\p{L}])(\p{L}*(jaehr|aend|aet|oeff|uebung|ueber|schaetz|fuehr|behoerd|zustaend|eintraeg|abschlue|bestaet)\p{L}*|fuer|massnahmen)([^\p{L}]|$)/iu;

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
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

interface Entry {
  code: string;
  name: string;
  name_de: string | null;
  description: string | null;
  description_de: string | null;
  level: number;
  sort_order: number;
  status: string;
  metadata: Record<string, unknown>;
}

async function calendarEntries(tx: postgres.Sql): Promise<Entry[]> {
  return tx<Entry[]>`
    SELECT code, name, name_de, description, description_de, level,
           sort_order, status, metadata
    FROM catalog_entry WHERE catalog_id = ${CALENDAR} ORDER BY code`;
}

async function catalogRow(tx: postgres.Sql, id: string) {
  const rows = await tx`
    SELECT name, description, catalog_type, scope, source, version,
           is_active, target_modules
    FROM catalog WHERE id = ${id}`;
  return rows[0];
}

async function kriEntries(tx: postgres.Sql) {
  return tx`
    SELECT id, code, name, name_de, description, description_de, level,
           sort_order, status, metadata
    FROM catalog_entry WHERE catalog_id = ${KRI} ORDER BY code`;
}

async function auditCount(tx: postgres.Sql): Promise<number> {
  const [row] = await tx<{ n: number }[]>`
    SELECT count(*)::int AS n FROM audit_log`;
  return row!.n;
}

async function snapshot(tx: postgres.Sql) {
  return {
    calendar: await catalogRow(tx, CALENDAR),
    entries: await calendarEntries(tx),
    kri: await catalogRow(tx, KRI),
    kriEntries: await kriEntries(tx),
  };
}

/** The state 0103 + 0104 leave behind when 0104 wins the source/version pair:
 *  the KRI catalog is absent, 0104 runs in full. */
async function stateCalendarWonThePair(tx: postgres.Sql) {
  await tx`DELETE FROM catalog WHERE id IN (${KRI}, ${CALENDAR})`;
  await tx.unsafe(MIGRATION_0104);
  const [cat] = await tx`
    SELECT source, version FROM catalog WHERE id = ${CALENDAR}`;
  expect(cat).toEqual({ source: "arctos_default", version: "1.0" });
  expect(await calendarEntries(tx)).toHaveLength(15);
}

describe("compliance calendar template catalog (OP-500)", () => {
  it("the transliteration pattern finds 0104's words and leaves correct German alone", () => {
    for (const bad of [
      "Jaehrlicher Penetration-Test",
      "Vierteljaehrliches Review",
      "Korrektur-Massnahmen",
      "Datenschutz-Folgenabschaetzungen",
      "oeffentlich exponierten Systeme",
      "Geschaeftsfuehrung",
      "BCP-Uebung",
      "zustaendige Behoerde",
    ]) {
      expect(TRANSLITERATED.test(bad), bad).toBe(true);
    }
    for (const ok of [
      "Jährlicher Penetrationstest",
      "Korrekturmaßnahmen",
      "Datenschutz-Folgenabschätzungen",
      "Prozesse und Steuerung",
      "aktuelle Bedrohungsquellen",
    ]) {
      expect(TRANSLITERATED.test(ok), ok).toBe(false);
    }
  });

  it("a migrated database holds the catalog under its own source with 15 bilingual templates", async () => {
    const [cat] = await client`
      SELECT id, catalog_type, scope, source, version, is_active, target_modules
      FROM catalog WHERE id = ${CALENDAR}`;
    expect(cat).toEqual({
      id: CALENDAR,
      catalog_type: "reference",
      scope: "platform",
      source: "arctos_default_calendar",
      version: "1.0",
      is_active: true,
      target_modules: ["erm", "isms", "dpms", "bcms", "audit", "tprm", "esg"],
    });
    // The KRI catalog keeps its pair.
    const pair = await client`
      SELECT id FROM catalog WHERE source = 'arctos_default' AND version = '1.0'`;
    expect(pair).toEqual([{ id: KRI }]);
    expect(await kriEntries(client)).toHaveLength(10);

    const entries = await calendarEntries(client);
    expect(entries.map((e) => e.code)).toEqual(CODES);
    for (const e of entries) {
      const where = e.code;
      expect(e.name_de?.trim(), where).toBeTruthy();
      expect(e.description?.trim(), where).toBeTruthy();
      expect(e.description_de?.trim(), where).toBeTruthy();
      expect(e.name_de, where).not.toBe(e.name);
      expect(e.description_de, where).not.toBe(e.description);
      expect(`${e.name} ${e.description}`, where).not.toMatch(/[äöüÄÖÜß]/);
      expect(`${e.name} ${e.description}`, where).not.toMatch(TRANSLITERATED);
      expect(`${e.name_de} ${e.description_de}`, where).not.toMatch(
        TRANSLITERATED,
      );
      expect(e.status, where).toBe("active");
      expect(e.metadata, where).toMatchObject({
        event_type: expect.stringMatching(
          /^(review|deadline|training|workshop)$/,
        ),
        recurrence: expect.stringMatching(/^(annually|quarterly|monthly)$/),
        module_scope: expect.stringMatching(/^[a-z]+$/),
      });
      expect(Array.isArray(e.metadata.framework_refs), where).toBe(true);
    }
    // The description states the cadence the metadata schedules.
    const cadence = {
      annually: /annual|per year|of the year/i,
      quarterly: /quarterly/i,
      monthly: /monthly/i,
    };
    for (const e of entries) {
      const recurrence = e.metadata.recurrence as keyof typeof cadence;
      expect(`${e.name} ${e.description}`, e.code).toMatch(cadence[recurrence]);
    }
    expect(entries.find((e) => e.code === "PENTEST_ANNUAL")?.name_de).toBe(
      "Jährlicher Penetrationstest",
    );
  });

  it("repairs an instance where 0104 was skipped", async () => {
    await inRolledBackTx(async (tx) => {
      const fixed = await snapshot(tx);
      await tx`DELETE FROM catalog WHERE id = ${CALENDAR}`;
      expect(await calendarEntries(tx)).toEqual([]);

      await tx.unsafe(REPAIR);
      expect(await snapshot(tx)).toEqual(fixed);
    });
  });

  it("repairs an instance where 0104 took the KRI pair, keeps the ids, restores the KRI catalog", async () => {
    await inRolledBackTx(async (tx) => {
      const fixed = await snapshot(tx);
      await stateCalendarWonThePair(tx);
      const ids = await tx`
        SELECT id, code FROM catalog_entry WHERE catalog_id = ${CALENDAR} ORDER BY code`;

      await tx.unsafe(REPAIR);
      expect(await snapshot(tx)).toEqual(fixed);
      expect(
        await tx`SELECT id, code FROM catalog_entry WHERE catalog_id = ${CALENDAR} ORDER BY code`,
      ).toEqual(ids);
    });
  });

  it("repairs an instance where 0104's catalog exists without entries", async () => {
    await inRolledBackTx(async (tx) => {
      const fixed = await snapshot(tx);
      await stateCalendarWonThePair(tx);
      await tx`DELETE FROM catalog_entry WHERE catalog_id = ${CALENDAR}`;

      await tx.unsafe(REPAIR);
      expect(await snapshot(tx)).toEqual(fixed);
    });
  });

  it("moves calendar entries filed under the KRI catalog, and drops duplicates", async () => {
    await inRolledBackTx(async (tx) => {
      const fixed = await snapshot(tx);
      const toKri = MIGRATION_0104.replaceAll(CALENDAR, KRI);

      // Calendar catalog missing, its entries under the KRI catalog.
      await tx`DELETE FROM catalog WHERE id = ${CALENDAR}`;
      await tx.unsafe(toKri);
      expect(await kriEntries(tx)).toHaveLength(25);
      await tx.unsafe(REPAIR);
      expect(await snapshot(tx)).toEqual(fixed);

      // Calendar catalog complete, the same codes again under the KRI catalog.
      await tx.unsafe(toKri);
      expect(await kriEntries(tx)).toHaveLength(25);
      await tx.unsafe(REPAIR);
      expect(await snapshot(tx)).toEqual(fixed);
    });
  });

  it("is idempotent: a second run changes nothing and writes no audit rows", async () => {
    await inRolledBackTx(async (tx) => {
      await stateCalendarWonThePair(tx);
      await tx.unsafe(REPAIR);
      const once = await snapshot(tx);
      const [stamps] = await tx`
        SELECT array_agg(updated_at ORDER BY id) AS t FROM catalog
        WHERE id IN (${KRI}, ${CALENDAR})`;
      const audit = await auditCount(tx);

      await tx.unsafe(REPAIR);
      expect(await snapshot(tx)).toEqual(once);
      expect(await auditCount(tx)).toBe(audit);
      const [stampsAfter] = await tx`
        SELECT array_agg(updated_at ORDER BY id) AS t FROM catalog
        WHERE id IN (${KRI}, ${CALENDAR})`;
      expect(stampsAfter).toEqual(stamps);
    });
  });
});
