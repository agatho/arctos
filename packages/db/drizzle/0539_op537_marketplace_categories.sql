-- 0539_op537_marketplace_categories.sql
--
-- Migration: 0539_op537_marketplace_categories
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op537-eam-read-roles-tenant-defaults
--
-- [OP-537] The marketplace category filter was always empty: migration 0260
-- created marketplace_category, and no migration or baseline seed ever
-- filled it. The marketplace page lists the active categories of
-- GET /api/v1/marketplace/categories in its filter.
--
-- One category per value of marketplace_category_type (migration 0260):
-- connectors, frameworks, templates, dashboards, AI prompts, industry packs,
-- workflows and reports. The slug is the type itself; the page shows these
-- categories under the names of the message catalogue
-- (marketplace.categories.<type>, German and English), so the English name
-- stored here is only the fallback for other clients. No listing,
-- publisher or third-party product is created.
--
-- The table is platform-wide (no org_id, no RLS). Idempotent: a slug that
-- exists already, for example a category an administrator created, is left
-- as it is.

INSERT INTO marketplace_category (name, slug, description, category_type, icon_name, sort_order, is_active)
VALUES
  ('Connectors', 'connector',
   'Connections to external systems that supply evidence or synchronise data.',
   'connector', 'plug', 10, true),
  ('Frameworks', 'framework',
   'Compliance frameworks and control catalogues.',
   'framework', 'library', 20, true),
  ('Templates', 'template',
   'Templates for documents, assessments and policies.',
   'template', 'file-text', 30, true),
  ('Dashboards', 'dashboard',
   'Prepared dashboards and widgets.',
   'dashboard', 'layout-dashboard', 40, true),
  ('AI Prompts', 'ai_prompt',
   'Prompt templates for the AI assistants.',
   'ai_prompt', 'sparkles', 50, true),
  ('Industry Packs', 'industry_pack',
   'Bundles of frameworks, templates and reference data for one industry.',
   'industry_pack', 'factory', 60, true),
  ('Workflows', 'workflow',
   'Workflow and automation definitions, such as playbooks.',
   'workflow', 'workflow', 70, true),
  ('Reports', 'report',
   'Report templates.',
   'report', 'file-bar-chart', 80, true)
ON CONFLICT (slug) DO NOTHING;
