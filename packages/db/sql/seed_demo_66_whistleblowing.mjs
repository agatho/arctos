// Demo data for the whistleblowing module (OP-317): four reports with their
// cases, the mailbox conversation, two investigations, a protection case and
// an ombudsperson assignment.
//
// Why this seed is a script and not a .sql file: the report text, the
// reporter's contact address, the messages and the resolution are stored
// AES-256-GCM encrypted under WB_ENCRYPTION_KEY (packages/shared/src/
// wb-crypto.ts). A ciphertext is only readable by the installation whose key
// made it, so it cannot be shipped in a file. This script encrypts with the
// key of the installation it runs on and prints plain SQL:
//
//   node seed_demo_66_whistleblowing.mjs | psql ...
//
// It has no dependencies beyond Node itself, because the container image
// carries Node and psql and nothing else a seed could use. Without a valid
// key it prints a comment and exits 0: such an installation refuses reports
// as well, and demo cases nobody can decrypt would be worse than none.
//
// The ciphertext format is the "v2" format of wb-crypto.ts without AAD, which
// is what the application writes today (lib/whistleblowing-intake.ts and the
// case routes call encrypt() with one argument).
// packages/db/tests/unit/seed-whistleblowing.test.ts decrypts this script's
// output with the application's own decrypt(), so the two cannot drift apart
// unnoticed.
//
// Access: the module opens only for the roles whistleblowing_officer and
// ombudsperson -- deliberately not for admin (HinSchG sections 8, 16). So
// that a tester sees the cases at all, this seed grants admin@arctos.dev the
// whistleblowing_officer role IN THE DEMO ORGANISATION ONLY (decided by the
// project owner on 2026-12-24). The compliance persona receives the same
// role as the cases' handler, and a no-login persona is the ombudsperson.
//
// NOT seeded: wb_anonymous_mailbox. Its token is the reporter's credential;
// a seeded row would ship a usable one. The seeded reports therefore have no
// mailbox, and their report tokens are random and printed nowhere.
//
// Idempotent: fixed ids, ON CONFLICT DO NOTHING. A second run encrypts again
// and the database keeps the first ciphertext.

