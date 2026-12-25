// RSS and Atom parsing shared by the feed crons.
//
// [OP-351] Moved out of crons/threat-feed-sync.ts unchanged, so that
// horizon-scanner-fetch parses feeds the same way instead of keeping a
// second copy. The comments below are the original ones.

export interface ParsedFeedItem {
  title: string;
  description: string | null;
  link: string | null;
  publishedAt: Date | null;
  guid: string | null;
  category: string | null;
}

/**
 * Simple XML tag extractor — avoids heavy XML parser dependency.
 * Extracts content between opening and closing tags.
 */
function extractTag(xml: string, tag: string): string | null {
  const pattern = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const match = pattern.exec(xml);
  return match ? match[1].trim() : null;
}

/**
 * Remove XML/HTML tags — single linear scan, no regex. See `stripTags`.
 *
 * Semantics kept identical to `/<[^>]+>/g`: the content needs at least ONE
 * character, so `<>` is NOT a tag. It survives, and scanning resumes just
 * after that `<` — exactly where the regex engine would retry.
 */
function stripXmlTags(value: string): string {
  let out = "";
  // `i` marks the start of the not-yet-emitted region; `from` is where the
  // next `<` is looked for. They diverge on `<>`, which is kept, not emitted
  // early — the surviving `<` is carried by a later slice.
  let i = 0;
  let from = 0;
  for (;;) {
    const lt = value.indexOf("<", from);
    if (lt === -1) break;
    const gt = value.indexOf(">", lt + 1);
    // No `>` left anywhere: nothing from here on can match.
    if (gt === -1) break;
    if (gt === lt + 1) {
      // `<>` — empty content, which `[^>]+` rejects. Keep both characters and
      // retry from the next position, as the engine does.
      from = lt + 1;
      continue;
    }
    out += value.slice(i, lt);
    i = gt + 1;
    from = i;
  }
  return out + value.slice(i);
}

/**
 * Strip HTML/XML tags from content.
 *
 * The tag strip used to be `.replace(/<[^>]+>/g, "")`, which backtracks:
 * `[^>]+` runs to the end of the string at every `<`, so `"<".repeat(n)` costs
 * O(n²) — measured 0.2s at 20k, 3.0s at 80k, 18.5s at 200k. This input is
 * `await response.text()` of a remote RSS/Atom feed: third-party content, no
 * signature check, fetched by a cron with no authentication anywhere in its
 * path, and NOT length-capped before it gets here (the `.substring()` calls in
 * the parsers run after this function). A hostile or compromised feed could
 * therefore pin a worker core for minutes per sync. The scan above is O(n).
 *
 * The CodeQL alert that started this (js/incomplete-multi-character-
 * sanitization) is about a strip that can reconstruct a tag out of its own
 * leftovers; with the `g` flag that cannot happen — a surviving `<` provably
 * has no `>` after it, so one pass is already a fixpoint (verified by
 * exhaustive search over `{<,>,!,-,/,a}` up to length 8). No repeat loop is
 * needed and none is kept.
 *
 * The CDATA unwrap stays the first step so tags inside a CDATA section are
 * seen by the strip at all.
 */
function stripTags(text: string): string {
  return stripXmlTags(text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim();
}

/**
 * Parse RSS feed XML into feed items.
 */
export function parseRssFeed(xml: string): ParsedFeedItem[] {
  const items: ParsedFeedItem[] = [];
  const itemPattern = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemPattern.exec(xml)) !== null) {
    const itemXml = match[1];
    const title = extractTag(itemXml, "title");
    const description = extractTag(itemXml, "description");
    const link = extractTag(itemXml, "link");
    const pubDate = extractTag(itemXml, "pubDate");
    const guid = extractTag(itemXml, "guid");
    const category = extractTag(itemXml, "category");

    if (title) {
      items.push({
        title: stripTags(title).substring(0, 1000),
        description: description
          ? stripTags(description).substring(0, 5000)
          : null,
        link: link ? stripTags(link).substring(0, 2000) : null,
        publishedAt: pubDate ? new Date(stripTags(pubDate)) : null,
        guid: guid ? stripTags(guid).substring(0, 500) : null,
        category: category ? stripTags(category).substring(0, 200) : null,
      });
    }
  }

  return items;
}

/**
 * Parse Atom feed XML into feed items.
 */
export function parseAtomFeed(xml: string): ParsedFeedItem[] {
  const items: ParsedFeedItem[] = [];
  const entryPattern = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryPattern.exec(xml)) !== null) {
    const entryXml = match[1];
    const title = extractTag(entryXml, "title");
    const summary =
      extractTag(entryXml, "summary") || extractTag(entryXml, "content");
    const linkMatch = /<link[^>]*href="([^"]*)"[^>]*\/?>/i.exec(entryXml);
    const link = linkMatch ? linkMatch[1] : null;
    const updated =
      extractTag(entryXml, "updated") || extractTag(entryXml, "published");
    const idTag = extractTag(entryXml, "id");
    const category = extractTag(entryXml, "category");

    if (title) {
      items.push({
        title: stripTags(title).substring(0, 1000),
        description: summary ? stripTags(summary).substring(0, 5000) : null,
        link: link ? link.substring(0, 2000) : null,
        publishedAt: updated ? new Date(stripTags(updated)) : null,
        guid: idTag ? stripTags(idTag).substring(0, 500) : null,
        category: category ? stripTags(category).substring(0, 200) : null,
      });
    }
  }

  return items;
}

/**
 * [OP-351] Parse a feed whose format is not recorded: Atom when it has
 * <entry> elements and no <item>, RSS otherwise.
 */
export function parseFeed(xml: string): ParsedFeedItem[] {
  return /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml)
    ? parseAtomFeed(xml)
    : parseRssFeed(xml);
}
