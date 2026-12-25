import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";
import { db } from "../../src/index";
import { seedProgrammeTemplates } from "../../src/seeds/programme-templates";

/**
 * [OP-533] The programme templates are bilingual (English in `name` /
 * `title` / `description`, German in the `_de` columns), and so is every
 * programme created from them.
 *
 * 1. The seed creates the templates bilingual, corrects a template whose texts
 *    drifted, and a second run writes nothing — no row, no audit entry.
 * 2. Migration 0535 on the state of an instance from before OP-533: German in
 *    the English columns of the templates and of a programme created from
 *    one, one step name and one subtask title edited by a user. Afterwards the
 *    untouched texts are English with the German in `_de`, the edited ones
 *    are exactly as the user left them, and a second run changes nothing.
 *    Runs in a transaction that is rolled back.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0535_op533_programme_templates_bilingual.sql"),
  "utf8",
);

const TEMPLATE = "iso27001-2022";

let client: postgres.Sql;

beforeAll(() => {
  client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await client.end();
  await (
    db as unknown as { $client: { end: () => Promise<void> } }
  ).$client.end();
});

async function auditCount(sql: Pick<postgres.Sql, "unsafe">): Promise<number> {
  const [row] = await sql.unsafe<{ n: number }[]>(
    "SELECT count(*)::int AS n FROM audit_log",
  );
  return row!.n;
}

/** Rolls back whatever `fn` did. */
async function inRolledBackTransaction(
  fn: (sql: postgres.TransactionSql) => Promise<void>,
): Promise<void> {
  const rollback = new Error("rollback");
  await client
    .begin(async (sql) => {
      await fn(sql);
      throw rollback;
    })
    .catch((err: unknown) => {
      if (err !== rollback) throw err;
    });
}

describe("programme template seed (OP-533)", () => {
  it("creates bilingual templates, corrects drift and is idempotent", async () => {
    await seedProgrammeTemplates();

    const [missing] = await client<{ n: number }[]>`
      SELECT ((SELECT count(*) FROM programme_template WHERE name_de IS NULL)
           + (SELECT count(*) FROM programme_template_phase WHERE name_de IS NULL)
           + (SELECT count(*) FROM programme_template_step WHERE name_de IS NULL)
           + (SELECT count(*) FROM programme_template_subtask WHERE title_de IS NULL))::int
             AS n`;
    expect(missing!.n).toBe(0);
    const [step] = await client<{ name: string; name_de: string }[]>`
      SELECT s.name, s.name_de FROM programme_template_step s
        JOIN programme_template t ON t.id = s.template_id
       WHERE t.code = ${TEMPLATE} AND s.code = 'Y1-M4-01'`;
    expect(step).toEqual({
      name: "Risk treatment plan",
      name_de: "Risikobehandlungsplan",
    });

    // Drift: a German text changed and the fingerprint gone, as on an
    // instance seeded before the current texts.
    await client`
      UPDATE programme_template_step s SET name_de = 'Veraltet'
        FROM programme_template t
       WHERE t.id = s.template_id AND t.code = ${TEMPLATE} AND s.code = 'Y1-M4-01'`;
    await client`
      UPDATE programme_template SET metadata = metadata - 'seedHash'
       WHERE code = ${TEMPLATE}`;
    const corrected = await seedProgrammeTemplates();
    expect(corrected).toMatchObject({
      templatesSeeded: 0,
      templatesCorrected: 1,
      rowsCorrected: 1,
    });
    const [fixed] = await client<{ name_de: string }[]>`
      SELECT s.name_de FROM programme_template_step s
        JOIN programme_template t ON t.id = s.template_id
       WHERE t.code = ${TEMPLATE} AND s.code = 'Y1-M4-01'`;
    expect(fixed!.name_de).toBe("Risikobehandlungsplan");

    const before = await auditCount(client);
    const again = await seedProgrammeTemplates();
    expect(again).toEqual({
      templatesSeeded: 0,
      phasesSeeded: 0,
      stepsSeeded: 0,
      subtasksSeeded: 0,
      templatesCorrected: 0,
      rowsCorrected: 0,
    });
    expect(await auditCount(client)).toBe(before);
  });
});

