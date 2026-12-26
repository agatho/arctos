-- =============================================================================
-- ARCTOS demo data seed 69 -- marketplace (publishers, listings, versions,
-- installations, reviews), extension catalogue and community contributions
--
-- These tables are read by the product and written by no seed:
--
--   marketplace_publisher     publisher portal        (marketplace/publishers)
--   marketplace_listing       listings                (marketplace, marketplace/listings/[id])
--   marketplace_version       versions of a listing   (marketplace/listings/[id])
--   marketplace_installation  installed listings      (marketplace/installed)
--   marketplace_review        reviews of a listing    (marketplace/listings/[id])
--   community_contribution    contributions           (community/contributions)
--   extension_marketplace     extension catalogue     (extensions, extensions/marketplace)
--
-- The five marketplace_* tables and community_contribution carry org_id and
-- forced row level security: every row belongs to the demo tenant, which is
-- operator and customer of its own marketplace. All publishers, listings,
-- plugins and addresses are invented; the only host names are example.com.
--
-- Rows are shaped as the routes under /api/v1/marketplace write them:
--
--   publisher, listing, version  created by the tenant administrator (the
--                    POST routes require the role admin), so created_by is
--                    the demo administrator, not the CISO persona
--   listing.status   draft -> pending_review -> published -> deprecated, the
--                    transitions of listings/[id]/status; published_at is set
--                    for listings that reached "published"
--   install_count    one per installation row of the listing, as POST
--                    /marketplace/installations increments it (a listing is
--                    visible to its own tenant only, so the figure is 0 or 1)
--   avg_rating,      round(avg(rating), 2) and count(*) over the reviews of
--   review_count     the listing, as POST /marketplace/reviews stores them
--   installation     status "active", or "uninstalled" with uninstalled_at as
--                    DELETE /marketplace/installations/[id] leaves it
--   review           one per user and listing (unique key); a publisher
--                    response carries responded_at
--
-- Columns no route writes are set here because pages read them: the version
-- status ("approved" is what the install button of the listing page looks
-- for), is_featured and is_verified. Columns no route writes and no page
-- needs keep their default: total_earnings, helpful_count,
-- is_verified_purchase, compatibility_json.
--
-- Versions carry no package_url, package_size or checksum_sha256: there are
-- no packages behind these listings, and a declared URL would make the
-- marketplace-security-scanner worker download it once a scan is requested.
-- For the same reason no marketplace_security_scan row is seeded: a "passed"
-- scan would claim a download and a virus scan that never took place. The
-- listing that waits in "pending_review" therefore shows the real gate of the
-- status route (no scan, no publication).
--
-- Community contributions are rows as POST /community/contributions and
-- POST /community/contributions/[id]/review write them: any persona submits,
-- the administrator reviews (accepted, rejected, merged) and is stamped as
-- reviewer. cla_signed_at stays NULL and no row is "under_review": no route
-- writes either.
--
-- extension_marketplace is GLOBAL (no org_id, no row level security) and
-- needs a parent row in plugin, which is global as well and empty: no seed
-- and no migration registers a plugin. Four invented plugins are registered
-- here, by key, with the vocabulary of createPluginSchema (category,
-- execution mode "wasm"), and listed in the catalogue. They are visible to
-- every tenant of the database this seed is loaded into. Nothing executes
-- them: the platform ships no plugin runtime, installing one only creates a
-- plugin_installation row. download_count is a catalogue figure no code
-- maintains; rating and review_count keep their default, there is no review
-- table for extensions. price_monthly / price_yearly are whole euros.
--
-- NOT seeded: template_pack_item. The table is global, its parents are the
-- ten packs of migration 0146, and since OP-404 the content of a pack is the
-- requirement level of its framework catalogue (templatePackEntries): the
-- template library counts and applies those. Rows of template_pack_item are
-- returned only as "ownItems" by GET /template-packs/[id], which no page
-- calls, and the import job ignores them. Seeded rows would show up nowhere
-- and would suggest pack content that applying the pack does not create.
--
-- Depends on: seed_demo_00_platform (org, personas), migration 0539
--             (marketplace categories).
-- Idempotent: fixed ids, ON CONFLICT DO NOTHING.
-- =============================================================================

