import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

/**
 * [OP-499] Source accuracy of the platform reference catalogs.
 *
 * The OP-492 translators found entries whose code, title or description did
 * not match the source they claim: OWASP ASVS requirements with swapped
 * texts, a duplicated CIS safeguard, a DORA article filed under the wrong
 * number, the AI Act numbered after the proposal's "Titles", an IDW standard
 * that does not exist (PS 986), BSI Bausteine that are not in the Kompendium,
 * and ISO Annex A descriptions that reproduced the normative control text.
 *
 * Like the OP-492 test, this one applies the catalog seeds itself inside a
 * transaction that is rolled back (the integration database is migrated but
 * not seeded), then checks each defect class and migration 0518 on top.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const SQL_DIR = join(__dirname, "../../sql");
const SEEDS = [
  ...readdirSync(SQL_DIR)
    .filter((f) => /^seed_catalog_.*\.sql$/.test(f))
    .sort(),
  "seed_control_catalog_annex_a.sql",
];
const MIGRATION = readFileSync(
  join(__dirname, "../../drizzle/0518_op499_catalog_source_accuracy.sql"),
  "utf8",
);

/**
 * Bausteine of the BSI IT-Grundschutz-Kompendium, Edition 2023, that the
 * catalog carries — code and official German title. The catalog's level-1
 * entries must be exactly this list.
 */
const BSI_BAUSTEINE: [string, string][] = [
  ["ISMS.1", "Sicherheitsmanagement"],
  ["ORP.1", "Organisation"],
  ["ORP.2", "Personal"],
  ["ORP.3", "Sensibilisierung und Schulung zur Informationssicherheit"],
  ["ORP.4", "Identitäts- und Berechtigungsmanagement"],
  ["ORP.5", "Compliance Management (Anforderungsmanagement)"],
  ["CON.1", "Kryptokonzept"],
  ["CON.2", "Datenschutz"],
  ["CON.3", "Datensicherungskonzept"],
  ["CON.6", "Löschen und Vernichten"],
  ["CON.7", "Informationssicherheit auf Auslandsreisen"],
  ["CON.8", "Software-Entwicklung"],
  ["CON.9", "Informationsaustausch"],
  ["CON.10", "Entwicklung von Webanwendungen"],
  ["CON.11.1", "Geheimschutz VS-NUR FÜR DEN DIENSTGEBRAUCH (VS-NfD)"],
  ["OPS.1.1.2", "Ordnungsgemäße IT-Administration"],
  ["OPS.1.1.3", "Patch- und Änderungsmanagement"],
  ["OPS.1.2.5", "Fernwartung"],
  ["OPS.2.2", "Cloud-Nutzung"],
  ["DER.1", "Detektion von sicherheitsrelevanten Ereignissen"],
  ["DER.2.1", "Behandlung von Sicherheitsvorfällen"],
  ["DER.2.2", "Vorsorge für die IT-Forensik"],
  ["DER.3.1", "Audits und Revisionen"],
  ["DER.4", "Notfallmanagement"],
  ["APP.1.1", "Office-Produkte"],
  ["APP.1.2", "Webbrowser"],
  ["APP.3.2", "Webserver"],
  ["APP.5.3", "Allgemeiner E-Mail-Client und -Server"],
  ["APP.7", "Entwicklung von Individualsoftware"],
  ["SYS.1.1", "Allgemeiner Server"],
  ["SYS.1.3", "Server unter Linux und Unix"],
  ["SYS.1.5", "Virtualisierung"],
  ["SYS.2.1", "Allgemeiner Client"],
  ["SYS.3.1", "Laptops"],
  ["SYS.4.1", "Drucker, Kopierer und Multifunktionsgeräte"],
  ["NET.1.1", "Netzarchitektur und -design"],
  ["NET.1.2", "Netzmanagement"],
  ["NET.3.1", "Router und Switches"],
  ["NET.3.2", "Firewall"],
  ["NET.4.1", "TK-Anlagen"],
  ["INF.1", "Allgemeines Gebäude"],
  ["INF.2", "Rechenzentrum sowie Serverraum"],
  ["INF.5", "Raum sowie Schrank für technische Infrastruktur"],
  ["INF.7", "Büroarbeitsplatz"],
  ["INF.9", "Mobiler Arbeitsplatz"],
  ["INF.14", "Gebäudeautomation"],
  ["IND.1", "Prozessleit- und Automatisierungstechnik"],
  ["IND.2.1", "Allgemeine ICS-Komponente"],
];