describe("migration 0535 on an instance from before OP-533", () => {
  it("makes programmes bilingual and keeps what users edited", async () => {
    await seedProgrammeTemplates();

    await inRolledBackTransaction(async (sql) => {
      // The templates as the old seed left them: German in the English
      // columns, nothing in `_de`.
      await sql`
        UPDATE programme_template SET name = name_de, description = description_de,
               name_de = NULL, description_de = NULL WHERE code = ${TEMPLATE}`;
      await sql`
        UPDATE programme_template_phase p
           SET name = p.name_de, description = p.description_de,
               name_de = NULL, description_de = NULL
          FROM programme_template t WHERE t.id = p.template_id AND t.code = ${TEMPLATE}`;
      await sql`
        UPDATE programme_template_step s
           SET name = s.name_de, description = s.description_de,
               name_de = NULL, description_de = NULL
          FROM programme_template t WHERE t.id = s.template_id AND t.code = ${TEMPLATE}`;
      await sql`
        UPDATE programme_template_subtask st
           SET title = st.title_de, description = st.description_de,
               title_de = NULL, description_de = NULL
          FROM programme_template_step s, programme_template t
         WHERE s.id = st.template_step_id AND t.id = s.template_id
           AND t.code = ${TEMPLATE}`;

      // A programme created from it the way instantiate.ts did.
      const [org] = await sql<{ id: string }[]>`
        INSERT INTO organization (name, type, country)
        VALUES ('OP533 migration org', 'subsidiary', 'DEU') RETURNING id`;
      const orgId = org!.id;
      const [journey] = await sql<{ id: string }[]>`
        INSERT INTO programme_journey
          (org_id, template_id, template_code, template_version, ms_type, name)
        SELECT ${orgId}, id, code, version, ms_type, 'OP533 programme'
          FROM programme_template WHERE code = ${TEMPLATE}
        RETURNING id`;
      const journeyId = journey!.id;
      await sql`
        INSERT INTO programme_journey_phase
          (org_id, journey_id, template_phase_id, code, sequence, name, pdca_phase)
        SELECT ${orgId}, ${journeyId}, p.id, p.code, p.sequence, p.name, p.pdca_phase
          FROM programme_template_phase p JOIN programme_template t ON t.id = p.template_id
         WHERE t.code = ${TEMPLATE}`;
      await sql`
        INSERT INTO programme_journey_step
          (org_id, journey_id, phase_id, template_step_id, code, sequence, name, description)
        SELECT ${orgId}, ${journeyId}, jp.id, s.id, s.code, s.sequence, s.name, s.description
          FROM programme_template_step s
          JOIN programme_journey_phase jp
            ON jp.template_phase_id = s.phase_id AND jp.journey_id = ${journeyId}`;
      await sql`
        INSERT INTO programme_journey_subtask
          (org_id, journey_step_id, template_subtask_id, sequence, title, description)
        SELECT ${orgId}, js.id, st.id, st.sequence, st.title, st.description
          FROM programme_template_subtask st
          JOIN programme_journey_step js
            ON js.template_step_id = st.template_step_id AND js.journey_id = ${journeyId}`;

      // A user renamed one step and one subtask.
      await sql`
        UPDATE programme_journey_step SET name = 'Our own risk plan'
         WHERE journey_id = ${journeyId} AND code = 'Y1-M4-01'`;
      const [editedSub] = await sql<{ id: string }[]>`
        UPDATE programme_journey_subtask SET title = 'Our own subtask'
         WHERE id = (SELECT st.id FROM programme_journey_subtask st
                       JOIN programme_journey_step js ON js.id = st.journey_step_id
                      WHERE js.journey_id = ${journeyId} AND js.code = 'S00-CHARTER'
                        AND st.sequence = 1)
        RETURNING id`;

      await sql.unsafe(MIGRATION);

      const [edited] = await sql<
        {
          name: string;
          name_de: string | null;
          description: string;
          description_de: string;
        }[]
      >`
        SELECT name, name_de, description, description_de FROM programme_journey_step
         WHERE journey_id = ${journeyId} AND code = 'Y1-M4-01'`;
      expect(edited!.name).toBe("Our own risk plan");
      expect(edited!.name_de).toBeNull();
      // Its description was untouched and became bilingual.
      expect(edited!.description_de).toBeTruthy();
      expect(edited!.description).not.toBe(edited!.description_de);

      const [sub] = await sql<{ title: string; title_de: string | null }[]>`
        SELECT title, title_de FROM programme_journey_subtask WHERE id = ${editedSub!.id}`;
      expect(sub).toEqual({ title: "Our own subtask", title_de: null });

      // Every other text equals the template's, in both languages.
      const [steps] = await sql<{ total: number; off: number }[]>`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE js.name IS DISTINCT FROM s.name
                                   OR js.name_de IS DISTINCT FROM s.name_de
                                   OR js.description IS DISTINCT FROM s.description
                                   OR js.description_de IS DISTINCT FROM s.description_de)::int AS off
          FROM programme_journey_step js
          JOIN programme_template_step s ON s.id = js.template_step_id
         WHERE js.journey_id = ${journeyId} AND js.code <> 'Y1-M4-01'`;
      expect(steps!.total).toBeGreaterThan(20);
      expect(steps!.off).toBe(0);
      const [subs] = await sql<{ total: number; off: number }[]>`
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE jt.title IS DISTINCT FROM st.title
                                   OR jt.title_de IS DISTINCT FROM st.title_de
                                   OR jt.description IS DISTINCT FROM st.description
                                   OR jt.description_de IS DISTINCT FROM st.description_de)::int AS off
          FROM programme_journey_subtask jt
          JOIN programme_template_subtask st ON st.id = jt.template_subtask_id
          JOIN programme_journey_step js ON js.id = jt.journey_step_id
         WHERE js.journey_id = ${journeyId} AND jt.id <> ${editedSub!.id}`;
      expect(subs!.total).toBeGreaterThan(50);
      expect(subs!.off).toBe(0);
      const [phases] = await sql<{ off: number }[]>`
        SELECT count(*) FILTER (WHERE jp.name IS DISTINCT FROM p.name
                                   OR jp.name_de IS DISTINCT FROM p.name_de)::int AS off
          FROM programme_journey_phase jp
          JOIN programme_template_phase p ON p.id = jp.template_phase_id
         WHERE jp.journey_id = ${journeyId}`;
      expect(phases!.off).toBe(0);

      // ... and the template is English again, with the German alongside.
      const [step] = await sql<{ name: string; name_de: string }[]>`
        SELECT s.name, s.name_de FROM programme_template_step s
          JOIN programme_template t ON t.id = s.template_id
         WHERE t.code = ${TEMPLATE} AND s.code = 'Y1-M4-01'`;
      expect(step).toEqual({
        name: "Risk treatment plan",
        name_de: "Risikobehandlungsplan",
      });

      // A second run changes nothing.
      const before = await auditCount(sql);
      const snapshot = await sql`
        SELECT md5(string_agg(name || coalesce(name_de, '~') || coalesce(description, '~')
                              || coalesce(description_de, '~'), '|' ORDER BY id)) AS h
          FROM programme_journey_step WHERE journey_id = ${journeyId}`;
      await sql.unsafe(MIGRATION);
      expect(await auditCount(sql)).toBe(before);
      expect(
        await sql`
        SELECT md5(string_agg(name || coalesce(name_de, '~') || coalesce(description, '~')
                              || coalesce(description_de, '~'), '|' ORDER BY id)) AS h
          FROM programme_journey_step WHERE journey_id = ${journeyId}`,
      ).toEqual(snapshot);
    });
  });
});
