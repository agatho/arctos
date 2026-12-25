-- 0496_op349_default_templates_and_feeds_backfill.sql
--
-- Migration: 0496_op349_default_templates_and_feeds_backfill
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: no
-- Compensating-Required: no
-- Reviewer: feature/op349-default-templates
--
-- [OP-349] The eight default report templates and the three default threat
-- feeds for every organization that does not have them yet.
--
-- seedDefaultTemplates() and seedDefaultThreatFeeds()
-- (packages/reporting/src/seed.ts) were never called, so no organization had
-- a report template or a threat feed. From this change on, POST
-- /organizations and the approval of a self-registration install both when
-- the organization is created. This migration covers the organizations that
-- exist already, with the same rules as the functions: an organization with
-- at least one default template gets no templates, an organization with any
-- feed source gets no feeds.
--
-- The template JSON below is a snapshot of DEFAULT_REPORT_TEMPLATES
-- (packages/reporting/src/default-templates.ts) on 2026-10-20, the feeds a
-- copy of the three in seedDefaultThreatFeeds(). Neither is kept in sync: a
-- migration is history, and a later change reaches new organizations
-- through the functions, not through this file.
--
-- The feeds are fetched by apps/worker/src/crons/threat-feed-sync.ts every
-- two hours, through safeFetch(). Installing them means outbound requests
-- from every system to these three public addresses; the owner decided so
-- on 2026-10-20.
--
-- Migrations run as grc, the superuser of deploy/docker-compose.yml,
-- which bypasses RLS; organization and report_template both have RLS
-- forced, so a role without BYPASSRLS would see no organization here and
-- the loop would do nothing. The context is still set per organization
-- (transaction-local), so the rows are written the way the application
-- writes them: the insert policy and the audit trigger see the row's own
-- organization.
--
-- On an empty database (rehearsal, fresh install) there is no organization
-- and the loop does nothing; organizations created later get the templates
-- from the code path.

DO $backfill$
DECLARE
  o record;
BEGIN
  FOR o IN
    SELECT org.id FROM organization org
    WHERE org.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM report_template r
        WHERE r.org_id = org.id AND r.is_default
      )
    ORDER BY org.id
  LOOP
    PERFORM set_config('app.current_org_id', o.id::text, true);
    INSERT INTO report_template (org_id, name, description, module_scope,
                                 sections_json, parameters_json, is_default)
    SELECT o.id, t.e->>'name', t.e->>'description',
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
  END LOOP;

  FOR o IN
    SELECT org.id FROM organization org
    WHERE org.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM threat_feed_source f WHERE f.org_id = org.id
      )
    ORDER BY org.id
  LOOP
    PERFORM set_config('app.current_org_id', o.id::text, true);
    INSERT INTO threat_feed_source (org_id, name, feed_url, feed_type, is_active)
    VALUES
      (o.id, 'CERT-Bund Sicherheitshinweise',
       'https://wid.cert-bund.de/content/public/securityAdvisory/rss', 'rss', true),
      (o.id, 'BSI Cyber-Sicherheitswarnungen',
       'https://www.bsi.bund.de/SiteGlobals/Functions/RSSFeed/RSSNewsfeed/RSSNewsfeed_CSW.xml', 'rss', true),
      (o.id, 'CISA Advisories',
       'https://www.cisa.gov/cybersecurity-advisories/all.xml', 'rss', true);
  END LOOP;
  PERFORM set_config('app.current_org_id', '', true);
END
$backfill$;
