-- 0538_op537_default_report_templates_function.sql
--
-- Migration: 0538_op537_default_report_templates_function
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: fix/op537-eam-read-roles-tenant-defaults
--
-- [OP-537] The default report templates for organizations created with SQL.
--
-- seedDefaultTemplates() (packages/reporting/src/seed.ts) installs the eight
-- default report templates when an organization is created through
-- POST /organizations or the approval of a self-registration (OP-349), and
-- migration 0496 backfilled the organizations that existed on 2026-10-20.
-- Organizations inserted with SQL after that migration got nothing: the
-- organization of `deploy/create-tenant.sh --org`, and every organization of
-- the demo seeds except the demo tenant (seed_demo_29 covers that one). Their
-- reports page stayed empty.
--
-- This migration
--   1. creates public.install_default_report_templates(org_id), the SQL
--      counterpart of seedDefaultTemplates() with the same guard: nothing is
--      added for an organization that already has a default template, or that
--      does not exist or is deleted. It returns the number of rows added.
--   2. installs the templates for every organization that lacks them.
-- deploy/create-tenant.sh and seed_demo_29 call the function for the
-- organizations they create.
--
-- The template JSON is DEFAULT_REPORT_TEMPLATES
-- (packages/reporting/src/default-templates.ts) on 2026-11-01.
-- packages/reporting/tests/default-templates-sql-function.test.ts compares
-- the latest migration that defines this function with the constant: when
-- the constant changes, a new migration replaces the function.
--
-- The function sets app.current_org_id to the target organization for the
-- insert (the RLS insert policy of report_template and the audit trigger see
-- the row's own organization) and restores the previous value afterwards.
-- Migrations, create-tenant.sh and the seeds run as grc, which bypasses RLS
-- on organization; a role without BYPASSRLS would not see the organization
-- and the function would add nothing. EXECUTE is revoked from PUBLIC.

CREATE OR REPLACE FUNCTION public.install_default_report_templates(p_org_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_prev_org text := current_setting('app.current_org_id', true);
  v_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM organization o
    WHERE o.id = p_org_id AND o.deleted_at IS NULL
  ) THEN
    RETURN 0;
  END IF;

  IF EXISTS (
    SELECT 1 FROM report_template r
    WHERE r.org_id = p_org_id AND r.is_default
  ) THEN
    RETURN 0;
  END IF;

  PERFORM set_config('app.current_org_id', p_org_id::text, true);

  INSERT INTO report_template (org_id, name, description, module_scope,
                               sections_json, parameters_json, is_default)
  SELECT p_org_id, t.e->>'name', t.e->>'description',
         (t.e->>'moduleScope')::report_module_scope,
         t.e->'sectionsJson', t.e->'parametersJson', true
  FROM jsonb_array_elements($templates$[
  {
    "name": "Risk Register Report",
    "description": "Complete risk register with inherent and residual risk scores, treatment plans, and risk categories.",
    "moduleScope": "erm",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "Risk Register Report — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "Report generated on {{report.date}}. Period: {{period.label}}."
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "erm.risk_count",
          "label": "Total Risks"
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "erm.high_risk_count",
          "label": "High Risks"
        }
      },
      {
        "type": "page_break",
        "config": {}
      },
      {
        "type": "chart",
        "config": {
          "dataSource": "erm.risk_by_category",
          "chartType": "bar",
          "label": "Risks by Category"
        }
      },
      {
        "type": "table",
        "config": {
          "dataSource": "erm.risk_register",
          "label": "Risk Register"
        }
      }
    ],
    "parametersJson": [
      {
        "key": "period",
        "type": "daterange",
        "label": "Reporting Period",
        "required": false
      }
    ]
  },
  {
    "name": "Control Effectiveness Summary",
    "description": "Summary of control effectiveness scores (CES), distribution, and control testing status.",
    "moduleScope": "ics",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "Control Effectiveness Summary — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "Internal Control System effectiveness report. Generated {{report.date}}."
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "ics.avg_ces",
          "label": "Average CES"
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "ics.control_count",
          "label": "Total Controls"
        }
      },
      {
        "type": "chart",
        "config": {
          "dataSource": "ics.ces_distribution",
          "chartType": "bar",
          "label": "CES Distribution"
        }
      },
      {
        "type": "page_break",
        "config": {}
      },
      {
        "type": "table",
        "config": {
          "dataSource": "ics.control_effectiveness",
          "label": "Control Details"
        }
      }
    ],
    "parametersJson": []
  },
  {
    "name": "Audit Summary Report",
    "description": "Summary of audit activities, findings, and remediation status.",
    "moduleScope": "audit",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "Audit Summary — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "Audit summary report for {{period.label}}. Generated {{report.date}}."
        }
      },
      {
        "type": "text",
        "config": {
          "text": "This report provides an overview of completed and planned audit activities, key findings, and the current status of remediation actions."
        }
      }
    ],
    "parametersJson": [
      {
        "key": "period",
        "type": "daterange",
        "label": "Audit Period",
        "required": false
      }
    ]
  },
  {
    "name": "ISMS Status Report",
    "description": "Information Security Management System status including incidents, threats, and control maturity.",
    "moduleScope": "isms",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "ISMS Status Report — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "ISMS status overview as of {{report.date}}."
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "isms.incident_count",
          "label": "Open Incidents"
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "isms.threat_count",
          "label": "Active Threats"
        }
      },
      {
        "type": "chart",
        "config": {
          "dataSource": "isms.incident_by_severity",
          "chartType": "bar",
          "label": "Incidents by Severity"
        }
      },
      {
        "type": "page_break",
        "config": {}
      },
      {
        "type": "table",
        "config": {
          "dataSource": "isms.incidents",
          "label": "Incident Log"
        }
      },
      {
        "type": "table",
        "config": {
          "dataSource": "isms.threats",
          "label": "Threat Overview"
        }
      }
    ],
    "parametersJson": [
      {
        "key": "period",
        "type": "daterange",
        "label": "Reporting Period",
        "required": false
      }
    ]
  },
  {
    "name": "DPMS / RoPA Report",
    "description": "Data Protection Management System report including Records of Processing Activities.",
    "moduleScope": "dpms",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "Data Protection Report — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "Records of Processing Activities and data protection status. Generated {{report.date}}."
        }
      }
    ],
    "parametersJson": []
  },
  {
    "name": "ESG Sustainability Report",
    "description": "Environmental, Social, and Governance reporting including emission data and compliance status.",
    "moduleScope": "esg",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "ESG Report — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "Sustainability and ESG compliance report for {{period.label}}. Generated {{report.date}}."
        }
      }
    ],
    "parametersJson": [
      {
        "key": "period",
        "type": "daterange",
        "label": "Reporting Period",
        "required": true
      }
    ]
  },
  {
    "name": "Executive Summary",
    "description": "High-level cross-module overview for board and executive management with key KPIs.",
    "moduleScope": "all",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "Executive Summary — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "Cross-module executive overview. Prepared by {{author.name}} on {{report.date}}."
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "erm.risk_count",
          "label": "Total Risks"
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "erm.high_risk_count",
          "label": "High Risks"
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "ics.avg_ces",
          "label": "Avg. CES"
        }
      },
      {
        "type": "kpi",
        "config": {
          "dataSource": "isms.incident_count",
          "label": "Open Incidents"
        }
      },
      {
        "type": "page_break",
        "config": {}
      },
      {
        "type": "chart",
        "config": {
          "dataSource": "erm.risk_by_category",
          "chartType": "bar",
          "label": "Risk Distribution"
        }
      }
    ],
    "parametersJson": [
      {
        "key": "period",
        "type": "daterange",
        "label": "Period",
        "required": false
      }
    ]
  },
  {
    "name": "Compliance Calendar Report",
    "description": "Overview of upcoming compliance deadlines, certifications, and review dates across all modules.",
    "moduleScope": "all",
    "sectionsJson": [
      {
        "type": "title",
        "config": {
          "text": "Compliance Calendar — {{org.name}}"
        }
      },
      {
        "type": "text",
        "config": {
          "text": "Upcoming compliance deadlines and scheduled reviews as of {{report.date}}."
        }
      }
    ],
    "parametersJson": [
      {
        "key": "period",
        "type": "daterange",
        "label": "Calendar Period",
        "required": false
      }
    ]
  }
]$templates$::jsonb)
       WITH ORDINALITY AS t(e, ord)
  ORDER BY t.ord;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  PERFORM set_config('app.current_org_id', coalesce(v_prev_org, ''), true);
  RETURN v_count;
END
$fn$;

REVOKE ALL ON FUNCTION public.install_default_report_templates(uuid) FROM PUBLIC;

COMMENT ON FUNCTION public.install_default_report_templates(uuid) IS
  'OP-537: installs the default report templates (DEFAULT_REPORT_TEMPLATES) '
  'for one organization unless it already has a default template. Returns '
  'the number of templates added.';

DO $backfill$
DECLARE
  o record;
BEGIN
  FOR o IN
    SELECT org.id FROM organization org
    WHERE org.deleted_at IS NULL
    ORDER BY org.id
  LOOP
    PERFORM public.install_default_report_templates(o.id);
  END LOOP;
END
$backfill$;
