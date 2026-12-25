-- 0525_op511_iso27001_step_names.sql
--
-- Migration: 0525_op511_iso27001_step_names
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op511-programme-lifecycle
--
-- [OP-511] The step names of the ISO 27001 programme template mixed English
-- into German ("Risk-Treatment-Plan", "Pen-Test extern", "NC-Schließung
-- Welle 1 (Major NCs Vorrang)"). The seed only creates templates that do not
-- exist yet, so existing installations need the names here: template steps,
-- and steps of programmes created from the template whose name is still the
-- template's (a name a user changed stays as it is).

WITH renamed (code, old_name, new_name) AS (VALUES
  ('S00-CHARTER', 'GL-Commitment & Programm-Charter', 'Verpflichtung der Leitung & Programmauftrag'),
  ('Y1-M1-01', 'Stakeholder-Analyse + Stakeholder-Register', 'Interessierte Parteien und ihre Anforderungen'),
  ('Y1-M1-02', 'Externer + Interner Kontext', 'Externer und interner Kontext'),
  ('Y1-M1-04', 'Geltungsbereich-Workshop & Scope-Statement', 'Geltungsbereich festlegen (Workshop und Festlegung)'),
  ('Y1-M2-01', 'IS-Politik (Klausel 5.2)', 'Informationssicherheitsleitlinie (Kapitel 5.2)'),
  ('Y1-M2-03', 'RACI / Rollen-Modell', 'Rollen und Verantwortlichkeiten (RACI)'),
  ('Y1-M2-04', 'Risiko-Methodik nach ISO 27005', 'Methode zur Risikobeurteilung nach ISO 27005'),
  ('Y1-M3-01', 'Asset-Erfassung Phase 1 (kritische A-/B-Assets)', 'Inventar der Werte, Phase 1 (kritische Werte)'),
  ('Y1-M3-02', 'Risiko-Identifikation Workshops', 'Workshops zur Risikoidentifikation'),
  ('Y1-M3-03', 'Risiko-Analyse + Bewertung', 'Risikoanalyse und -bewertung'),
  ('Y1-M3-05', 'SoA-Entwurf (Annex A)', 'Entwurf der Erklärung zur Anwendbarkeit (Anhang A)'),
  ('Y1-M4-01', 'Risk-Treatment-Plan', 'Risikobehandlungsplan'),
  ('Y1-M4-03', 'Restrisiko-Akzeptanz Top-Risiken', 'Akzeptanz der Restrisiken (Top-Risiken)'),
  ('Y1-M5-01', 'Maßnahmen Welle 1 (Patch / MFA / Backup / Hardening)', 'Maßnahmen Welle 1 (Patches, MFA, Datensicherung, Härtung)'),
  ('Y1-M5-03', 'Awareness-Programm Start', 'Start des Sensibilisierungsprogramms'),
  ('Y1-M7-02', 'Continuous Control Monitoring aktivieren', 'Kontinuierliche Kontrollüberwachung aktivieren'),
  ('Y1-M8-01', 'Pen-Test extern', 'Externer Penetrationstest'),
  ('Y1-M9-03', 'Internes Audit Welle 1 (50 % Scope)', 'Internes Audit Welle 1 (50 % des Geltungsbereichs)'),
  ('Y1-M10-01', 'Internes Audit Welle 2 (vollständiger Scope)', 'Internes Audit Welle 2 (gesamter Geltungsbereich)'),
  ('Y1-M10-03', 'NC-Schließung Welle 1 (Major NCs Vorrang)', 'Behebung der Abweichungen Welle 1 (Hauptabweichungen zuerst)'),
  ('Y1-M11-02', 'Management-Review', 'Managementbewertung'),
  ('Y1-M11-03', 'Stage-1-Audit (extern, Dokumenten-Prüfung)', 'Stage-1-Audit (extern, Dokumentenprüfung)'),
  ('Y1-M12-01', 'Stage-2-Audit + Zertifikat-Ausstellung', 'Stage-2-Audit und Zertifikatserteilung')
), tpl_steps AS (
  UPDATE programme_template_step s
     SET name = r.new_name
    FROM renamed r, programme_template t
   WHERE t.id = s.template_id AND t.code = 'iso27001-2022'
     AND s.code = r.code AND s.name = r.old_name
  RETURNING s.id
)
UPDATE programme_journey_step js
   SET name = r.new_name
  FROM renamed r, programme_journey j
 WHERE j.id = js.journey_id AND j.template_code = 'iso27001-2022'
   AND js.code = r.code AND js.name = r.old_name;