/** Chapters of Regulation (EU) 2024/1689 as adopted: numeral → article range. */
const AI_ACT_CHAPTERS: Record<string, [number, number]> = {
  I: [1, 4],
  II: [5, 5],
  III: [6, 49],
  IV: [50, 50],
  V: [51, 56],
  VI: [57, 63],
  VII: [64, 70],
  VIII: [71, 71],
  IX: [72, 94],
  X: [95, 96],
  XI: [97, 98],
  XII: [99, 101],
  XIII: [102, 113],
};

/** Commercial standards whose English descriptions must be own words. */
const COMMERCIAL_SOURCES = [
  "iso_27001_2022_annex_a",
  "iso27002_2022",
  "iso_22301_2019",
  "iso_27017_2015",
  "iso_27018_2019",
  "iso_27019_2017",
  "iso_27701_2019",
  "iso_42001_2023",
  "cobit_2019",
  "csa_ccm_v4",
  "vda_isa_tisax",
  "pci_dss_v4",
  "swift_cscf_v2024",
  "isae3402_soc2",
  "iec_62443",
];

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
    for (const f of SEEDS) {
      await client.unsafe(readFileSync(join(SQL_DIR, f), "utf8"));
    }
    await fn(client);
  } finally {
    await client.unsafe("ROLLBACK");
  }
}

interface Row {
  source: string;
  code: string;
  name: string;
  name_de: string | null;
  description: string | null;
  description_de: string | null;
  level: number;
  sort_order: number;
  status: string;
}

async function entries(tx: postgres.Sql, source?: string): Promise<Row[]> {
  return tx<Row[]>`
    SELECT c.source, ce.code, ce.name, ce.name_de, ce.description,
           ce.description_de, ce.level, ce.sort_order, ce.status
    FROM catalog_entry ce JOIN catalog c ON c.id = ce.catalog_id
    WHERE c.scope = 'platform' ${source ? tx`AND c.source = ${source}` : tx``}
    ORDER BY c.source, ce.code`;
}

const byCode = (rows: Row[]) => new Map(rows.map((r) => [r.code, r]));

