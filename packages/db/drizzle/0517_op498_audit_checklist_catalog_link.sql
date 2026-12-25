-- 0517_op498_audit_checklist_catalog_link.sql
--
-- Migration: 0517_op498_audit_checklist_catalog_link
-- Breaking: no
-- Estimated-Duration: 2
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op498-audit-import-kri-templates
--
-- [OP-498] Two changes.
--
-- 1. Checklist import from a framework. The audit execution page imported
--    checklist items from a framework by posting `{ question, reference }`
--    to the checklist route, which expects `{ name, sourceType }` — every
--    request was refused with 422 and nothing was imported. The new import
--    route links what it creates to the catalog it came from:
--      * audit_checklist.source_catalog_id      — the catalog a checklist
--        was imported from, so a re-import finds its checklist again;
--      * audit_checklist_item.catalog_entry_id  — the catalog entry an item
--        stands for; the partial unique index makes a re-import skip the
--        entries the checklist already holds.
--    Both columns are nullable and ON DELETE SET NULL: a checklist outlives
--    a catalog that is withdrawn. RLS on both tables keys on org_id and is
--    unchanged; the audit triggers record the new columns like any other.
--
-- 2. German texts with transliterated umlauts. The "Default KRI Templates"
--    catalog (0103, source arctos_default) wrote ae/oe/ue/ss for ä/ö/ü/ß in
--    its German description and in six of its ten entries, and the IDW
--    catalog named itself "IDW Pruefungsstandards". 0103 is a delivered
--    migration (ADR-014, forward-only), so the corrected texts are applied
--    here — on a fresh install right after 0103, on an existing instance on
--    upgrade. The IDW seed file carries the corrected name from now on.
--    Only the platform reference rows are touched, matched by their fixed
--    id or source; organisation data (KRIs created from a template) is not.
--
-- Idempotent: the columns and indexes use IF NOT EXISTS, and every UPDATE
-- skips rows that already hold the target text, so a second run changes
-- nothing.

-- ── 1. catalog link on checklists and checklist items ─────────────────────

ALTER TABLE audit_checklist
  ADD COLUMN IF NOT EXISTS source_catalog_id uuid
    REFERENCES catalog(id) ON DELETE SET NULL;

ALTER TABLE audit_checklist_item
  ADD COLUMN IF NOT EXISTS catalog_entry_id uuid
    REFERENCES catalog_entry(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS acl_audit_source_catalog_idx
  ON audit_checklist (audit_id, source_catalog_id);

CREATE UNIQUE INDEX IF NOT EXISTS aci_checklist_catalog_entry_uniq
  ON audit_checklist_item (checklist_id, catalog_entry_id)
  WHERE catalog_entry_id IS NOT NULL;

-- ── 2. umlauts in the platform reference catalogs ─────────────────────────

UPDATE catalog
SET description = 'Plattformseitig empfohlene Key-Risk-Indikatoren für GRC-Programme. Deckt ERM, ISMS, DPMS, BCMS, Audit und TPRM ab.',
    updated_at = now()
WHERE id = 'c1030000-0000-0000-0000-000000000000'
  AND description IS DISTINCT FROM 'Plattformseitig empfohlene Key-Risk-Indikatoren für GRC-Programme. Deckt ERM, ISMS, DPMS, BCMS, Audit und TPRM ab.';

UPDATE catalog_entry AS ce
SET name_de = v.name_de,
    description_de = v.description_de
FROM (VALUES
  ('KRI-ERM-01', 'Risiken über dem Risikoappetit',
   'Anzahl aktiver Risiken, deren Residualrisiko die Risikoakzeptanz übersteigt.'),
  ('KRI-ERM-02', 'Risiken ohne Review > 12 Monate',
   'Risiken, deren letztes Review-Datum über 12 Monate zurückliegt (ISO 31000 6.6).'),
  ('KRI-ISMS-02', 'Sicherheitsvorfälle (30 Tage)',
   'Bestätigte Sicherheitsvorfälle in den letzten 30 Tagen.'),
  ('KRI-DPMS-01', 'Überfällige Betroffenenanfragen',
   'Betroffenenanfragen älter als 30 Tage ohne Abschluss (DSGVO Art. 12(3)).'),
  ('KRI-BCMS-01', 'BCPs ohne Übung > 12 Monate',
   'BCPs ohne dokumentierte Übung innerhalb der letzten 12 Monate (ISO 22301 8.5).'),
  ('KRI-AUD-02', 'Überfällige Maßnahmen',
   'Feststellungen mit überschrittener Fälligkeit, die noch nicht behoben sind.')
) AS v(code, name_de, description_de)
WHERE ce.catalog_id = 'c1030000-0000-0000-0000-000000000000'
  AND ce.code = v.code
  AND (ce.name_de IS DISTINCT FROM v.name_de
       OR ce.description_de IS DISTINCT FROM v.description_de);

UPDATE catalog
SET name = 'IDW Prüfungsstandards (PS 980/981/982/986)',
    updated_at = now()
WHERE source = 'idw_ps'
  AND scope = 'platform'
  AND name = 'IDW Pruefungsstandards (PS 980/981/982/986)';
