-- =============================================================================
-- ARCTOS demo data seed 21 -- policy distribution, acknowledgement and
-- document read confirmations (OP-317)
--
-- scripts/audit-demo-coverage.mjs measured these as read by the product and
-- written by no seed:
--
--   acknowledgment          named in 31 files: document read confirmations,
--                           the process portal's "Kenntnisnahme"
--   policy_distribution     read by  8 API routes
--   policy_acknowledgment   read by the compliance, overdue and export views
--
-- Built on the tenant's own policy documents (seed_demo_08, seed_demo_14) and
-- its ten fixed personas. The platform admin accounts that seed_demo_00 also
-- grants access are left out: their ids are random per database.
--
-- Four distributions, one per state the product knows:
--   * Informationssicherheitsrichtlinie  active, with a quiz, deadline passed:
--     7 acknowledged, 1 failed the quiz, 2 overdue
--   * KI-Nutzungsrichtlinie v3           active, no quiz: 4 acknowledged, 6 open
--   * Zugriffskontrollrichtlinie         closed: all 10 acknowledged
--   * Datenklassifizierungsrichtlinie    draft, not yet distributed
--
-- Every acknowledged row carries the checksum the acknowledge route computes
-- (api/v1/policies/my-pending/[distId]/acknowledge, hash version 2): an
-- unkeyed SHA-512 over the evidence fields joined by U+001F, with the
-- document hash taken the same way -- the attached file first, then the
-- version text, then the document text. The route's own comment explains
-- what that checksum is and is not; the point here is only that a seeded row
-- must not be the one row whose checksum does not match. Checked by
-- recomputing it in Node exactly as the route does.
--
-- The client recorded for a demo confirmation is a neutral placeholder, not a
-- real browser identification string.
--
-- Depends on: seed_demo_00 (personas), seed_demo_08 and seed_demo_14
-- (documents and versions).
-- Idempotent: fixed distribution ids; acknowledgements by their unique key.
-- Deterministic ids: e2100000-0000-4000-8000-00000000NNNN
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', true);
SELECT set_config('app.current_user_email', 'demo.ciso@arctos.dev', true);
SELECT set_config('app.current_user_name', 'Sarah Mueller', true);

-- -----------------------------------------------------------------------------
-- Distributions
-- -----------------------------------------------------------------------------
INSERT INTO policy_distribution
  (id, org_id, document_id, document_version, title, target_scope, deadline,
   is_mandatory, requires_quiz, quiz_pass_threshold, quiz_questions,
   reminder_days_before, status, distributed_at, distributed_by, created_by)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.doc::uuid, v.ver, v.title,
       jsonb_build_object('userIds', jsonb_build_array(
         '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
         'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01',
         'a7b8c9d0-e1f2-3456-0123-789abcdef012', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
         'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 'd0e1f2a3-b4c5-6789-3456-abcdef012345',
         'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'),
         'allUsers', false),
       v.deadline::timestamptz, true, v.quiz, 80, v.questions::jsonb,
       '[7, 3, 1]'::jsonb, v.status, v.dist_at::timestamptz,
       CASE WHEN v.dist_at IS NOT NULL THEN '8c148f0a-f558-4a9f-8886-a3d7096da6cf'::uuid END,
       '8c148f0a-f558-4a9f-8886-a3d7096da6cf'
