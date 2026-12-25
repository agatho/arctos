import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

// The cron fetches through the SSRF guard; the stub returns the feed body.
const { safeFetchMock } = vi.hoisted(() => ({ safeFetchMock: vi.fn() }));
vi.mock("@grc/shared/lib/url-safety-server", () => ({
  safeFetch: safeFetchMock,
}));

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

// [OP-351] The job used to set last_fetched_at for every due source without
// reading it. These tests pin what it does now: fetch and store for `rss`,
// say so for parser types it cannot fetch, and never report a fetch that
// did not happen.

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Guideline on ICT risk</title><description>Draft for consultation</description>
<link>https://regulator.example.org/a</link><guid>a-1</guid><pubDate>Mon, 19 Oct 2026 08:00:00 GMT</pubDate></item>
<item><title>Second notice</title><link>https://regulator.example.org/b</link></item>
</channel></rss>`;

function source(overrides: Record<string, unknown> = {}) {
  return {
    id: "src-1",
    orgId: "org-1",
    name: "Regulator news",
    url: "https://regulator.example.org/rss.xml",
    parserType: "rss",
    parserConfig: {},
    jurisdiction: "EU",
    regulatoryBody: "Regulator",
    frameworks: ["DORA"],
    totalItemsFetched: 0,
    ...overrides,
  };
}

type Row = Record<string, unknown>;
type Chain = Record<string, ReturnType<typeof vi.fn>>;

interface Run {
  inserted: Row[][];
  updates: Row[];
  result: Record<string, number>;
}

async function run(sources: unknown[], orgs: Row[] = []): Promise<Run> {
  const m = resetMockDb();
  m.select
    .mockReturnValueOnce(chainable(sources))
    .mockReturnValue(chainable(orgs));

  const inserted: Row[][] = [];
  m.insert.mockImplementation(() => {
    const chain = chainable([]) as unknown as Chain;
    chain.values!.mockImplementation((rows: Row[]) => {
      inserted.push(rows);
      chain.returning!.mockReturnValue(
        chainable(rows.map(() => ({ id: "i" }))),
      );
      return chain;
    });
    return chain;
  });

  const updates: Row[] = [];
  m.update.mockImplementation(() => {
    const chain = chainable([]) as unknown as Chain;
    chain.set!.mockImplementation((patch: Row) => {
      updates.push(patch);
      return chain;
    });
    return chain;
  });

  const { processHorizonScannerFetch } =
    await import("../../src/crons/horizon-scanner-fetch");
  const result = (await processHorizonScannerFetch()) as unknown as Record<
    string,
    number
  >;
  return { inserted, updates, result };
}

function feedResponse(body: string) {
  safeFetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    text: () => Promise.resolve(body),
  });
}

describe("processHorizonScannerFetch (OP-351)", () => {
  beforeEach(() => {
    safeFetchMock.mockReset();
  });

  it("fetches an rss source and stores its entries for the source's org", async () => {
    feedResponse(RSS);
    const { inserted, updates, result } = await run([source()]);

    expect(safeFetchMock).toHaveBeenCalledWith(
      "https://regulator.example.org/rss.xml",
      expect.objectContaining({ maxRedirects: 3 }),
    );
    expect(inserted).toHaveLength(1);
    const rows = inserted[0]!;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      orgId: "org-1",
      sourceId: "src-1",
      externalId: "a-1",
      title: "Guideline on ICT risk",
      summary: "Draft for consultation",
      itemType: "alert",
      classification: "informational",
      jurisdiction: "EU",
      regulatoryBody: "Regulator",
      affectedFrameworks: ["DORA"],
      sourceUrl: "https://regulator.example.org/a",
    });
    expect((rows[0]!.publishedAt as Date).toISOString()).toBe(
      "2026-10-19T08:00:00.000Z",
    );
    // No guid: the link identifies the entry. No description: the title
    // stands in for the required summary.
    expect(rows[1]).toMatchObject({
      externalId: "https://regulator.example.org/b",
      summary: "Second notice",
      publishedAt: null,
    });

    expect(updates).toHaveLength(1);
    expect(updates[0]!.lastFetchedAt).toBeInstanceOf(Date);
    expect(updates[0]!.lastFetchError).toBeNull();
    expect(result).toMatchObject({ itemsFetched: 2, errors: 0 });
  });

  it("takes item type and classification from parser_config only when valid", async () => {
    feedResponse(RSS);
    const { inserted } = await run([
      source({
        parserConfig: { itemType: "guideline", classification: "bogus" },
      }),
    ]);
    expect(inserted[0]![0]).toMatchObject({
      itemType: "guideline",
      classification: "informational",
    });
  });

  it("reads an Atom feed from an rss source as well", async () => {
    feedResponse(
      `<feed><entry><title>Atom notice</title><id>urn:x:1</id><link href="https://regulator.example.org/c"/></entry></feed>`,
    );
    const { inserted } = await run([source()]);
    expect(inserted[0]![0]).toMatchObject({
      title: "Atom notice",
      externalId: "urn:x:1",
      sourceUrl: "https://regulator.example.org/c",
    });
  });

  it("delivers a platform-wide source to every organization", async () => {
    feedResponse(RSS);
    const { inserted, result } = await run(
      [source({ orgId: null })],
      [{ id: "org-a" }, { id: "org-b" }],
    );
    expect(inserted.map((rows) => rows[0]!.orgId)).toEqual(["org-a", "org-b"]);
    expect(result.itemsFetched).toBe(4);
  });

  it("does not fetch a parser type it has no fetcher for, and says so", async () => {
    const { inserted, updates, result } = await run([
      source({ parserType: "html_scraper" }),
    ]);
    expect(safeFetchMock).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
    expect(updates).toHaveLength(1);
    expect(updates[0]).not.toHaveProperty("lastFetchedAt");
    expect(updates[0]!.lastFetchError).toMatch(
      /'html_scraper' is not supported/,
    );
    expect(result).toMatchObject({ unsupported: 1, itemsFetched: 0 });
  });

  it("records an HTTP failure without moving last_fetched_at", async () => {
    safeFetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      text: () => Promise.resolve(""),
    });
    const { inserted, updates, result } = await run([source()]);
    expect(inserted).toHaveLength(0);
    expect(updates).toHaveLength(1);
    expect(updates[0]).not.toHaveProperty("lastFetchedAt");
    expect(updates[0]!.lastFetchError).toBe("HTTP 503 from source URL.");
    expect(result.errors).toBe(1);
  });

  it("records a URL refused by the SSRF guard", async () => {
    safeFetchMock.mockRejectedValue(
      new Error("Blocked by SSRF guard: private address"),
    );
    const { updates, result } = await run([source()]);
    expect(updates[0]).not.toHaveProperty("lastFetchedAt");
    expect(updates[0]!.lastFetchError).toMatch(/^Blocked by SSRF guard/);
    expect(result.errors).toBe(1);
  });

  it("records a source without a URL", async () => {
    const { updates, result } = await run([source({ url: null })]);
    expect(safeFetchMock).not.toHaveBeenCalled();
    expect(updates[0]!.lastFetchError).toBe("Source has no URL to fetch.");
    expect(result.errors).toBe(1);
  });
});