SELECT set_config('app.current_org_id', 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', true);
SELECT set_config('app.current_user_id', 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', true);

-- ── Publishers ──────────────────────────────────────────────────────────────
-- Listed newest first in the publisher portal. Slugs are unique across all
-- tenants, hence the conflict clause without a target.
INSERT INTO marketplace_publisher
  (id, org_id, name, slug, description, website_url, logo_url, contact_email,
   is_verified, created_by, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.name, v.slug, v.description,
       v.website_url, NULL, v.contact_email, v.is_verified,
       'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', v.created_at::timestamptz, v.created_at::timestamptz
FROM (VALUES
  ('69000000-0000-4000-8000-000000000001', 'Nordlicht Compliance Werkstatt GmbH',
   'nordlicht-compliance-werkstatt',
   'Beratungshaus aus Flensburg mit Schwerpunkt Informationssicherheit im Mittelstand. Veröffentlicht Workflows, Zuordnungstabellen und Branchenpakete, die aus Kundenprojekten zu NIS-2 und ISO 27001 entstanden sind.',
   'https://nordlicht.example.com', 'marktplatz@nordlicht.example.com', true,
   '2026-05-11 10:20:00+02'),
  ('69000000-0000-4000-8000-000000000002', 'Fuchsbau Integrationen UG',
   'fuchsbau-integrationen',
   'Kleines Entwicklerteam, das Konnektoren zwischen GRC-Plattformen und Ticket-, Personal- und Inventarsystemen baut. Support auf Deutsch, Reaktionszeit ein Werktag.',
   'https://fuchsbau.example.com', 'support@fuchsbau.example.com', true,
   '2026-06-03 14:05:00+02'),
  ('69000000-0000-4000-8000-000000000003', 'Kranich Analytics',
   'kranich-analytics',
   'Freiberufliches Duo für Kennzahlen und Berichtswesen. Dashboards und Berichtsvorlagen für Vorstand, Aufsichtsrat und Prüfungsausschuss.',
   'https://kranich.example.com', 'hallo@kranich.example.com', false,
   '2026-07-21 09:40:00+02'),
  ('69000000-0000-4000-8000-000000000004', 'Lindenhof Datenschutzberatung',
   'lindenhof-datenschutzberatung',
   'Externe Datenschutzbeauftragte für Industrie und Handel. Stellt Vorlagen für Datenschutz-Folgenabschätzungen, Löschkonzepte und Auftragsverarbeitung bereit.',
   'https://lindenhof.example.com', 'kontakt@lindenhof.example.com', false,
   '2026-09-08 11:15:00+02')
) AS v(id, name, slug, description, website_url, contact_email, is_verified, created_at)
ON CONFLICT DO NOTHING;

-- ── Listings ────────────────────────────────────────────────────────────────
-- The marketplace page lists status "published" (five rows). One listing
-- waits for review, one is a draft, one is deprecated. The category is
-- resolved by its slug (migration 0539). install_count, avg_rating and
-- review_count match the installations and reviews below.
INSERT INTO marketplace_listing
  (id, org_id, publisher_id, category_id, name, slug, summary, description, tags,
   status, is_featured, is_verified, price_type, price_amount, price_currency,
   install_count, avg_rating, review_count, minimum_version, support_url,
   documentation_url, created_by, published_at, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.publisher_id::uuid, c.id,
       v.name, v.slug, v.summary, v.description, v.tags::jsonb,
       v.status::marketplace_listing_status, v.is_featured, v.is_verified,
       v.price_type, v.price_amount::numeric, 'EUR',
       v.install_count, v.avg_rating::numeric, v.review_count, '0.1.0',
       v.support_url, v.documentation_url,
       'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', v.published_at::timestamptz,
       v.created_at::timestamptz, v.updated_at::timestamptz
FROM (VALUES
  -- Workflow, published, featured: three reviews, installed
  ('69000000-0000-4000-8000-000000000101', '69000000-0000-4000-8000-000000000001', 'workflow',
   'NIS-2-Meldewege', 'nis2-meldewege',
   'Dreistufiger Meldeworkflow für erhebliche Sicherheitsvorfälle: Frühwarnung nach 24 Stunden, Meldung nach 72 Stunden, Abschlussbericht nach einem Monat.',
   'Das Paket legt für jeden als erheblich eingestuften Vorfall drei Aufgaben mit Fristen an und weist sie der Rolle zu, die im Vorfall als meldeverantwortlich hinterlegt ist. Jede Stufe hat eine eigene Checkliste mit den Angaben, die die Meldung enthalten muss. Läuft eine Frist in weniger als sechs Stunden ab, wird die Geschäftsleitung benachrichtigt. Die Fristen lassen sich je Gesellschaft anpassen, etwa wenn ein Konzernunternehmen zusätzlich an eine Branchenaufsicht meldet.',
   '["NIS-2", "Vorfallmeldung", "Fristen", "ISMS"]',
   'published', true, true, 'free', NULL, 1, '4.67', 3,
   'https://nordlicht.example.com/support', 'https://nordlicht.example.com/doku/nis2-meldewege',
   '2026-06-16 10:00:00+02', '2026-06-09 15:30:00+02', '2026-12-02 09:10:00+01'),
  -- Connector, published, paid: two reviews, installed
  ('69000000-0000-4000-8000-000000000102', '69000000-0000-4000-8000-000000000002', 'connector',
   'Ticketbrücke', 'fuchsbau-ticketbruecke',
   'Gleicht Maßnahmen und Feststellungen mit dem Ticketsystem der IT ab: Statusänderungen wandern in beide Richtungen, Nachweise werden am Ticket verlinkt.',
   'Für jede Maßnahme, die einer IT-Rolle zugewiesen ist, legt der Konnektor ein Ticket im angebundenen System an und hält Status, Fälligkeit und Bearbeiter synchron. Wird das Ticket geschlossen, wechselt die Maßnahme in den Status „umgesetzt“ und wartet auf die Wirksamkeitsprüfung. Unterstützt werden Ticketsysteme mit REST-Schnittstelle und Token-Anmeldung. Die Zuordnung der Statuswerte wird bei der Einrichtung festgelegt. Preis je Mandant und Monat.',
   '["Konnektor", "Tickets", "Maßnahmen", "Synchronisation"]',
   'published', false, true, 'paid', '49.00', 1, '3.50', 2,
   'https://fuchsbau.example.com/support', 'https://fuchsbau.example.com/doku/ticketbruecke',
   '2026-08-12 09:30:00+02', '2026-08-04 13:20:00+02', '2026-12-10 16:40:00+01'),
  -- Report, published: one critical review, installed and removed again
  ('69000000-0000-4000-8000-000000000103', '69000000-0000-4000-8000-000000000003', 'report',
   'ISMS-Bericht für die Geschäftsleitung', 'isms-bericht-geschaeftsleitung',
   'Quartalsbericht auf vier Seiten: Risikolage, Stand der Maßnahmen, Vorfälle, offene Feststellungen aus Audits.',
   'Die Vorlage fasst die Kennzahlen zusammen, die eine Geschäftsleitung für die Managementbewertung nach ISO 27001 Abschnitt 9.3 braucht. Jede Seite beginnt mit einer Ampel und zwei Sätzen Einordnung, die Zahlen stehen darunter. Der Bericht ist für den Druck auf A4 gesetzt.',
   '["Bericht", "Managementbewertung", "ISO 27001", "Kennzahlen"]',
   'published', false, false, 'free', NULL, 1, '2.00', 1,
   'https://kranich.example.com/kontakt', NULL,
   '2026-09-22 11:00:00+02', '2026-09-15 10:05:00+02', '2026-12-09 08:30:00+01'),
  -- Dashboard, published, featured, freemium: one review, installed
  ('69000000-0000-4000-8000-000000000104', '69000000-0000-4000-8000-000000000003', 'dashboard',
   'Lieferanten-Risikoübersicht', 'lieferanten-risikouebersicht',
   'Dashboard für das Lieferantenmanagement: kritische Dienstleister, fällige Bewertungen, auslaufende Zertifikate und Verträge ohne Sicherheitsanhang.',
   'Sechs Kacheln zeigen, wo im Lieferantenbestand Handlungsbedarf besteht. Die Übersicht der kritischen Dienstleister ist nach Restrisiko sortiert, die Liste der auslaufenden Zertifikate reicht neunzig Tage in die Zukunft. Die Grundversion ist kostenlos. Die erweiterte Version ergänzt Konzentrationsrisiken je Land und Unterauftragnehmer.',
   '["Dashboard", "Lieferanten", "TPRM", "Zertifikate"]',
   'published', true, false, 'freemium', NULL, 1, '4.00', 1,
   'https://kranich.example.com/kontakt', 'https://kranich.example.com/doku/lieferanten',
   '2026-11-05 10:00:00+01', '2026-10-27 14:45:00+01', '2026-12-08 13:20:00+01'),
  -- Template, published: two reviews, installed
  ('69000000-0000-4000-8000-000000000105', '69000000-0000-4000-8000-000000000004', 'template',
   'Vorlagenpaket Datenschutz-Folgenabschätzung', 'vorlagenpaket-dsfa',
   'Schwellwertprüfung, Risikobewertung und Maßnahmenplan für Datenschutz-Folgenabschätzungen nach Art. 35 DSGVO, mit ausgefüllten Beispielen.',
   'Das Paket enthält eine Schwellwertprüfung mit neun Fragen, eine Vorlage für die Beschreibung der Verarbeitung, einen Risikokatalog für Betroffene und einen Maßnahmenplan. Drei ausgefüllte Beispiele zeigen, wie viel Text genügt: Videoüberwachung im Lager, Bewerberauswahl mit Eignungstest, Auswertung von Maschinendaten mit Personenbezug.',
   '["DSGVO", "DSFA", "Vorlage", "Datenschutz"]',
   'published', false, false, 'free', NULL, 1, '4.50', 2,
   'https://lindenhof.example.com/kontakt', 'https://lindenhof.example.com/doku/dsfa',
   '2026-10-01 09:00:00+02', '2026-09-24 16:10:00+02', '2026-11-27 10:15:00+01'),
  -- Industry pack, submitted for review: no scan yet, so not publishable
  ('69000000-0000-4000-8000-000000000106', '69000000-0000-4000-8000-000000000001', 'industry_pack',
   'Branchenpaket Maschinen- und Anlagenbau', 'branchenpaket-maschinenbau',
   'Risikokatalog, Kontrollsatz und Prozessvorlagen für Hersteller von Maschinen mit vernetzter Steuerung.',
   'Das Paket bündelt 42 typische Risiken aus Entwicklung, Fertigung und Service, einen darauf abgestimmten Kontrollsatz und Prozessvorlagen für Fernwartung, Software-Updates im Feld und den Umgang mit gemeldeten Schwachstellen. Die Inhalte orientieren sich an IEC 62443 und an den Sicherheitsanforderungen der Maschinenverordnung.',
   '["Branchenpaket", "Maschinenbau", "IEC 62443", "Produktsicherheit"]',
   'pending_review', false, false, 'paid', '390.00', 0, '0.00', 0,
   'https://nordlicht.example.com/support', NULL,
   NULL, '2026-12-11 11:30:00+01', '2026-12-15 09:00:00+01'),
  -- AI prompt collection, still a draft
  ('69000000-0000-4000-8000-000000000107', '69000000-0000-4000-8000-000000000002', 'ai_prompt',
   'Prompt-Sammlung Kontrolltests', 'prompt-sammlung-kontrolltests',
   'Zwölf Prompts, die aus einer Kontrollbeschreibung Prüfschritte, Stichprobenumfang und erwartete Nachweise ableiten.',
   NULL,
   '["KI", "Kontrolltest", "Prüfschritte"]',
   'draft', false, false, 'free', NULL, 0, '0.00', 0,
   NULL, NULL,
   NULL, '2026-12-16 15:50:00+01', '2026-12-16 15:50:00+01'),
  -- Framework mapping, withdrawn by its publisher
  ('69000000-0000-4000-8000-000000000108', '69000000-0000-4000-8000-000000000001', 'framework',
   'Zuordnungstabelle Kundenanforderungen Automobil', 'zuordnung-kundenanforderungen-automobil',
   'Ordnet typische Sicherheitsanforderungen aus Lieferverträgen der Automobilindustrie den Kontrollen der ISO 27001 zu.',
   'Die Tabelle wird nicht mehr gepflegt. Die Zuordnungen sind in das Branchenpaket Maschinen- und Anlagenbau eingeflossen.',
   '["Zuordnung", "Automobil", "ISO 27001"]',
   'deprecated', false, false, 'free', NULL, 0, '0.00', 0,
   'https://nordlicht.example.com/support', NULL,
   '2026-05-20 10:00:00+02', '2026-05-13 09:25:00+02', '2026-11-30 17:00:00+01')
) AS v(id, publisher_id, category_slug, name, slug, summary, description, tags,
       status, is_featured, is_verified, price_type, price_amount,
       install_count, avg_rating, review_count, support_url, documentation_url,
       published_at, created_at, updated_at)
JOIN marketplace_category c ON c.slug = v.category_slug
JOIN marketplace_publisher p ON p.id = v.publisher_id::uuid
ON CONFLICT DO NOTHING;

-- ── Versions ────────────────────────────────────────────────────────────────
-- Listed newest first (created_at). The install button of the listing page
-- takes the first "approved" version of that order.
INSERT INTO marketplace_version
  (id, org_id, listing_id, version, release_notes, status, created_by,
   published_at, created_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', l.id, v.version, v.release_notes,
       v.status::marketplace_version_status, 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768',
       v.published_at::timestamptz, v.created_at::timestamptz
FROM (VALUES
  -- NIS-2 reporting workflow
  ('69000000-0000-4000-8000-000000000201', '69000000-0000-4000-8000-000000000101', '1.0.0',
   'Erste Fassung mit den drei Meldestufen und den Checklisten je Stufe.',
   'deprecated', '2026-06-16 10:00:00+02', '2026-06-09 15:40:00+02'),
  ('69000000-0000-4000-8000-000000000202', '69000000-0000-4000-8000-000000000101', '1.1.0',
   'Fristen je Gesellschaft einstellbar. Benachrichtigung der Geschäftsleitung, wenn eine Frist in weniger als sechs Stunden abläuft.',
   'approved', '2026-09-03 09:00:00+02', '2026-08-28 14:10:00+02'),
  ('69000000-0000-4000-8000-000000000203', '69000000-0000-4000-8000-000000000101', '1.2.0',
   'Checklisten an die endgültige Fassung des Umsetzungsgesetzes angepasst. Neue Aufgabe für die Unterrichtung betroffener Kunden.',
   'approved', '2026-11-12 09:00:00+01', '2026-11-06 11:25:00+01'),
  -- Ticket connector
  ('69000000-0000-4000-8000-000000000204', '69000000-0000-4000-8000-000000000102', '2.3.0',
   'Synchronisation von Fälligkeit und Bearbeiter. Nachweise werden am Ticket verlinkt.',
   'approved', '2026-08-12 09:30:00+02', '2026-08-04 13:30:00+02'),
  ('69000000-0000-4000-8000-000000000205', '69000000-0000-4000-8000-000000000102', '2.4.0',
   'Statuszuordnung frei einstellbar. Fehlgeschlagene Abgleiche werden dreimal wiederholt und danach im Protokoll ausgewiesen.',
   'approved', '2026-11-19 10:00:00+01', '2026-11-13 16:00:00+01'),
  ('69000000-0000-4000-8000-000000000206', '69000000-0000-4000-8000-000000000102', '2.5.0',
   'Abgleich auch für Feststellungen aus Audits. Tickets lassen sich je Gesellschaft in getrennte Projekte schreiben.',
   'under_review', NULL, '2026-12-14 10:45:00+01'),
  -- Management report
  ('69000000-0000-4000-8000-000000000207', '69000000-0000-4000-8000-000000000103', '1.0.0',
   'Erste Fassung: vier Seiten, Ampel je Themenfeld.',
   'approved', '2026-09-22 11:00:00+02', '2026-09-15 10:15:00+02'),
  -- Supplier dashboard
  ('69000000-0000-4000-8000-000000000208', '69000000-0000-4000-8000-000000000104', '0.9.0',
   'Vorabversion mit vier Kacheln.',
   'approved', '2026-11-05 10:00:00+01', '2026-10-27 14:55:00+01'),
  ('69000000-0000-4000-8000-000000000209', '69000000-0000-4000-8000-000000000104', '1.0.0',
   'Zwei weitere Kacheln: auslaufende Zertifikate und Verträge ohne Sicherheitsanhang.',
   'approved', '2026-11-26 10:00:00+01', '2026-11-20 09:35:00+01'),
  -- DPIA template pack
  ('69000000-0000-4000-8000-000000000210', '69000000-0000-4000-8000-000000000105', '1.0.0',
   'Schwellwertprüfung, Risikokatalog, Maßnahmenplan und drei ausgefüllte Beispiele.',
   'approved', '2026-10-01 09:00:00+02', '2026-09-24 16:20:00+02'),
  ('69000000-0000-4000-8000-000000000211', '69000000-0000-4000-8000-000000000105', '1.1.0',
   'Viertes Beispiel: Einsatz eines KI-Assistenten im Kundendienst.',
   'rejected', NULL, '2026-12-01 13:05:00+01'),
  -- Industry pack, waiting for review
  ('69000000-0000-4000-8000-000000000212', '69000000-0000-4000-8000-000000000106', '1.0.0',
   'Erste Fassung: 42 Risiken, Kontrollsatz, drei Prozessvorlagen.',
   'under_review', NULL, '2026-12-11 11:40:00+01'),
  -- Prompt collection, draft
  ('69000000-0000-4000-8000-000000000213', '69000000-0000-4000-8000-000000000107', '0.1.0',
   NULL,
   'draft', NULL, '2026-12-16 15:55:00+01'),
  -- Framework mapping, withdrawn
  ('69000000-0000-4000-8000-000000000214', '69000000-0000-4000-8000-000000000108', '1.0.0',
   'Zuordnung von 61 Anforderungen.',
   'deprecated', '2026-05-20 10:00:00+02', '2026-05-13 09:35:00+02')
) AS v(id, listing_id, version, release_notes, status, published_at, created_at)
JOIN marketplace_listing l ON l.id = v.listing_id::uuid
ON CONFLICT DO NOTHING;

-- ── Installations ───────────────────────────────────────────────────────────
-- One per listing (unique key org_id, listing_id). The installed page shows
-- status "active": four rows. The report was removed again after a week.
INSERT INTO marketplace_installation
  (id, org_id, listing_id, version_id, installed_by, status, config_json,
   auto_update, installed_at, updated_at, uninstalled_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', mv.listing_id, mv.id,
       'f22a4bc0-0147-4c0d-a02f-98cf65f1e768', v.status, v.config_json::jsonb,
       v.auto_update, v.installed_at::timestamptz,
       coalesce(v.uninstalled_at, v.installed_at)::timestamptz, v.uninstalled_at::timestamptz
FROM (VALUES
  ('69000000-0000-4000-8000-000000000301', '69000000-0000-4000-8000-000000000210',
   'active', '{}', true, '2026-10-14 09:20:00+02', NULL),
  ('69000000-0000-4000-8000-000000000302', '69000000-0000-4000-8000-000000000203',
   'active', '{}', true, '2026-11-18 14:05:00+01', NULL),
  ('69000000-0000-4000-8000-000000000303', '69000000-0000-4000-8000-000000000205',
   'active', '{"baseUrl": "https://tickets.example.com/api", "projectKey": "ISMS", "syncIntervalMinutes": 15}',
   false, '2026-11-25 10:30:00+01', NULL),
  ('69000000-0000-4000-8000-000000000304', '69000000-0000-4000-8000-000000000209',
   'active', '{}', true, '2026-12-03 11:45:00+01', NULL),
  ('69000000-0000-4000-8000-000000000305', '69000000-0000-4000-8000-000000000207',
   'uninstalled', '{}', true, '2026-12-02 15:10:00+01', '2026-12-09 08:30:00+01')
) AS v(id, version_id, status, config_json, auto_update, installed_at, uninstalled_at)
JOIN marketplace_version mv ON mv.id = v.version_id::uuid
ON CONFLICT DO NOTHING;

-- ── Reviews ─────────────────────────────────────────────────────────────────
-- One per user and listing (unique key user_id, listing_id). Listed newest
-- first on the listing page; three carry a response of the publisher.
INSERT INTO marketplace_review
  (id, org_id, listing_id, user_id, rating, title, body, publisher_response,
   responded_at, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', l.id, v.user_id::uuid, v.rating,
       v.title, v.body, v.publisher_response, v.responded_at::timestamptz,
       v.created_at::timestamptz, coalesce(v.responded_at, v.created_at)::timestamptz
FROM (VALUES
  -- NIS-2 reporting workflow: 5, 4, 5
  ('69000000-0000-4000-8000-000000000401', '69000000-0000-4000-8000-000000000101',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 5,
   'Hat uns in der ersten Übung eine Stunde gespart',
   'Wir haben das Paket vor der Notfallübung im November eingespielt. Die drei Aufgaben standen sofort mit den richtigen Fristen da, niemand musste nachrechnen. Die Checkliste für die 72-Stunden-Meldung deckt genau die Angaben ab, nach denen das Meldeformular fragt.',
   NULL, NULL, '2026-11-24 16:20:00+01'),
  ('69000000-0000-4000-8000-000000000402', '69000000-0000-4000-8000-000000000101',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', 4,
   'Gut durchdacht, Konzernfall braucht Nacharbeit',
   'Für eine einzelne Gesellschaft passt alles. Bei einem Vorfall, der zwei Gesellschaften betrifft, entstehen die Aufgaben doppelt und müssen von Hand zusammengeführt werden. Das sollte der Workflow erkennen.',
   'Danke für den Hinweis. Die Zusammenführung bei Vorfällen über mehrere Gesellschaften ist für Version 1.3 eingeplant.',
   '2026-12-02 09:10:00+01', '2026-11-28 10:05:00+01'),
  ('69000000-0000-4000-8000-000000000403', '69000000-0000-4000-8000-000000000101',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 5,
   'Die Eskalation kurz vor Fristablauf ist Gold wert',
   'Im Bereitschaftsdienst geht eine Frist schnell unter. Die Benachrichtigung sechs Stunden vor Ablauf kam bei uns im Test zuverlässig an, auch am Wochenende.',
   NULL, NULL, '2026-11-20 08:40:00+01'),
  -- Ticket connector: 4, 3
  ('69000000-0000-4000-8000-000000000404', '69000000-0000-4000-8000-000000000102',
   'b8c9d0e1-f2a3-4567-1234-89abcdef0123', 4,
   'Läuft stabil, Einrichtung dauert einen Nachmittag',
   'Seit der Installation sind 37 Maßnahmen als Tickets bei der IT gelandet, ohne dass jemand etwas doppelt pflegt. Die Zuordnung der Statuswerte muss man sich vorher gut überlegen, nachträglich ändern ist mühsam.',
   NULL, NULL, '2026-12-04 13:15:00+01'),
  ('69000000-0000-4000-8000-000000000405', '69000000-0000-4000-8000-000000000102',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 3,
   'Macht, was es soll – der Preis ist sportlich',
   'Technisch gibt es wenig auszusetzen. 49 Euro im Monat je Mandant summieren sich in einem Konzern mit vielen Gesellschaften aber schnell. Ein Staffelpreis wäre angemessen.',
   'Verstanden. Ab zehn Mandanten bieten wir einen Konzernpreis an, bitte melden Sie sich beim Support.',
   '2026-12-10 16:40:00+01', '2026-12-08 09:50:00+01'),
  -- Management report: 2
  ('69000000-0000-4000-8000-000000000406', '69000000-0000-4000-8000-000000000103',
   '8c148f0a-f558-4a9f-8886-a3d7096da6cf', 2,
   'Für unsere Geschäftsleitung zu grob',
   'Die Ampeln sind hübsch, aber die Schwellenwerte lassen sich nicht ändern, und der Bericht kennt keine Gesellschaften. Für einen Konzernbericht mussten wir alles von Hand zusammenstellen. Wir haben die Vorlage wieder entfernt.',
   'Schade, dass es nicht gepasst hat. Einstellbare Schwellenwerte kommen mit der nächsten Version, eine Konzernsicht prüfen wir.',
   '2026-12-09 17:30:00+01', '2026-12-09 08:25:00+01'),
  -- Supplier dashboard: 4
  ('69000000-0000-4000-8000-000000000407', '69000000-0000-4000-8000-000000000104',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', 4,
   'Endlich sieht man die auslaufenden Zertifikate',
   'Die Kachel mit den Zertifikaten, die in den nächsten neunzig Tagen auslaufen, war der Grund für die Installation. Zwei hätten wir sonst übersehen. Ein Export nach Excel fehlt noch.',
   NULL, NULL, '2026-12-08 13:20:00+01'),
  -- DPIA template pack: 5, 4
  ('69000000-0000-4000-8000-000000000408', '69000000-0000-4000-8000-000000000105',
   'd0e1f2a3-b4c5-6789-3456-abcdef012345', 5,
   'Die Beispiele machen den Unterschied',
   'Vorlagen für die Folgenabschätzung gibt es viele. Hier zeigen drei ausgefüllte Beispiele, wie ausführlich eine Beschreibung sein muss und wo ein Satz genügt. Die Fachbereiche füllen die Schwellwertprüfung inzwischen selbst aus.',
   NULL, NULL, '2026-11-03 11:30:00+01'),
  ('69000000-0000-4000-8000-000000000409', '69000000-0000-4000-8000-000000000105',
   'd4e5f6a7-b8c9-0123-def0-456789abcdef', 4,
   'Solide Grundlage',
   'Der Risikokatalog für Betroffene ist vollständig und verständlich formuliert. Ein Beispiel zu KI-gestützten Verfahren würde das Paket abrunden.',
   NULL, NULL, '2026-11-27 10:15:00+01')
) AS v(id, listing_id, user_id, rating, title, body, publisher_response, responded_at, created_at)
JOIN marketplace_listing l ON l.id = v.listing_id::uuid
ON CONFLICT DO NOTHING;

-- ── Community contributions ─────────────────────────────────────────────────
-- Listed newest first. Two are still "submitted"; the others were reviewed by
-- the administrator, who is stamped as reviewer by the review route.
INSERT INTO community_contribution
  (id, org_id, contributor_id, contribution_type, title, description, repository_url,
   pr_url, status, review_notes, reviewed_by, reviewed_at, created_at, updated_at)
SELECT v.id::uuid, 'ccc4cc1c-4b09-499c-8420-ebd8da655cd7', v.contributor_id::uuid,
       v.contribution_type::contribution_type, v.title, v.description, v.repository_url,
       v.pr_url, v.status::contribution_status, v.review_notes,
       CASE WHEN v.reviewed_at IS NOT NULL
            THEN 'f22a4bc0-0147-4c0d-a02f-98cf65f1e768'::uuid END,
       v.reviewed_at::timestamptz, v.created_at::timestamptz,
       coalesce(v.reviewed_at, v.created_at)::timestamptz
FROM (VALUES
  ('69000000-0000-4000-8000-000000000501', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'template', 'Vorlage: Wiederanlaufplan für Fertigungsleitsysteme',
   'Wiederanlaufplan in zwölf Schritten für den Ausfall eines Fertigungsleitsystems, mit Rollen, Entscheidungspunkten und einer Checkliste für den Parallelbetrieb auf Papier. Entstanden aus unserer Übung im Werk Süd.',
   'https://git.example.com/arctos-community/vorlagen',
   'https://git.example.com/arctos-community/vorlagen/pulls/41',
   'merged', 'Übernommen. Die Rollenbezeichnungen wurden an die Standardrollen der Plattform angeglichen.',
   '2026-10-12 14:30:00+02', '2026-09-29 10:15:00+02'),
  ('69000000-0000-4000-8000-000000000502', 'd0e1f2a3-b4c5-6789-3456-abcdef012345',
   'translation', 'Deutsche Übersetzung der Hilfetexte im Datenschutzmodul',
   'Die Hilfetexte zu Verarbeitungsverzeichnis, Betroffenenanfragen und Datenpannen lagen nur auf Englisch vor. 148 Texte übersetzt, Fachbegriffe an den Wortlaut der DSGVO angeglichen.',
   'https://git.example.com/arctos-community/uebersetzungen',
   'https://git.example.com/arctos-community/uebersetzungen/pulls/17',
   'merged', 'Vielen Dank. Zwei Begriffe („Verantwortlicher“, „Auftragsverarbeiter“) wurden plattformweit vereinheitlicht.',
   '2026-11-04 09:20:00+01', '2026-10-21 16:40:00+02'),
  ('69000000-0000-4000-8000-000000000503', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   'framework', 'Zuordnung NIS-2-Maßnahmen zu ISO 27001 Anhang A',
   'Zuordnungstabelle der zehn Maßnahmenbereiche aus § 30 BSIG zu den Kontrollen des Anhangs A, mit Begründung je Zuordnung und einer Spalte für Lücken, die ISO 27001 nicht abdeckt.',
   'https://git.example.com/arctos-community/zuordnungen',
   'https://git.example.com/arctos-community/zuordnungen/pulls/9',
   'accepted', 'Fachlich geprüft und angenommen. Wird mit dem nächsten Katalogstand ausgeliefert.',
   '2026-11-26 11:00:00+01', '2026-11-10 13:25:00+01'),
  ('69000000-0000-4000-8000-000000000504', 'b8c9d0e1-f2a3-4567-1234-89abcdef0123',
   'plugin', 'Plugin: Schwachstellenmeldungen aus dem Scanner als Feststellungen',
   'Liest die Ergebnisse des Schwachstellenscanners ein und legt für kritische Befunde Feststellungen an. Läuft bisher als nativer Prozess neben dem Worker.',
   'https://git.example.com/arctos-community/plugins',
   'https://git.example.com/arctos-community/plugins/pulls/23',
   'rejected', 'Abgelehnt in dieser Form: Plugins mit nativer Ausführung werden nicht aufgenommen. Bitte als WASM-Modul neu einreichen.',
   '2026-12-01 15:45:00+01', '2026-11-19 09:05:00+01'),
  ('69000000-0000-4000-8000-000000000505', '8c148f0a-f558-4a9f-8886-a3d7096da6cf',
   'feature', 'Vorfälle über mehrere Gesellschaften zusammenführen',
   'Betrifft ein Sicherheitsvorfall mehrere Gesellschaften, entsteht heute je Gesellschaft ein eigener Vorfall mit eigenen Meldefristen. Vorschlag: ein führender Vorfall, dem die anderen zugeordnet werden, mit gemeinsamer Zeitleiste.',
   NULL, NULL,
   'submitted', NULL, NULL, '2026-12-07 10:30:00+01'),
  ('69000000-0000-4000-8000-000000000506', 'd4e5f6a7-b8c9-0123-def0-456789abcdef',
   'documentation', 'Anleitung: Managementbewertung in fünf Schritten vorbereiten',
   'Schritt-für-Schritt-Anleitung mit Bildschirmfotos, von der Auswahl des Berichtszeitraums bis zum unterschriebenen Protokoll. Gedacht für Informationssicherheitsbeauftragte, die die Bewertung zum ersten Mal in der Plattform durchführen.',
   'https://git.example.com/arctos-community/handbuch',
   'https://git.example.com/arctos-community/handbuch/pulls/58',
   'submitted', NULL, NULL, '2026-12-15 14:10:00+01'),
  ('69000000-0000-4000-8000-000000000507', 'd0e1f2a3-b4c5-6789-3456-abcdef012345',
   'bug_fix', 'Löschfrist wird bei Verarbeitungen ohne Enddatum falsch berechnet',
   'Bei Verarbeitungstätigkeiten ohne Enddatum rechnet die Fristanzeige ab dem Anlagedatum statt ab dem Ende der Verarbeitung und meldet die Löschung als überfällig. Korrektur mit Test liegt bei.',
   'https://git.example.com/arctos-community/plattform',
   'https://git.example.com/arctos-community/plattform/pulls/312',
   'accepted', 'Fehler nachvollzogen, Korrektur angenommen.',
   '2026-12-17 09:35:00+01', '2026-12-10 08:50:00+01')
) AS v(id, contributor_id, contribution_type, title, description, repository_url, pr_url,
       status, review_notes, reviewed_at, created_at)
ON CONFLICT (id) DO NOTHING;

-- ── Plugins (global parents of the extension catalogue) ─────────────────────
-- No org_id: visible to every tenant. Registered by key; a plugin that is
-- already registered under one of these keys is left alone.
INSERT INTO plugin
  (id, key, name, description, version, author, author_url, category, tags,
   entry_point, execution_mode, permissions, is_verified, min_platform_version,
   published_at, created_at, updated_at)
SELECT v.id::uuid, v.key, v.name, v.description, v.version, v.author, v.author_url,
       v.category, v.tags::jsonb, 'plugin.wasm', 'wasm', v.permissions::jsonb,
       v.is_verified, '0.1.0', v.published_at::timestamptz,
       v.published_at::timestamptz, v.published_at::timestamptz
FROM (VALUES
  ('69000000-0000-4000-8000-000000000601', 'nordlicht-fristenwaechter', 'Fristenwächter',
   'Prüft täglich alle offenen Aufgaben mit gesetzlicher Frist und erinnert die Verantwortlichen gestaffelt nach Restlaufzeit.',
   '1.4.0', 'Nordlicht Compliance Werkstatt GmbH', 'https://nordlicht.example.com',
   'automation', '["Fristen", "Erinnerung", "Aufgaben"]', '["task:read", "notification:write"]',
   true, '2026-07-14 10:00:00+02'),
  ('69000000-0000-4000-8000-000000000602', 'fuchsbau-inventarabgleich', 'Inventarabgleich',
   'Vergleicht das Asset-Register mit dem Export eines Inventarsystems und meldet Geräte, die nur auf einer Seite vorkommen.',
   '2.1.3', 'Fuchsbau Integrationen UG', 'https://fuchsbau.example.com',
   'integration', '["Assets", "Inventar", "Abgleich"]', '["asset:read", "finding:write"]',
   true, '2026-08-25 09:00:00+02'),
  ('69000000-0000-4000-8000-000000000603', 'kranich-kennzahlenexport', 'Kennzahlen-Export',
   'Schreibt die Kennzahlen des ISMS-Dashboards monatlich als CSV-Datei in die Dokumentenablage.',
   '0.8.0', 'Kranich Analytics', 'https://kranich.example.com',
   'reporting', '["Kennzahlen", "Export", "CSV"]', '["kpi:read", "document:write"]',
   false, '2026-10-06 11:30:00+02'),
  ('69000000-0000-4000-8000-000000000604', 'lindenhof-loeschfristenpruefer', 'Löschfristen-Prüfer',
   'Gleicht die Löschfristen des Verarbeitungsverzeichnisses mit den Aufbewahrungsregeln ab und listet Verarbeitungen ohne Frist.',
   '1.0.2', 'Lindenhof Datenschutzberatung', 'https://lindenhof.example.com',
   'compliance', '["DSGVO", "Löschkonzept", "Aufbewahrung"]', '["ropa:read", "finding:write"]',
   false, '2026-11-17 14:00:00+01')
) AS v(id, key, name, description, version, author, author_url, category, tags,
       permissions, is_verified, published_at)
ON CONFLICT DO NOTHING;

-- ── Extension catalogue ─────────────────────────────────────────────────────
-- One entry per plugin (unique key plugin_id), resolved by the plugin key.
-- Ordered by download_count on both pages; two entries are featured.
INSERT INTO extension_marketplace
  (id, plugin_id, title, short_description, long_description, pricing_model,
   price_monthly, price_yearly, download_count, is_featured, published_at,
   created_at, updated_at)
SELECT v.id::uuid, p.id, v.title, v.short_description, v.long_description,
       v.pricing_model, v.price_monthly, v.price_yearly, v.download_count,
       v.is_featured, p.published_at, p.published_at, p.published_at
FROM (VALUES
  ('69000000-0000-4000-8000-000000000701', 'nordlicht-fristenwaechter',
   'Fristenwächter',
   'Erinnert gestaffelt an Aufgaben mit gesetzlicher Frist – sieben Tage, zwei Tage und sechs Stunden vor Ablauf.',
   'Der Fristenwächter läuft einmal täglich und zusätzlich stündlich für Aufgaben, deren Frist in weniger als zwei Tagen endet. Erinnert wird zuerst die zuständige Person, kurz vor Ablauf auch ihre Vertretung. Welche Aufgabentypen als fristgebunden gelten, legt die Konfiguration fest.',
   'free', NULL::integer, NULL::integer, 184, true),
  ('69000000-0000-4000-8000-000000000702', 'fuchsbau-inventarabgleich',
   'Inventarabgleich',
   'Findet Geräte, die im Inventarsystem stehen, aber im Asset-Register fehlen – und umgekehrt.',
   'Der Abgleich läuft nach jedem Import eines Inventarexports. Abweichungen erscheinen als Feststellungen mit dem Gerät, dem Standort und der Seite, auf der es fehlt. Die Zuordnung erfolgt über Seriennummer oder Inventarnummer. Im Abonnement sind Updates und Support enthalten.',
   'subscription', 29, 290, 96, true),
  ('69000000-0000-4000-8000-000000000703', 'kranich-kennzahlenexport',
   'Kennzahlen-Export',
   'Legt die Kennzahlen des ISMS jeden Monat als CSV-Datei in der Dokumentenablage ab.',
   'Für alle, die ihre Kennzahlen in einer Tabellenkalkulation oder einem Berichtswerkzeug weiterverarbeiten. Die Grundversion exportiert die Standardkennzahlen. Eigene Kennzahlen und ein wöchentlicher Lauf sind der erweiterten Version vorbehalten.',
   'freemium', NULL, NULL, 57, false),
  ('69000000-0000-4000-8000-000000000704', 'lindenhof-loeschfristenpruefer',
   'Löschfristen-Prüfer',
   'Zeigt Verarbeitungstätigkeiten ohne Löschfrist und Fristen, die von den Aufbewahrungsregeln abweichen.',
   'Der Prüfer vergleicht jede Verarbeitungstätigkeit mit den hinterlegten Aufbewahrungsregeln. Fehlt eine Frist oder weicht sie ab, entsteht eine Feststellung für die verantwortliche Stelle. Geeignet als Vorbereitung auf die jährliche Prüfung des Löschkonzepts.',
   'free', NULL, NULL, 23, false)
) AS v(id, plugin_key, title, short_description, long_description, pricing_model,
       price_monthly, price_yearly, download_count, is_featured)
JOIN plugin p ON p.key = v.plugin_key
ON CONFLICT DO NOTHING;
