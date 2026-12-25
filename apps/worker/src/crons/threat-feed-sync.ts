// Sprint 30: Threat Feed Sync Cron
// Runs every 2 hours, fetches all active RSS/Atom feeds
// Parses feed items and stores in threat_feed_item table

import { db, threatFeedSource, threatFeedItem } from "@grc/db";
import { eq, and } from "drizzle-orm";
// #S04-03: SSRF guard. The worker connects as the DB superuser `grc` and
// sits inside the private network, so an unguarded outbound fetch on an
// org-supplied URL is the strongest SSRF position in the product.
import { safeFetch } from "@grc/shared/lib/url-safety-server";
import { withCronInstrumentation } from "../lib/cron-instrument";
import {
  parseAtomFeed,
  parseRssFeed,
  type ParsedFeedItem,
} from "../lib/feed-parser";

import { log } from "../lib/logger";
interface ThreatFeedSyncResult {
  sourcesChecked: number;
  newItems: number;
  errors: number;
}

export const processThreatFeedSync = withCronInstrumentation(
  "threat-feed-sync",
  async (): Promise<ThreatFeedSyncResult> => {
    let sourcesChecked = 0;
    let newItems = 0;
    let errors = 0;

    // Get all active feed sources across all orgs
    const sources = await db
      .select()
      .from(threatFeedSource)
      .where(eq(threatFeedSource.isActive, true));

    for (const source of sources) {
      sourcesChecked++;
      try {
        // #S04-03 (ARCTOS-FULL-2026-08-31, High) — SSRF via feed URL.
        // `source.feedUrl` is written by an org admin/risk_manager through
        // POST /api/v1/isms/threats/feeds and previously only passed
        // `z.string().url()`. The bare `fetch` below therefore let the
        // worker — superuser, inside the private network — retrieve
        // `http://169.254.169.254/latest/meta-data/`, internal dashboards
        // and arbitrary TCP ports, with the response body persisted as
        // feed items and thus readable through the feed-item list.
        //
        // The registration route now rejects such URLs, but rows that
        // predate the fix (or arrive via seeds/migrations/imports) must be
        // caught here too — defence in depth, same pattern the webhook
        // delivery path uses. `safeFetch` re-validates every redirect hop,
        // which a one-shot pre-flight check cannot do.
        const response = await safeFetch(source.feedUrl, {
          timeoutMs: 30000,
          maxRedirects: 3,
          purpose: "threat feed sync",
          headers: {
            "User-Agent": "ARCTOS-ThreatFeedSync/1.0",
            Accept: "application/xml, text/xml, application/atom+xml, */*",
          },
        });

        if (!response.ok) {
          errors++;
          continue;
        }

        const xml = await response.text();

        // Parse based on feed type
        let parsedItems: ParsedFeedItem[];
        if (source.feedType === "atom") {
          parsedItems = parseAtomFeed(xml);
        } else {
          parsedItems = parseRssFeed(xml);
        }

        // Get existing GUIDs to deduplicate
        const existingGuids = new Set(
          (
            await db
              .select({ guid: threatFeedItem.guid })
              .from(threatFeedItem)
              .where(
                and(
                  eq(threatFeedItem.sourceId, source.id),
                  eq(threatFeedItem.orgId, source.orgId),
                ),
              )
          )
            .map((r) => r.guid)
            .filter(Boolean),
        );

        // Insert new items
        const newItemsToInsert = parsedItems.filter(
          (item) => !item.guid || !existingGuids.has(item.guid),
        );

        if (newItemsToInsert.length > 0) {
          await db.insert(threatFeedItem).values(
            newItemsToInsert.map((item) => ({
              orgId: source.orgId,
              sourceId: source.id,
              title: item.title,
              description: item.description,
              link: item.link,
              publishedAt: item.publishedAt,
              guid: item.guid,
              category: item.category,
            })),
          );
          newItems += newItemsToInsert.length;
        }

        // Update source metadata
        await db
          .update(threatFeedSource)
          .set({
            lastFetchAt: new Date(),
            lastItemCount: parsedItems.length,
          })
          .where(eq(threatFeedSource.id, source.id));
      } catch (err) {
        // #S04-03: a URL refused by the SSRF guard must be visible to
        // operators, not silently folded into an error counter.
        const message = err instanceof Error ? err.message : String(err);
        if (message.startsWith("Blocked by SSRF guard")) {
          log.warn("[threat-feed-sync] feed source refused", {
            sourceId: source.id,
            orgId: source.orgId,
            reason: message,
          });
        }
        errors++;
      }
    }

    return { sourcesChecked, newItems, errors };
  },
);
