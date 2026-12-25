// Sprint 30: Seed default report templates and threat feeds for an organization

import { db, reportTemplate, threatFeedSource } from "@grc/db";
import { eq, and } from "drizzle-orm";
import { DEFAULT_REPORT_TEMPLATES } from "./default-templates";

/** Anything that can select and insert: `db` or an open transaction. */
type Executor = Pick<typeof db, "select" | "insert">;

/**
 * Install the 8 default report templates for an organization.
 * Skips if the organization already has default templates.
 *
 * [OP-349] Called when an organization is created (`POST /organizations`)
 * and when a self-registration is approved, inside a transaction whose
 * `app.current_org_id` is the NEW organization: the RLS insert policy of
 * report_template only accepts rows of the current org. Organizations that
 * existed before are backfilled by migration 0496. The templates are
 * installed whether or not the reporting module is enabled; the module gate
 * hides them until it is.
 */
export async function seedDefaultTemplates(
  orgId: string,
  executor: Executor = db,
): Promise<number> {
  // Check if defaults already exist
  const existing = await executor
    .select({ id: reportTemplate.id })
    .from(reportTemplate)
    .where(
      and(eq(reportTemplate.orgId, orgId), eq(reportTemplate.isDefault, true)),
    )
    .limit(1);

  if (existing.length > 0) return 0;

  const templates = DEFAULT_REPORT_TEMPLATES.map((t) => ({
    orgId,
    name: t.name,
    description: t.description,
    moduleScope:
      t.moduleScope as typeof reportTemplate.$inferInsert.moduleScope,
    sectionsJson: t.sectionsJson,
    parametersJson: t.parametersJson,
    isDefault: true,
  }));

  await executor.insert(reportTemplate).values(templates);
  return templates.length;
}

/**
 * Install the 3 default threat feed sources for an organization.
 * Skips if the organization already has any feed source.
 *
 * [OP-349] Called on the same paths as seedDefaultTemplates(), with the same
 * context requirement; migration 0496 backfilled existing organizations.
 * apps/worker/src/crons/threat-feed-sync.ts fetches every active source
 * through safeFetch(), so each of these means an outbound request from the
 * worker every two hours. The addresses were checked on 2026-10-20: the
 * three previous ones were a redirect to an HTML page, a 404, and an RSS
 * feed declared as Atom (the Atom parser found no entries in it).
 */
export async function seedDefaultThreatFeeds(
  orgId: string,
  executor: Executor = db,
): Promise<number> {
  const existing = await executor
    .select({ id: threatFeedSource.id })
    .from(threatFeedSource)
    .where(eq(threatFeedSource.orgId, orgId))
    .limit(1);

  if (existing.length > 0) return 0;

  const feeds = [
    {
      orgId,
      name: "CERT-Bund Sicherheitshinweise",
      feedUrl: "https://wid.cert-bund.de/content/public/securityAdvisory/rss",
      feedType: "rss" as const,
      isActive: true,
    },
    {
      orgId,
      name: "BSI Cyber-Sicherheitswarnungen",
      feedUrl:
        "https://www.bsi.bund.de/SiteGlobals/Functions/RSSFeed/RSSNewsfeed/RSSNewsfeed_CSW.xml",
      feedType: "rss" as const,
      isActive: true,
    },
    {
      orgId,
      name: "CISA Advisories",
      feedUrl: "https://www.cisa.gov/cybersecurity-advisories/all.xml",
      feedType: "rss" as const,
      isActive: true,
    },
  ];

  await executor.insert(threatFeedSource).values(feeds);
  return feeds.length;
}
