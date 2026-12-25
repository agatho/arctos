// Cron Job: Horizon Scanner Feed Fetcher
// Fetches regulatory items from active horizon scan sources.
//
// [OP-351] Until 2026-10-20 this job read nothing: it set last_fetched_at,
// cleared last_fetch_error and reported `itemsFetched: 0` for every due
// source, so the UI showed a source fetched minutes ago without an error,
// and horizon_scan_item could not be filled by any path in the product.
//
// Now:
//   * parser_type `rss` is fetched through the SSRF guard and parsed with
//     the same RSS/Atom parser as the threat feeds (lib/feed-parser.ts).
//     New entries become horizon_scan_item rows with status `new`;
//     classification and item type are left at `informational` / `alert`
//     unless parser_config sets them, because a feed entry does not say
//     how critical it is.
//   * a platform-wide source (org_id NULL) delivers its items to every
//     organization that is not deleted — that is what the dashboard
//     already shows such a source to.
//   * html_scraper, api and email have no fetcher. The source keeps its
//     last_fetched_at and gets a last_fetch_error that says so, instead of
//     a fetch that never happened. `manual` sources are not fetched at all.
//   * last_fetched_at moves only on a successful fetch; a failed one
//     records the reason and is retried on the next run.

import { db, horizonScanSource, horizonScanItem, organization } from "@grc/db";
import { and, eq, sql, or, isNull, ne } from "drizzle-orm";
// The worker connects as the DB superuser inside the private network; the
// source URL is tenant-supplied. Same guard as threat-feed-sync (#S04-03).
import { safeFetch } from "@grc/shared/lib/url-safety-server";
import { withCronInstrumentation } from "../lib/cron-instrument";
import { parseFeed, type ParsedFeedItem } from "../lib/feed-parser";
import { log } from "../lib/logger";

interface HorizonFetchResult {
  sourcesProcessed: number;
  itemsFetched: number;
  errors: number;
  unsupported: number;
}

const ITEM_TYPES = new Set([
  "regulation",
  "directive",
  "guideline",
  "consultation",
  "enforcement",
  "standard",
  "alert",
]);
const CLASSIFICATIONS = new Set([
  "critical",
  "high",
  "medium",
  "low",
  "informational",
]);

/** Parser types this job fetches. Everything else except `manual` is refused. */
const FETCHED_PARSER_TYPES = new Set(["rss"]);

function configValue(
  config: unknown,
  key: string,
  allowed: Set<string>,
  fallback: string,
): string {
  if (config && typeof config === "object") {
    const value = (config as Record<string, unknown>)[key];
    if (typeof value === "string" && allowed.has(value)) return value;
  }
  return fallback;
}

/**
 * The identity of an entry within its source: guid, else link, else title.
 * horizon_scan_item is unique on (org_id, source_id, external_id), so an
 * entry seen again inserts nothing.
 */
function externalId(item: ParsedFeedItem): string {
  return (item.guid || item.link || item.title).substring(0, 500);
}

function validDate(d: Date | null): Date | null {
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

export const processHorizonScannerFetch = withCronInstrumentation(
  "horizon-scanner-fetch",
  async (): Promise<HorizonFetchResult> => {
    let itemsFetched = 0;
    let errors = 0;
    let unsupported = 0;

    const dueSources = await db
      .select()
      .from(horizonScanSource)
      .where(
        and(
          eq(horizonScanSource.isActive, true),
          ne(horizonScanSource.parserType, "manual"),
          or(
            isNull(horizonScanSource.lastFetchedAt),
            sql`${horizonScanSource.lastFetchedAt} + (${horizonScanSource.fetchFrequencyHours} || ' hours')::interval < now()`,
          ),
        ),
      );

    for (const source of dueSources) {
      const recordError = async (message: string) => {
        await db
          .update(horizonScanSource)
          .set({ lastFetchError: message, updatedAt: new Date() })
          .where(eq(horizonScanSource.id, source.id));
      };

      if (!FETCHED_PARSER_TYPES.has(source.parserType)) {
        unsupported++;
        await recordError(
          `Parser type '${source.parserType}' is not supported by this build; only 'rss' sources are fetched.`,
        );
        continue;
      }
      if (!source.url) {
        errors++;
        await recordError("Source has no URL to fetch.");
        continue;
      }

      try {
        const response = await safeFetch(source.url, {
          timeoutMs: 30000,
          maxRedirects: 3,
          purpose: "horizon scanner fetch",
          headers: {
            "User-Agent": "ARCTOS-HorizonScanner/1.0",
            Accept: "application/xml, text/xml, application/atom+xml, */*",
          },
        });
        if (!response.ok) {
          errors++;
          await recordError(`HTTP ${response.status} from source URL.`);
          continue;
        }

        const parsed = parseFeed(await response.text());

        const orgIds = source.orgId
          ? [source.orgId]
          : (
              await db
                .select({ id: organization.id })
                .from(organization)
                .where(isNull(organization.deletedAt))
            ).map((o) => o.id);

        const itemType = configValue(
          source.parserConfig,
          "itemType",
          ITEM_TYPES,
          "alert",
        );
        const classification = configValue(
          source.parserConfig,
          "classification",
          CLASSIFICATIONS,
          "informational",
        );

        let inserted = 0;
        if (parsed.length > 0) {
          for (const orgId of orgIds) {
            const rows = await db
              .insert(horizonScanItem)
              .values(
                parsed.map((item) => ({
                  orgId,
                  sourceId: source.id,
                  externalId: externalId(item),
                  title: item.title,
                  summary: item.description || item.title,
                  itemType,
                  classification,
                  jurisdiction: source.jurisdiction,
                  regulatoryBody: source.regulatoryBody,
                  affectedFrameworks: source.frameworks,
                  publishedAt: validDate(item.publishedAt),
                  sourceUrl: item.link,
                })),
              )
              .onConflictDoNothing()
              .returning({ id: horizonScanItem.id });
            inserted += rows.length;
          }
        }
        itemsFetched += inserted;

        const now = new Date();
        await db
          .update(horizonScanSource)
          .set({
            lastFetchedAt: now,
            lastFetchError: null,
            totalItemsFetched: sql`${horizonScanSource.totalItemsFetched} + ${inserted}`,
            updatedAt: now,
          })
          .where(eq(horizonScanSource.id, source.id));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors++;
        if (message.startsWith("Blocked by SSRF guard")) {
          log.warn("[horizon-scanner-fetch] source refused", {
            sourceId: source.id,
            orgId: source.orgId ?? undefined,
            reason: message,
          });
        }
        await recordError(message.substring(0, 2000));
      }
    }

    return {
      sourcesProcessed: dueSources.length,
      itemsFetched,
      errors,
      unsupported,
    };
  },
);