import { createCipheriv, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

const ORG = "ccc4cc1c-4b09-499c-8420-ebd8da655cd7";
const OFFICER = "d4e5f6a7-b8c9-0123-def0-456789abcdef"; // compliance persona
const OMBUD = "66000000-0000-4000-8000-000000000001";
const id = (n) => `66000000-0000-4000-8000-0000000000${n}`;

/** A valid key as a Buffer, or null. */
export function wbSeedKey(env = process.env) {
  const hex = (env.WB_ENCRYPTION_KEY ?? "").trim();
  return /^[0-9a-fA-F]{64}$/.test(hex) ? Buffer.from(hex, "hex") : null;
}

/** wb-crypto.ts `encrypt(text)`: v2, key id, empty AAD part, payload. */
function encrypt(text, key, keyId) {
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = cipher.update(text, "utf8", "hex") + cipher.final("hex");
  const tag = cipher.getAuthTag().toString("hex");
  const payload = Buffer.from(`${iv.toString("hex")}:${tag}:${ct}`).toString(
    "base64",
  );
  return `v2:${keyId}::${payload}`;
}

const q = (s) => (s === null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);
/** A point in time, `days` before now and `plus` days after that. */
const at = (days, plus = 0) =>
  `(now() - interval '${days} days' + interval '${plus} days')`;

// age: days since the report came in.
export const REPORTS = [
  {
    n: "11",
    age: 1,
    category: "corruption",
    channel: "web_form",
    description:
      "Ein Mitarbeiter im Einkauf hat nach meiner Beobachtung wiederholt Einladungen eines Lieferanten zu Wochenendreisen angenommen. Kurz darauf wurde der Rahmenvertrag mit diesem Lieferanten ohne erneute Ausschreibung verlängert.",
    contactEmail: null,
  },
  {
    n: "12",
    age: 24,
    category: "fraud",
    channel: "web_form",
    description:
      "In der Niederlassung Süd werden seit mehreren Monaten Reisekostenabrechnungen eingereicht, zu denen keine Dienstreisen stattgefunden haben. Die Belege stammen immer vom selben Hotel und tragen fortlaufende Rechnungsnummern.",
    contactEmail: "hinweis-2231@example.org",
  },
  {
    n: "13",
    age: 75,
    category: "health_safety",
    channel: "telephone",
    description:
      "Telefonische Meldung: In Halle 3 wird die Absauganlage an der Lackierstraße regelmäßig abgeschaltet, um die Taktzeit zu halten. Mehrere Beschäftigte klagen über Kopfschmerzen und Reizungen der Atemwege.",
    contactEmail: null,
  },
  {
    n: "14",
    age: 150,
    category: "discrimination",
    channel: "web_form",
    description:
      "Bei der Besetzung der Teamleitung im Kundenservice sollen Bewerberinnen in Teilzeit von vornherein nicht berücksichtigt worden sein. Das wurde in einer Teamrunde so gesagt.",
    contactEmail: null,
  },
];

export const CASES = [
  {
    n: "21",
    report: "11",
    suffix: "D01",
    status: "received",
    priority: "medium",
  },
  {
    n: "22",
    report: "12",
    suffix: "D02",
    status: "investigating",
    priority: "high",
    assigned: true,
    acknowledgedAfter: 3,
  },
  {
    n: "23",
    report: "13",
    suffix: "D03",
    status: "resolved",
    priority: "high",
    assigned: true,
    acknowledgedAfter: 2,
    resolvedAfter: 40,
    resolutionCategory: "substantiated",
    resolution:
      "Der Hinweis hat sich bestätigt. Die Absauganlage wurde an elf Schichten im Prüfzeitraum manuell abgeschaltet. Die Abschaltung ist jetzt technisch verriegelt, die Schichtführung wurde unterwiesen, und die Gefährdungsbeurteilung für die Lackierstraße wurde erneuert.",
  },
  {
    n: "24",
    report: "14",
    suffix: "D04",
    status: "closed",
    priority: "medium",
    assigned: true,
    acknowledgedAfter: 5,
    resolvedAfter: 55,
    closedAfter: 60,
    resolutionCategory: "unsubstantiated",
    resolution:
      "Die Auswahlunterlagen und die Befragung der Beteiligten haben den Vorwurf nicht bestätigt. Zwei der drei Bewerberinnen in Teilzeit kamen in die Endauswahl. Die Äußerung in der Teamrunde ließ sich nicht belegen.",
  },
];

// after: days after the report came in. inbound = from the reporter.
export const MESSAGES = [
  {
    n: "31",
    case: "22",
    after: 3,
    inbound: false,
    content:
      "Vielen Dank für Ihren Hinweis. Wir haben ihn erhalten und prüfen ihn vertraulich. Sie erhalten spätestens nach drei Monaten eine Rückmeldung zum Stand.",
  },
  {
    n: "32",
    case: "22",
    after: 5,
    inbound: true,
    content:
      "Danke. Ich kann ergänzen: Die Abrechnungen laufen über zwei Kostenstellen, 4410 und 4412. Die Freigabe erfolgt immer durch dieselbe Person.",
  },
  {
    n: "33",
    case: "22",
    after: 6,
    inbound: false,
    content:
      "Das hilft uns weiter. Können Sie eingrenzen, seit wann Ihnen die Abrechnungen auffallen und ob weitere Personen davon wissen?",
  },
  {
    n: "34",
    case: "23",
    after: 2,
    inbound: false,
    content:
      "Wir bestätigen den Eingang Ihrer telefonischen Meldung. Die Fachkraft für Arbeitssicherheit ist eingebunden, Ihre Identität wird nicht weitergegeben.",
  },
  {
    n: "35",
    case: "23",
    after: 40,
    inbound: false,
    content:
      "Die Prüfung ist abgeschlossen. Der Hinweis hat sich bestätigt, die Abschaltung der Absauganlage ist jetzt technisch verriegelt. Vielen Dank für Ihre Meldung.",
  },
  {
    n: "36",
    case: "24",
    after: 5,
    inbound: false,
    content:
      "Wir haben Ihren Hinweis erhalten und leiten eine Prüfung des Auswahlverfahrens ein.",
  },
];

/**
 * The seed as SQL. `key` is the installation's whistleblowing key.
 */
export function buildWhistleblowingSeedSql(key, keyId = "default") {
  const enc = (text) => (text === null ? "NULL" : q(encrypt(text, key, keyId)));
  const out = [];
  const guard = `WHERE EXISTS (SELECT 1 FROM organization WHERE id = '${ORG}')`;

  out.push(
    "-- Generated by packages/db/sql/seed_demo_66_whistleblowing.mjs. Not a file to keep:",
    "-- the ciphertexts belong to the key of the installation that generated them.",
    "BEGIN;",
    "",
    "-- The ombudsperson: a no-login persona like the other demo personas.",
    `INSERT INTO "user" (id, email, name, password_hash, language, must_change_password)
SELECT '${OMBUD}', 'demo.ombud@arctos.dev', 'Dr. Helga Brandt', 'disabled:no-login-demo-persona', 'de', true
${guard}
ON CONFLICT DO NOTHING;`,
    "",
    "-- Roles, in the demo organisation only. admin@arctos.dev is the login a",
    "-- tester uses; without the role the module refuses it.",
  );
  const grant = (userSql, role) =>
    `INSERT INTO user_organization_role (user_id, org_id, role, line_of_defense)
SELECT u.id, '${ORG}', '${role}', 'second'
FROM "user" u
WHERE ${userSql}
  AND EXISTS (SELECT 1 FROM organization WHERE id = '${ORG}')
  AND NOT EXISTS (
    SELECT 1 FROM user_organization_role r
    WHERE r.user_id = u.id AND r.org_id = '${ORG}'
      AND r.role = '${role}' AND r.deleted_at IS NULL
  );`;
  out.push(
    grant(`u.id = '${OFFICER}'`, "whistleblowing_officer"),
    grant(`u.email = 'admin@arctos.dev'`, "whistleblowing_officer"),
    grant(`u.id = '${OMBUD}'`, "ombudsperson"),
    "",
  );

  for (const r of REPORTS) {
    out.push(
      `INSERT INTO wb_report (id, org_id, report_token, token_expires_at, category, description, contact_email, language, channel, submitted_at, created_at)
SELECT '${id(r.n)}', '${ORG}', ${q(randomBytes(24).toString("hex"))}, ${at(r.age, 180)}, '${r.category}', ${enc(r.description)}, ${enc(r.contactEmail)}, 'de', '${r.channel}', ${at(r.age)}, ${at(r.age)}
${guard}
ON CONFLICT DO NOTHING;`,
    );
  }
  out.push("");

  const ageOf = (reportN) => REPORTS.find((r) => r.n === reportN).age;
  for (const c of CASES) {
    const age = ageOf(c.report);
    const ts = (after) => (after === undefined ? "NULL" : at(age, after));
    const last = c.closedAfter ?? c.resolvedAfter ?? c.acknowledgedAfter ?? 0;
    out.push(
      `INSERT INTO wb_case (id, org_id, report_id, case_number, status, priority, assigned_to, acknowledged_at, acknowledge_deadline, response_deadline, resolution, resolution_category, resolved_at, closed_at, channel, created_at, updated_at)
SELECT '${id(c.n)}', '${ORG}', r.id, 'WB-' || to_char(r.submitted_at, 'YYYY') || '-${c.suffix}', '${c.status}', '${c.priority}', ${c.assigned ? q(OFFICER) : "NULL"}, ${ts(c.acknowledgedAfter)}, ${at(age, 7)}, ${at(age, 90)}, ${enc(c.resolution ?? null)}, ${c.resolutionCategory ? q(c.resolutionCategory) : "NULL"}, ${ts(c.resolvedAfter)}, ${ts(c.closedAfter)}, r.channel, r.submitted_at, ${at(age, last)}
FROM wb_report r
WHERE r.id = '${id(c.report)}'
ON CONFLICT DO NOTHING;`,
    );
  }
  out.push("");

  const caseAge = (caseN) => ageOf(CASES.find((c) => c.n === caseN).report);
  for (const m of MESSAGES) {
    const age = caseAge(m.case);
    out.push(
      `INSERT INTO wb_case_message (id, case_id, org_id, direction, content, author_type, author_id, read_at, created_at)
SELECT '${id(m.n)}', c.id, c.org_id, '${m.inbound ? "inbound" : "outbound"}', ${enc(m.content)}, '${m.inbound ? "whistleblower" : "ombudsperson"}', ${m.inbound ? "NULL" : q(OFFICER)}, ${at(age, m.after + 1)}, ${at(age, m.after)}
FROM wb_case c
WHERE c.id = '${id(m.case)}'
ON CONFLICT DO NOTHING;`,
    );
  }
  out.push("");

  // Investigations are not encrypted (the investigation routes store text).
  const a22 = caseAge("22");
  const a23 = caseAge("23");
  out.push(
    `INSERT INTO wb_investigation (id, org_id, case_id, phase, priority, assigned_investigator_id, triage_date, investigation_start, created_at, updated_at)
SELECT '${id("41")}', c.org_id, c.id, 'investigation', 'high', '${OFFICER}', ${at(a22, 4)}, ${at(a22, 6)}, ${at(a22, 4)}, ${at(a22, 6)}
FROM wb_case c WHERE c.id = '${id("22")}'
ON CONFLICT DO NOTHING;`,
    `INSERT INTO wb_investigation (id, org_id, case_id, phase, priority, assigned_investigator_id, triage_date, investigation_start, decision_date, resolution_date, decision_outcome, recommended_actions, created_at, updated_at)
SELECT '${id("42")}', c.org_id, c.id, 'resolution', 'high', '${OFFICER}', ${at(a23, 3)}, ${at(a23, 5)}, ${at(a23, 34)}, ${at(a23, 40)}, 'substantiated', ${q("Abschaltung der Absauganlage technisch verriegeln. Schichtführung unterweisen. Gefährdungsbeurteilung der Lackierstraße erneuern und nach drei Monaten die Wirksamkeit prüfen.")}, ${at(a23, 3)}, ${at(a23, 40)}
FROM wb_case c WHERE c.id = '${id("23")}'
ON CONFLICT DO NOTHING;`,
    "",
    `INSERT INTO wb_ombudsperson_assignment (id, org_id, ombudsperson_user_id, case_id, scope, assigned_by, assigned_at, expires_at)
SELECT '${id("51")}', c.org_id, '${OMBUD}', c.id, 'full_investigation', '${OFFICER}', ${at(a22, 6)}, ${at(a22, 96)}
FROM wb_case c WHERE c.id = '${id("22")}'
  AND EXISTS (SELECT 1 FROM "user" WHERE id = '${OMBUD}')
ON CONFLICT DO NOTHING;`,
    "",
    `INSERT INTO wb_protection_case (id, org_id, case_id, reporter_reference, protection_start_date, protection_status, monitoring_frequency, next_review_date, created_by, created_at)
SELECT '${id("61")}', c.org_id, c.id, 'Hinweisgebende Person zu Fall D02', (${at(a22, 6)})::date, 'active', 'monthly', (now() + interval '6 days')::date, '${OFFICER}', ${at(a22, 6)}
FROM wb_case c WHERE c.id = '${id("22")}'
ON CONFLICT DO NOTHING;`,
    `INSERT INTO wb_protection_event (id, protection_case_id, org_id, event_type, event_date, description, flag, reviewed_by, review_notes, created_at)
SELECT '${id("62")}', p.id, p.org_id, 'performance_review', (${at(a22, 18)})::date, ${q("Turnusmäßiges Mitarbeitergespräch. Bewertung unverändert gegenüber dem Vorjahr.")}, 'normal', '${OFFICER}', ${q("Kein Hinweis auf Benachteiligung.")}, ${at(a22, 18)}
FROM wb_protection_case p WHERE p.id = '${id("61")}'
ON CONFLICT DO NOTHING;`,
    "",
    "COMMIT;",
    "",
  );
  return out.join("\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const key = wbSeedKey();
  if (!key) {
    process.stderr.write(
      "seed_demo_66_whistleblowing: WB_ENCRYPTION_KEY is not a 64-character hex string; skipping the whistleblowing demo data.\n",
    );
    process.stdout.write("-- whistleblowing demo data skipped: no key\n");
  } else {
    process.stdout.write(
      buildWhistleblowingSeedSql(
        key,
        process.env.WB_ENCRYPTION_KEY_ID?.trim() || "default",
      ),
    );
  }
}
