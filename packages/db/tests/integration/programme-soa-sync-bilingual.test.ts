import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { db } from "../../src/index";
import { seedProgrammeTemplates } from "../../src/seeds/programme-templates";
import { syncSoaEntryToProgramme } from "../../src/programme-soa-sync";

/**
 * [OP-533] The SoA sync projects a Statement of Applicability entry into the
 * organisation's ISO 27001 programme as a subtask of step Y1-M5-01. Like every
 * programme text the subtask carries English in `title` / `description` and
 * German in `title_de` / `description_de` — until OP-533 it wrote German
 * ("Implementierung: …") into the English column.
 *
 * Applicable → subtask created in both languages; a later sync updates it and
 * keeps both; not applicable → subtask skipped with the English fallback note.
 * The step link at Y1-M3-05 is labelled in the organisation's language.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const suffix = Date.now();
let client: postgres.Sql;
let orgId = "";
let catalogId = "";
let entryId = "";
let soaId = "";

beforeAll(async () => {
  client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
  await seedProgrammeTemplates();

  const [org] = await client<{ id: string }[]>`
    INSERT INTO organization (name, type, country)
    VALUES (${`OP533 SoA org ${suffix}`}, 'subsidiary', 'DEU') RETURNING id`;
  orgId = org!.id;

  // An ISO 27001 programme as instantiate.ts creates it.
  const [journey] = await client<{ id: string }[]>`
    INSERT INTO programme_journey
      (org_id, template_id, template_code, template_version, ms_type, name, status)
    SELECT ${orgId}, id, code, version, ms_type, 'OP533 ISMS', 'active'
      FROM programme_template WHERE code = 'iso27001-2022'
    RETURNING id`;
  const journeyId = journey!.id;
  await client`
    INSERT INTO programme_journey_phase
      (org_id, journey_id, template_phase_id, code, sequence, name, name_de, pdca_phase)
    SELECT ${orgId}, ${journeyId}, p.id, p.code, p.sequence, p.name, p.name_de, p.pdca_phase
      FROM programme_template_phase p JOIN programme_template t ON t.id = p.template_id
     WHERE t.code = 'iso27001-2022'`;
  await client`
    INSERT INTO programme_journey_step
      (org_id, journey_id, phase_id, template_step_id, code, sequence, name, name_de)
    SELECT ${orgId}, ${journeyId}, jp.id, s.id, s.code, s.sequence, s.name, s.name_de
      FROM programme_template_step s
      JOIN programme_journey_phase jp
        ON jp.template_phase_id = s.phase_id AND jp.journey_id = ${journeyId}`;

  const [catalog] = await client<{ id: string }[]>`
    INSERT INTO control_catalog (name, source)
    VALUES (${`OP533 Annex A ${suffix}`}, ${`op533-${suffix}`}) RETURNING id`;
  catalogId = catalog!.id;
  const [entry] = await client<{ id: string }[]>`
    INSERT INTO control_catalog_entry
      (catalog_id, code, title_de, title_en, description_de, description_en,
       implementation_de, implementation_en, level)
    VALUES (${catalogId}, 'A.5.1', 'Informationssicherheitsrichtlinien',
            'Policies for information security',
            'Leitlinien festlegen.', 'Define policies.',
            'Leitlinie veröffentlichen.', 'Publish the policy.', 1)
    RETURNING id`;
  entryId = entry!.id;
  const [soa] = await client<{ id: string }[]>`
    INSERT INTO soa_entry (org_id, catalog_entry_id, applicability, implementation)
    VALUES (${orgId}, ${entryId}, 'applicable', 'planned') RETURNING id`;
  soaId = soa!.id;
});

afterAll(async () => {
  await client`SET session_replication_role = 'replica'`;
  if (orgId) {
    await client`DELETE FROM programme_step_link WHERE org_id = ${orgId}`;
    await client`DELETE FROM programme_journey_event WHERE org_id = ${orgId}`;
    await client`DELETE FROM programme_journey_subtask WHERE org_id = ${orgId}`;
    await client`DELETE FROM programme_journey_step WHERE org_id = ${orgId}`;
    await client`DELETE FROM programme_journey_phase WHERE org_id = ${orgId}`;
    await client`DELETE FROM programme_journey WHERE org_id = ${orgId}`;
    await client`DELETE FROM soa_entry WHERE org_id = ${orgId}`;
    await client`DELETE FROM audit_log WHERE org_id = ${orgId}`;
    await client`DELETE FROM organization WHERE id = ${orgId}`;
  }
  if (catalogId) {
    await client`DELETE FROM control_catalog_entry WHERE catalog_id = ${catalogId}`;
    await client`DELETE FROM control_catalog WHERE id = ${catalogId}`;
  }
  await client`SET session_replication_role = 'origin'`;
  await client.end();
  await (
    db as unknown as { $client: { end: () => Promise<void> } }
  ).$client.end();
});

interface SubtaskRow {
  title: string;
  title_de: string | null;
  description: string | null;
  description_de: string | null;
  status: string;
  completion_notes: string | null;
}

async function subtask(): Promise<SubtaskRow | undefined> {
  const [row] = await client<SubtaskRow[]>`
    SELECT title, title_de, description, description_de, status, completion_notes
      FROM programme_journey_subtask
     WHERE org_id = ${orgId} AND metadata->>'soaEntryId' = ${soaId}`;
  return row;
}

describe("SoA sync into the ISO 27001 programme (OP-533)", () => {
  it("creates the subtask in English and German", async () => {
    const result = await syncSoaEntryToProgramme(db, orgId, soaId, null);
    expect(result).toMatchObject({
      subtaskAction: "created",
      linkAction: "created",
    });
    const row = await subtask();
    expect(row).toMatchObject({
      title: "Implementation: A.5.1 Policies for information security",
      title_de: "Umsetzung: A.5.1 Informationssicherheitsrichtlinien",
      status: "pending",
    });
    expect(row!.description).toBe(
      "Define policies.\n\nImplementation: Publish the policy.",
    );
    expect(row!.description_de).toBe(
      "Leitlinien festlegen.\n\nUmsetzung: Leitlinie veröffentlichen.",
    );
    expect(row!.title).not.toMatch(/[äöüß]|Umsetzung|Implementierung/);

    // The step link at Y1-M3-05 is one text: the organisation's language
    // (German by default).
    const [link] = await client<{ target_label: string }[]>`
      SELECT target_label FROM programme_step_link WHERE org_id = ${orgId}`;
    expect(link!.target_label).toBe("A.5.1 Informationssicherheitsrichtlinien");
  });

  it("keeps both languages when a later sync updates the subtask", async () => {
    await client`
      UPDATE soa_entry SET implementation = 'implemented',
             implementation_notes = 'Rolled out in Q3'
       WHERE id = ${soaId}`;
    const result = await syncSoaEntryToProgramme(db, orgId, soaId, null);
    expect(result.subtaskAction).toBe("updated");
    const row = await subtask();
    expect(row).toMatchObject({
      title: "Implementation: A.5.1 Policies for information security",
      title_de: "Umsetzung: A.5.1 Informationssicherheitsrichtlinien",
      status: "completed",
    });
    expect(row!.description).toContain("\n\nNotes: Rolled out in Q3");
    expect(row!.description_de).toContain("\n\nNotizen: Rolled out in Q3");
  });

  it("skips the subtask with the English fallback note when not applicable", async () => {
    await client`
      UPDATE soa_entry SET applicability = 'not_applicable',
             applicability_justification = NULL
       WHERE id = ${soaId}`;
    const result = await syncSoaEntryToProgramme(db, orgId, soaId, null);
    expect(result.subtaskAction).toBe("updated");
    const row = await subtask();
    expect(row!.status).toBe("skipped");
    expect(row!.completion_notes).toBe(
      "SoA: not applicable (no justification recorded)",
    );
    // the texts stay bilingual
    expect(row!.title_de).toBe(
      "Umsetzung: A.5.1 Informationssicherheitsrichtlinien",
    );
  });
});
