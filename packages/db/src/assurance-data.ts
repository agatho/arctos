// [OP-367 / OP-545] The inputs of the assurance confidence score of one
// module, measured on that module's own controls.
//
// GET /api/v1/assurance/scores, GET /api/v1/assurance/scores/:module and the
// assurance-snapshot job each carried a copy of this collection, and every
// copy put the same invented numbers into the score:
//
//   thirdLinePercent 15, secondLinePercent 45, firstLinePercent 40
//                       a fixed "default approximation" of who assessed
//   autoCollectedEvidence = 30 % of all evidence
//                       although nothing in the platform collects evidence
//                       automatically (the evidence connectors refuse,
//                       see docs/feature-catalog.md)
//   measuredCount >= 1, totalEvidence >= 1, evidence age 0 days without
//                       evidence (a full evidence-age factor for nothing)
//
// and every module was scored on all controls of the organisation, so the
// eight module scores were one number repeated (OP-545).
//
// A module's controls (MODULE_CONTROL) are derived from links that exist:
//
//   catalog   the control was adopted from a catalog entry whose catalog
//             names the module in `target_modules` (control_catalog for the
//             typed catalogs, catalog for the generic ones)
//   ics       every control: the control register is the ICS module
//   erm       linked to a risk (risk_control)
//   isms      in the statement of applicability (soa_entry) or assessed for
//             maturity (control_maturity)
//   audit     on an audit checklist (audit_checklist_item) or the subject of
//             an audit finding (finding.audit_id)
//   esg       linked to an ESG datapoint (esg_control_link)
//   dpms, tprm, bcms  through their catalogs (GDPR, TOMs, ISO 27701, DORA,
//             ISO 22301, ...) only; no other table links a control to them
//
// On those controls:
//
//   testedControls    controls with at least one completed test
//   measured/estimated  tested controls versus untested ones
//   line percentages  completed tests by the line of defense of the tester
//                     (user_organization_role.line_of_defense in this
//                     organisation, the highest line when there are
//                     several); tests by a tester without an assigned line
//                     count for no line
//   evidence          evidence attached to one of the controls, to one of
//                     their tests or to a finding on one of them
//   autoCollectedEvidence  0 — every evidence row is uploaded or referenced
//                     by a user (evidence.uploaded_by is NOT NULL)
//   avgEvidenceAgeDays  average age of that evidence; 365 (the point where
//                     the factor reaches 0) when there is none

import { sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { ModuleAssuranceData } from "@grc/shared";
import { toRows, type SqlExecuteResult } from "./sql-result";

type Executor = Pick<PostgresJsDatabase, "execute">;

/** Age at which the evidence-age factor of the score reaches 0. */
const NO_EVIDENCE_AGE_DAYS = 365;

/** The modules that carry an assurance score. */
export const ASSURANCE_MODULE_KEYS = [
  "erm",
  "isms",
  "ics",
  "dpms",
  "audit",
  "tprm",
  "bcms",
  "esg",
] as const;
type AssuranceModuleKey = (typeof ASSURANCE_MODULE_KEYS)[number];

export function isAssuranceModuleKey(v: string): v is AssuranceModuleKey {
  return (ASSURANCE_MODULE_KEYS as readonly string[]).includes(v);
}

/** Links of a control `c` to a module beyond its catalog. */
const MODULE_LINK: Record<AssuranceModuleKey, SQL> = {
  ics: sql`TRUE`,
  erm: sql`EXISTS (SELECT 1 FROM risk_control rc WHERE rc.control_id = c.id)`,
  isms: sql`(EXISTS (SELECT 1 FROM soa_entry se WHERE se.control_id = c.id)
          OR EXISTS (SELECT 1 FROM control_maturity cm WHERE cm.control_id = c.id))`,
  audit: sql`(EXISTS (SELECT 1 FROM audit_checklist_item aci WHERE aci.control_id = c.id)
           OR EXISTS (SELECT 1 FROM finding af
                       WHERE af.control_id = c.id AND af.audit_id IS NOT NULL
                         AND af.deleted_at IS NULL))`,
  esg: sql`EXISTS (SELECT 1 FROM esg_control_link ecl WHERE ecl.control_id = c.id)`,
  dpms: sql`FALSE`,
  tprm: sql`FALSE`,
  bcms: sql`FALSE`,
};

function moduleControl(module: AssuranceModuleKey): SQL {
  return sql`(${MODULE_LINK[module]}
    OR EXISTS (SELECT 1 FROM control_catalog_entry cce
                 JOIN control_catalog cc ON cc.id = cce.catalog_id
                WHERE cce.id = c.catalog_entry_id
                  AND ${module}::text = ANY (cc.target_modules))
    OR EXISTS (SELECT 1 FROM catalog_entry ce
                 JOIN catalog cat ON cat.id = ce.catalog_id
                WHERE ce.id = c.catalog_entry_id
                  AND ${module}::text = ANY (cat.target_modules)))`;
}

interface AssuranceRow {
  totalControls: number;
  testedControls: number;
  tests: number;
  thirdLine: number;
  secondLine: number;
  firstLine: number;
  totalEvidence: number;
  avgAgeDays: number | null;
}

const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

export async function collectAssuranceData(
  db: Executor,
  orgId: string,
  module: AssuranceModuleKey,
): Promise<ModuleAssuranceData> {
  const [row] = toRows<AssuranceRow>(
    (await db.execute(sql`
      WITH mc AS (
        SELECT c.id
          FROM control c
         WHERE c.org_id = ${orgId}
           AND c.deleted_at IS NULL
           AND ${moduleControl(module)}
      ),
      tests AS (
        SELECT ct.control_id, ct.tester_id
          FROM control_test ct
          JOIN mc ON mc.id = ct.control_id
         WHERE ct.org_id = ${orgId}
           AND ct.deleted_at IS NULL
           AND ct.status = 'completed'
      ),
      tester_line AS (
        SELECT uor.user_id,
               max(CASE uor.line_of_defense
                     WHEN 'third' THEN 3
                     WHEN 'second' THEN 2
                     WHEN 'first' THEN 1
                   END) AS line
          FROM user_organization_role uor
         WHERE uor.org_id = ${orgId} AND uor.deleted_at IS NULL
         GROUP BY uor.user_id
      ),
      lines AS (
        SELECT t.control_id, l.line
          FROM tests t
          LEFT JOIN tester_line l ON l.user_id = t.tester_id
      ),
      ev AS (
        SELECT e.created_at
          FROM evidence e
         WHERE e.org_id = ${orgId}
           AND e.deleted_at IS NULL
           AND (
             (e.entity_type = 'control'
               AND e.entity_id IN (SELECT id FROM mc))
             OR (e.entity_type = 'control_test'
               AND EXISTS (SELECT 1 FROM control_test et
                             JOIN mc ON mc.id = et.control_id
                            WHERE et.id = e.entity_id))
             OR (e.entity_type = 'finding'
               AND EXISTS (SELECT 1 FROM finding ef
                             JOIN mc ON mc.id = ef.control_id
                            WHERE ef.id = e.entity_id))
           )
      )
      SELECT
        (SELECT count(*)::int FROM mc) AS "totalControls",
        (SELECT count(DISTINCT control_id)::int FROM tests) AS "testedControls",
        (SELECT count(*)::int FROM tests) AS "tests",
        (SELECT count(*)::int FROM lines WHERE line = 3) AS "thirdLine",
        (SELECT count(*)::int FROM lines WHERE line = 2) AS "secondLine",
        (SELECT count(*)::int FROM lines WHERE line = 1) AS "firstLine",
        (SELECT count(*)::int FROM ev) AS "totalEvidence",
        (SELECT (avg(extract(epoch FROM (now() - created_at))) / 86400)::float8
           FROM ev) AS "avgAgeDays"
    `)) as unknown as SqlExecuteResult<AssuranceRow>,
  );

  const totalControls = Number(row?.totalControls ?? 0);
  const testedControls = Number(row?.testedControls ?? 0);
  const tests = Number(row?.tests ?? 0);
  const totalEvidence = Number(row?.totalEvidence ?? 0);
  const avgAge = row?.avgAgeDays;

  return {
    avgEvidenceAgeDays:
      totalEvidence > 0 && avgAge !== null && avgAge !== undefined
        ? Math.round(Number(avgAge))
        : NO_EVIDENCE_AGE_DAYS,
    testedControls,
    totalControls,
    measuredCount: testedControls,
    estimatedCount: Math.max(0, totalControls - testedControls),
    thirdLinePercent: pct(Number(row?.thirdLine ?? 0), tests),
    secondLinePercent: pct(Number(row?.secondLine ?? 0), tests),
    firstLinePercent: pct(Number(row?.firstLine ?? 0), tests),
    autoCollectedEvidence: 0,
    totalEvidence,
  };
}