FROM (VALUES
  ('e2100000-0000-4000-8000-000000000001', 'd0000000-0000-0000-0000-000000000b01', 1,
   'Informationssicherheitsrichtlinie: Kenntnisnahme 2026',
   '2026-03-15 23:59:59+00', true,
   '[{"question": "Wem melden Sie einen vermuteten Sicherheitsvorfall zuerst?", "options": ["Der Geschaeftsfuehrung", "Dem Informationssicherheitsteam ueber die Vorfallmeldung", "Niemandem, bis er bestaetigt ist"], "correctIndex": 1},
     {"question": "Wie lange darf ein Arbeitsplatz unbeaufsichtigt entsperrt bleiben?", "options": ["Gar nicht", "Bis zu 15 Minuten", "Bis Feierabend"], "correctIndex": 0},
     {"question": "Duerfen dienstliche Daten auf privaten Speichermedien abgelegt werden?", "options": ["Ja, wenn verschluesselt", "Nur mit Freigabe der Fuehrungskraft", "Nein"], "correctIndex": 2}]',
   'active', '2026-02-01 08:00:00+00'),
  ('e2100000-0000-4000-8000-000000000002', 'd0000000-0000-0000-0000-000000001451', 3,
   'KI-Nutzungsrichtlinie v3: Kenntnisnahme',
   '2026-11-30 23:59:59+00', false, '[]', 'active', '2026-09-20 08:00:00+00'),
  ('e2100000-0000-4000-8000-000000000003', 'd0000000-0000-0000-0000-000000000b02', 1,
   'Zugriffskontrollrichtlinie: Kenntnisnahme 2025',
   '2025-11-30 23:59:59+00', false, '[]', 'closed', '2025-10-15 08:00:00+00'),
  ('e2100000-0000-4000-8000-000000000004', 'd0000000-0000-0000-0000-000000000b08', 1,
   'Datenklassifizierungsrichtlinie: Kenntnisnahme (Entwurf)',
   '2027-01-31 23:59:59+00', false, '[]', 'draft', NULL)
) AS v(id, doc, ver, title, deadline, quiz, questions, status, dist_at)
WHERE EXISTS (SELECT 1 FROM document d WHERE d.id = v.doc::uuid)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Acknowledgements. Persona order is fixed; the plan per distribution says
-- how many have acknowledged, failed the quiz or are still open.
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS seed21_ack;
CREATE TEMP TABLE seed21_ack AS
WITH persona(n, user_id) AS (VALUES
  (1, '8c148f0a-f558-4a9f-8886-a3d7096da6cf'::uuid), (2, 'd4e5f6a7-b8c9-0123-def0-456789abcdef'::uuid),
  (3, 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0'::uuid), (4, 'f6a7b8c9-d0e1-2345-f012-6789abcdef01'::uuid),
  (5, 'a7b8c9d0-e1f2-3456-0123-789abcdef012'::uuid), (6, 'b8c9d0e1-f2a3-4567-1234-89abcdef0123'::uuid),
  (7, 'c9d0e1f2-a3b4-5678-2345-9abcdef01234'::uuid), (8, 'd0e1f2a3-b4c5-6789-3456-abcdef012345'::uuid),
  (9, 'e1f2a3b4-c5d6-7890-4567-bcdef0123456'::uuid), (10, 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'::uuid)
),
-- the document hash exactly as the acknowledge route takes it
doc_hash AS (
  SELECT pd.id AS dist_id,
         CASE
           WHEN coalesce(dv.file_sha256, d.file_sha256) IS NOT NULL THEN coalesce(dv.file_sha256, d.file_sha256)
           WHEN dv.content IS NOT NULL AND dv.content <> '' THEN encode(digest(dv.content, 'sha256'), 'hex')
           WHEN d.content  IS NOT NULL AND d.content  <> '' THEN encode(digest(d.content, 'sha256'), 'hex')
           ELSE 'no-content'
         END AS hash,
         CASE
           WHEN coalesce(dv.file_sha256, d.file_sha256) IS NOT NULL THEN 'file'
           WHEN dv.content IS NOT NULL AND dv.content <> '' THEN 'version_content'
           WHEN d.content  IS NOT NULL AND d.content  <> '' THEN 'document_content'
           ELSE 'none'
         END AS source
  FROM policy_distribution pd
  JOIN document d ON d.id = pd.document_id
  LEFT JOIN document_version dv ON dv.document_id = d.id AND dv.version_number = pd.document_version
  WHERE pd.id IN ('e2100000-0000-4000-8000-000000000001',
                  'e2100000-0000-4000-8000-000000000002',
                  'e2100000-0000-4000-8000-000000000003')
)
SELECT pd.id AS dist_id, pd.org_id, p.user_id, p.n, pd.requires_quiz,
       h.hash AS doc_hash, h.source AS doc_source,
       CASE
         WHEN pd.id = 'e2100000-0000-4000-8000-000000000001' AND p.n <= 7  THEN 'acknowledged'
         WHEN pd.id = 'e2100000-0000-4000-8000-000000000001' AND p.n = 8   THEN 'failed_quiz'
         WHEN pd.id = 'e2100000-0000-4000-8000-000000000001'               THEN 'overdue'
         WHEN pd.id = 'e2100000-0000-4000-8000-000000000002' AND p.n <= 4  THEN 'acknowledged'
         WHEN pd.id = 'e2100000-0000-4000-8000-000000000002'               THEN 'pending'
         ELSE 'acknowledged'
       END AS status,
       date_trunc('second', pd.distributed_at + (p.n * interval '1 day') + interval '2 hours 17 minutes') AS ack_at,
       150 + p.n * 37 AS read_seconds,
       '10.20.1.' || (10 + p.n) AS ip
FROM policy_distribution pd
JOIN doc_hash h ON h.dist_id = pd.id
CROSS JOIN persona p;

INSERT INTO policy_acknowledgment
  (org_id, distribution_id, user_id, status, acknowledged_at, signature_hash,
   quiz_score, quiz_passed, read_duration_seconds, ip_address, user_agent,
   reminders_sent, signature_hash_version, document_sha256,
   document_hash_source)
SELECT a.org_id, a.dist_id, a.user_id, a.status,
       CASE WHEN a.answered THEN a.ack_at END,
       CASE WHEN a.answered THEN
         encode(digest(concat_ws(chr(31),
           'v2',
           a.user_id::text,
           a.dist_id::text,
           to_char(a.ack_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           a.doc_source,
           a.doc_hash,
           a.status,
           coalesce(a.quiz_score::text, ''),
           coalesce(a.quiz_passed::text, ''),
           a.read_seconds::text,
           a.ip,
           'ARCTOS-Demo-Client/1.0'), 'sha512'), 'hex')
       END,
       a.quiz_score, a.quiz_passed,
       CASE WHEN a.answered THEN a.read_seconds END,
       CASE WHEN a.answered THEN a.ip END,
       CASE WHEN a.answered THEN 'ARCTOS-Demo-Client/1.0' END,
       CASE WHEN a.answered THEN 0 ELSE 3 END,
       -- 2 for a computed checksum; an open row keeps the column default (1),
       -- exactly as the activate route leaves it.
       CASE WHEN a.answered THEN 2 ELSE 1 END,
       CASE WHEN a.answered AND a.doc_source <> 'none' THEN a.doc_hash END,
       CASE WHEN a.answered THEN a.doc_source END
FROM (
  SELECT s.*,
         s.status IN ('acknowledged', 'failed_quiz') AS answered,
         CASE WHEN s.requires_quiz AND s.status = 'acknowledged' THEN 100
              WHEN s.requires_quiz AND s.status = 'failed_quiz'  THEN 67 END AS quiz_score,
         CASE WHEN s.requires_quiz AND s.status = 'acknowledged' THEN true
              WHEN s.requires_quiz AND s.status = 'failed_quiz'  THEN false END AS quiz_passed
  FROM seed21_ack s
) a
ON CONFLICT DO NOTHING;

DROP TABLE IF EXISTS seed21_ack;

-- -----------------------------------------------------------------------------
-- Document read confirmations (acknowledgment). One row per document and
-- user (ack_document_user_unique). For the AI policy, three personas
-- confirmed version 2 only -- the re-confirmation case after a new version.
-- -----------------------------------------------------------------------------
INSERT INTO acknowledgment (org_id, document_id, user_id, version_acknowledged, acknowledged_at)
SELECT 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.doc::uuid, v.usr::uuid, v.ver, v.at::timestamptz
FROM (VALUES
  ('d0000000-0000-0000-0000-000000000b01', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 1, '2026-02-02 09:10:00+00'),
  ('d0000000-0000-0000-0000-000000000b01', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 1, '2026-02-03 10:05:00+00'),
  ('d0000000-0000-0000-0000-000000000b01', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 1, '2026-02-04 08:40:00+00'),
  ('d0000000-0000-0000-0000-000000000b01', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 1, '2026-02-05 14:20:00+00'),
  ('d0000000-0000-0000-0000-000000000b01', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 1, '2026-02-06 11:30:00+00'),
  ('d0000000-0000-0000-0000-000000000b01', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 1, '2026-02-07 09:00:00+00'),
  ('d0000000-0000-0000-0000-000000000b01', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 1, '2026-02-08 16:45:00+00'),
  ('d0000000-0000-0000-0000-000000000b01', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 1, '2026-02-09 13:15:00+00'),
  ('d0000000-0000-0000-0000-000000000b02', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 1, '2025-10-16 09:00:00+00'),
  ('d0000000-0000-0000-0000-000000000b02', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 1, '2025-10-17 09:30:00+00'),
  ('d0000000-0000-0000-0000-000000000b02', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 1, '2025-10-17 15:10:00+00'),
  ('d0000000-0000-0000-0000-000000000b02', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 1, '2025-10-20 10:00:00+00'),
  ('d0000000-0000-0000-0000-000000000b02', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 1, '2025-10-21 08:20:00+00'),
  ('d0000000-0000-0000-0000-000000000b02', 'e1f2a3b4-c5d6-7890-4567-bcdef0123456', 1, '2025-10-22 11:40:00+00'),
  ('d0000000-0000-0000-0000-000000000b03', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 1, '2026-03-02 09:00:00+00'),
  ('d0000000-0000-0000-0000-000000000b03', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 1, '2026-03-02 10:15:00+00'),
  ('d0000000-0000-0000-0000-000000000b03', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 1, '2026-03-03 14:00:00+00'),
  ('d0000000-0000-0000-0000-000000000b03', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 1, '2026-03-04 09:45:00+00'),
  ('d0000000-0000-0000-0000-000000000b03', 'c9d0e1f2-a3b4-5678-2345-9abcdef01234', 1, '2026-03-05 16:30:00+00'),
  ('d0000000-0000-0000-0000-000000001451', '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 3, '2026-09-21 09:00:00+00'),
  ('d0000000-0000-0000-0000-000000001451', 'd4e5f6a7-b8c9-0123-def0-456789abcdef', 3, '2026-09-22 10:30:00+00'),
  ('d0000000-0000-0000-0000-000000001451', 'e5f6a7b8-c9d0-1234-ef01-56789abcdef0', 3, '2026-09-23 08:15:00+00'),
  ('d0000000-0000-0000-0000-000000001451', 'f6a7b8c9-d0e1-2345-f012-6789abcdef01', 3, '2026-09-24 13:50:00+00'),
  ('d0000000-0000-0000-0000-000000001451', 'a7b8c9d0-e1f2-3456-0123-789abcdef012', 2, '2026-05-12 11:00:00+00'),
  ('d0000000-0000-0000-0000-000000001451', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 2, '2026-05-13 09:20:00+00'),
  ('d0000000-0000-0000-0000-000000001451', 'd0e1f2a3-b4c5-6789-3456-abcdef012345', 2, '2026-05-14 15:05:00+00')
) AS v(doc, usr, ver, at)
WHERE EXISTS (SELECT 1 FROM document d WHERE d.id = v.doc::uuid)
ON CONFLICT DO NOTHING;