describe("catalog source accuracy (OP-499)", () => {
  it("OWASP ASVS: V3.7.1, V7.1.2 and V7.2.1 carry matching titles and descriptions", async () => {
    await inRolledBackTx(async (tx) => {
      const asvs = byCode(await entries(tx, "owasp_asvs"));
      expect(asvs.get("V3.7.1")!.name).toMatch(/re-authentication/i);
      expect(asvs.get("V3.7.1")!.description).toMatch(/re-authentication/i);
      expect(asvs.get("V7.1.2")!.name).toMatch(
        /does not log other sensitive data/,
      );
      expect(asvs.get("V7.1.2")!.description).toMatch(/sensitive/);
      expect(asvs.get("V7.2.1")!.name).toMatch(/authentication decisions/);
      expect(asvs.get("V7.2.1")!.description).toMatch(
        /authentication decision/i,
      );
      expect(asvs.get("V7.2.1")!.description).not.toMatch(/access control/i);
    });
  });

  it("CIS v8: safeguard 3.12 is the segmentation safeguard, not a copy of 3.10", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await tx<
        { code: string; name: string; name_de: string; ig: string }[]
      >`
        SELECT ce.code, ce.name, ce.name_de, ce.metadata->>'ig_scope' AS ig
        FROM catalog_entry ce JOIN catalog c ON c.id = ce.catalog_id
        WHERE c.source = 'cis_controls_v8'
          AND ce.code IN ('CIS-03.10', 'CIS-03.11', 'CIS-03.12')
        ORDER BY ce.code`;
      expect(rows.map((r) => [r.code, r.name, r.ig])).toEqual([
        ["CIS-03.10", "Encrypt Sensitive Data in Transit", "ig2"],
        ["CIS-03.11", "Encrypt Sensitive Data at Rest", "ig2"],
        [
          "CIS-03.12",
          "Segment Data Processing and Storage Based on Sensitivity",
          "ig2",
        ],
      ]);
      expect(new Set(rows.map((r) => r.name_de)).size).toBe(3);
    });
  });

  it("no two entries of a catalog share a title-and-description or a description", async () => {
    await inRolledBackTx(async (tx) => {
      const dup = await tx<{ source: string; codes: string[] }[]>`
        SELECT c.source, array_agg(ce.code ORDER BY ce.code) AS codes
        FROM catalog_entry ce JOIN catalog c ON c.id = ce.catalog_id
        WHERE c.scope = 'platform' AND ce.description IS NOT NULL
          AND c.source = ANY(${[
            ...COMMERCIAL_SOURCES,
            "owasp_asvs",
            "cis_controls_v8",
            "eu_dora",
            "eu_ai_act",
            "idw_ps",
            "bsi_itgs_bausteine",
          ]})
        GROUP BY c.source, ce.description HAVING count(*) > 1`;
      expect(dup).toEqual([]);
    });
  });

  it("DORA: every article entry names the article its code says, Art. 19(2) included", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await entries(tx, "eu_dora");
      const wrong = rows
        .filter((r) => /^DORA-[IVX]+\.\d+/.test(r.code))
        .filter((r) => {
          const article = r.code.match(/^DORA-[IVX]+\.(\d+)/)![1];
          return !r.name.includes(`(Art. ${article}`);
        })
        .map((r) => `${r.code} ${r.name}`);
      expect(wrong).toEqual([]);
      const voluntary = byCode(rows).get("DORA-III.19b");
      expect(voluntary?.name).toMatch(
        /Voluntary notification.*\(Art\. 19\(2\)\)/,
      );
      expect(byCode(rows).has("DORA-III.23")).toBe(false);
    });
  });

  it("AI Act: codes and descriptions follow the chapters of Regulation (EU) 2024/1689", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await entries(tx, "eu_ai_act");
      expect(rows.length).toBeGreaterThan(50);
      const titled = rows
        .filter((r) => /\bTitle\b/.test(`${r.name} ${r.description ?? ""}`))
        .map((r) => r.code);
      expect(titled).toEqual([]);
      const misfiled: string[] = [];
      for (const r of rows) {
        if (r.code.startsWith("AIA-AIII")) continue; // Annex III
        const m = r.code.match(/^AIA-([IVX]+)(?:\.(\d+)[a-z]?)?$/);
        if (!m || !AI_ACT_CHAPTERS[m[1]!]) {
          misfiled.push(`${r.code}: not AIA-<chapter>[.<article>]`);
          continue;
        }
        const [from, to] = AI_ACT_CHAPTERS[m[1]!]!;
        if (m[2] !== undefined) {
          const article = Number(m[2]);
          if (article < from || article > to) {
            misfiled.push(
              `${r.code}: Art. ${article} is not in Chapter ${m[1]}`,
            );
          }
          if (!r.name.includes(`(Art. ${article}`)) {
            misfiled.push(`${r.code}: title does not cite Art. ${article}`);
          }
        } else if (!r.description?.startsWith(`Chapter ${m[1]} — `)) {
          misfiled.push(`${r.code}: header does not name Chapter ${m[1]}`);
        }
      }
      expect(misfiled).toEqual([]);
    });
  });

  it("IDW: no PS 986; the tax CMS entries cite IDW PH 1/2016 and PS 983 is present", async () => {
    await inRolledBackTx(async (tx) => {
      const [cat] = await tx<
        { name: string; name_de: string | null; description: string }[]
      >`
        SELECT name, name_de, description FROM catalog
        WHERE source = 'idw_ps' AND scope = 'platform'`;
      // [OP-530] English title in the English column, German in name_de.
      expect(cat!.name).toBe(
        "IDW Auditing Standards (PS 980/981/982/983, PH 1/2016)",
      );
      expect(cat!.name_de).toBe(
        "IDW Prüfungsstandards (PS 980/981/982/983, PH 1/2016)",
      );
      const rows = await entries(tx, "idw_ps");
      const text = JSON.stringify(rows) + JSON.stringify(cat);
      expect(text).not.toMatch(/986/);
      expect(text).not.toMatch(/Pruef|Wirtschaftspruefer/);
      const codes = rows.map((r) => r.code);
      expect(codes).toEqual(
        expect.arrayContaining([
          "PS980",
          "PS981",
          "PS982",
          "PS983",
          "PH1-2016",
        ]),
      );
      expect(codes.filter((c) => c.startsWith("PH1-2016-"))).toHaveLength(7);
    });
  });

  it("BSI IT-Grundschutz: the Bausteine are the Kompendium's, with their official titles", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await entries(tx, "bsi_itgs_bausteine");
      const bausteine = rows
        .filter((r) => r.level === 1)
        .map((r) => [r.code, r.name_de] as [string, string]);
      const sortKey = (a: [string, string], b: [string, string]) =>
        a[0].localeCompare(b[0]);
      expect([...bausteine].sort(sortKey)).toEqual(
        [...BSI_BAUSTEINE].sort(sortKey),
      );
      const known = new Set(BSI_BAUSTEINE.map(([code]) => code));
      const orphans = rows
        .filter((r) => r.level === 2)
        .filter((r) => {
          const m = r.code.match(/^(.+)\.A\d+$/);
          return !m || !known.has(m[1]!);
        })
        .map((r) => r.code);
      expect(orphans).toEqual([]);
    });
  });

  it("commercial standards: descriptions are own words, not normative control text", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await tx<{ source: string; code: string; d: string }[]>`
        SELECT c.source, ce.code, ce.description AS d
        FROM catalog_entry ce JOIN catalog c ON c.id = ce.catalog_id
        WHERE c.scope = 'platform' AND c.source = ANY(${COMMERCIAL_SOURCES})`;
      expect(new Set(rows.map((r) => r.source)).size).toBe(
        COMMERCIAL_SOURCES.length,
      );
      // "shall" is the modal verb of the normative control statements.
      const normative = rows
        .filter((r) => /\bshall\b/i.test(r.d ?? ""))
        .map((r) => `${r.source}:${r.code}`);
      expect(normative).toEqual([]);
      // Spot checks: well-known control statements, word for word.
      const verbatim = [
        "Conflicting duties and conflicting areas of responsibility",
        "The full life cycle of identities",
        "Information security shall be integrated into project management",
        "The entity demonstrates a commitment to integrity and ethical values",
        "Security perimeters are defined and used to protect areas",
      ];
      const hits = rows
        .filter((r) => verbatim.some((v) => (r.d ?? "").includes(v)))
        .map((r) => `${r.source}:${r.code}`);
      expect(hits).toEqual([]);
    });
  });

  it("the cross-framework mapping seeds name only codes the catalogs contain", async () => {
    await inRolledBackTx(async (tx) => {
      const rows = await entries(tx);
      const present = new Set(rows.map((r) => `${r.source}|${r.code}`));
      const corrected = new Set([
        "eu_dora",
        "eu_ai_act",
        "idw_ps",
        "bsi_itgs_bausteine",
      ]);
      const dangling: string[] = [];
      for (const f of readdirSync(SQL_DIR).filter((n) =>
        /^seed_cross_framework_mappings.*\.sql$/.test(n),
      )) {
        const text = readFileSync(join(SQL_DIR, f), "utf8");
        const re =
          /insert_mapping\('([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)'/g;
        for (const m of text.matchAll(re)) {
          for (const [code, source] of [
            [m[1]!, m[2]!],
            [m[3]!, m[4]!],
          ] as const) {
            if (corrected.has(source) && !present.has(`${source}|${code}`)) {
              dangling.push(`${f}: ${source} ${code}`);
            }
          }
        }
      }
      expect(dangling).toEqual([]);
    });
  });

  it("migration 0518 brings an instance seeded before OP-499 to the fresh state, and is idempotent", async () => {
    await inRolledBackTx(async (tx) => {
      const fresh = await entries(tx);

      // The pre-OP-499 state, reconstructed for representative rows: old
      // codes, old texts, the removed BSI entries, a text reference by code.
      await tx.unsafe(`
        UPDATE catalog_entry ce SET code = v.old
        FROM catalog c, (VALUES
          ('eu_dora', 'DORA-III.19b', 'DORA-III.23'),
          ('eu_ai_act', 'AIA-IX', 'AIA-VIII'),
          ('eu_ai_act', 'AIA-IX.73', 'AIA-VIII.73'),
          ('idw_ps', 'PH1-2016', 'PS986'),
          ('idw_ps', 'PH1-2016-03', 'PS986-03'),
          ('bsi_itgs_bausteine', 'OPS.1.2.5', 'OPS.2.4')
        ) AS v(source, new, old)
        WHERE c.id = ce.catalog_id AND c.source = v.source AND ce.code = v.new;
        UPDATE catalog_entry ce SET code = 'OPS.1.1.1'
        FROM catalog c WHERE c.id = ce.catalog_id
          AND c.source = 'bsi_itgs_bausteine' AND ce.code = 'OPS.1.1.2';
        UPDATE catalog_entry ce SET code = 'OPS.1.1.2'
        FROM catalog c WHERE c.id = ce.catalog_id
          AND c.source = 'bsi_itgs_bausteine' AND ce.code = 'OPS.1.1.3';
        UPDATE catalog_entry ce
        SET description = 'Conflicting duties and conflicting areas of responsibility shall be segregated.',
            sort_order = 1
        FROM catalog c WHERE c.id = ce.catalog_id
          AND c.source = 'iso_27001_2022_annex_a' AND ce.code = 'A.5.3';
        UPDATE catalog_entry ce SET metadata = metadata || '{"ig_scope": "ig1"}'
        FROM catalog c WHERE c.id = ce.catalog_id
          AND c.source = 'cis_controls_v8' AND ce.code = 'CIS-03.11';
        DELETE FROM catalog_entry ce USING catalog c
        WHERE c.id = ce.catalog_id AND c.source = 'idw_ps' AND ce.code = 'PS983';
        INSERT INTO catalog_entry (catalog_id, code, name, description, level, sort_order, status)
        SELECT id, 'IND.3', 'Production network segmentation', 'x', 1, 1020, 'active'
        FROM catalog WHERE source = 'bsi_itgs_bausteine';
        UPDATE control_catalog_entry SET description_en = 'old'
        WHERE catalog_id = 'c0000000-0000-0000-0000-270010000106' AND code = 'A.5.3';
      `);
      await tx`
        DELETE FROM framework_mapping
        WHERE source_framework = 'bsi_itgs_bausteine' AND target_control_id = 'A.8.8'`;
      await tx`
        INSERT INTO framework_mapping (source_framework, source_control_id,
          target_framework, target_control_id, relationship_type, confidence,
          mapping_source, is_verified, is_built_in)
        VALUES ('bsi_itgs_bausteine', 'OPS.1.1.2', 'iso_27001_2022_annex_a',
          'A.8.8', 'intersect', 0.85, 'nist_olir', true, true)`;

      await tx.unsafe(MIGRATION);

      const migrated = await entries(tx);
      const retired = migrated.filter((r) => r.status === "deprecated");
      expect(retired.map((r) => `${r.source}:${r.code}`)).toEqual([
        "bsi_itgs_bausteine:IND.3",
      ]);
      expect(migrated.filter((r) => r.status !== "deprecated")).toEqual(fresh);
      const [cis] = await tx<{ ig: string }[]>`
        SELECT ce.metadata->>'ig_scope' AS ig FROM catalog_entry ce
        JOIN catalog c ON c.id = ce.catalog_id
        WHERE c.source = 'cis_controls_v8' AND ce.code = 'CIS-03.11'`;
      expect(cis!.ig).toBe("ig2");
      const mapped = await tx<{ id: string }[]>`
        SELECT source_control_id AS id FROM framework_mapping
        WHERE source_framework = 'bsi_itgs_bausteine' AND target_control_id = 'A.8.8'`;
      expect(mapped.map((r) => r.id)).toEqual(["OPS.1.1.3"]);
      const [typed] = await tx<{ d: string; name: string }[]>`
        SELECT cce.description_en AS d, ce.description AS name
        FROM control_catalog_entry cce JOIN catalog_entry ce ON ce.id = cce.id
        WHERE cce.catalog_id = 'c0000000-0000-0000-0000-270010000106'
          AND cce.code = 'A.5.3'`;
      expect(typed!.d).toBe(typed!.name);

      const before = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      await tx.unsafe(MIGRATION);
      const after = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      expect(after[0]!.n).toBe(before[0]!.n);
      expect(await entries(tx)).toEqual(migrated);
    });
  });

  it("migration 0518 changes nothing on a freshly seeded instance", async () => {
    await inRolledBackTx(async (tx) => {
      // A fresh install also runs the cross-framework mapping seeds; the
      // framework_mapping rows are derived from them as migration 0106 does.
      for (const f of readdirSync(SQL_DIR)
        .filter((n) => /^seed_cross_framework_mappings.*\.sql$/.test(n))
        .sort()) {
        await tx.unsafe(readFileSync(join(SQL_DIR, f), "utf8"));
      }
      await tx.unsafe(
        readFileSync(
          join(__dirname, "../../drizzle/0106_framework_mapping_bridge.sql"),
          "utf8",
        ),
      );
      const fresh = await entries(tx);
      const before = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      await tx.unsafe(MIGRATION);
      const after = await tx<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log`;
      expect(after[0]!.n).toBe(before[0]!.n);
      expect(await entries(tx)).toEqual(fresh);
    });
    // Replays all five mapping seeds, the 0106 bridge and 0518 in one
    // transaction: on a cold database this takes just over the 30 s default.
  }, 180_000);
});
