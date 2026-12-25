-- 0500_op382_control_test_ai_features.sql
--
-- Migration: 0500_op382_control_test_ai_features
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feat/placeholders-6
--
-- [OP-382] Registers the two control-testing AI features in the AI-Act
-- inventory (ai_feature_registry, 0415).
--
-- POST /control-testing/checklists/generate and /scripts/generate stored a
-- fixed checklist and a fixed script, marked as AI-generated, and never
-- called a model. They now go through aiCompleteGoverned with the feature
-- keys below. Both keep the output as a draft for the tester (human in the
-- loop) and persist it; neither processes personal data. Same risk class
-- as ai.test_plan, the closest existing feature.

INSERT INTO ai_feature_registry (
  feature_key, module, title_de, title_en, purpose_de,
  ai_act_risk_class, risk_class_rationale,
  transparency_required, human_in_the_loop, persists_output,
  processes_personal_data, api_path
) VALUES
 ('control_testing.generate_checklist', 'ics',
  'Kontroll-Testcheckliste erzeugen', 'Generate control test checklist',
  'Entwirft Prüffragen zu einer internen Kontrolle aus ihrer Beschreibung.',
  'limited',
  'Draft checklist for the tester; it is stored as a draft and only used once a tester works through it.',
  true, true, true, false, '/api/v1/control-testing/checklists/generate'),
 ('control_testing.generate_script', 'ics',
  'Kontroll-Testablauf erzeugen', 'Generate control test procedure',
  'Entwirft Prüfschritte mit erwartetem Ergebnis zu einer internen Kontrolle.',
  'limited',
  'Draft procedure for the tester; it is stored as a draft and does not run by itself.',
  true, true, true, false, '/api/v1/control-testing/scripts/generate')
ON CONFLICT (feature_key) DO NOTHING;
