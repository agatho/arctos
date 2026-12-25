// client-pagination-contract.test.ts — the guard for OP-050.
//
// [ARCTOS-FULL-2026-08-31 · OP-050]
//
// Why a test over the source and not a lint rule and not a
// runtime check:
//
//   * A **lint rule** sees `limit=200` in a string, but not
//     where the string points. It would have to forbid every URL with a large
//     number — including the three that are correct today because their route
//     does not speak the contract at all. A rule that has to be switched off
//     in three files will be switched off in the fourth as well.
//   * A **runtime check in the fetch helper** only catches whoever uses the
//     helper. But the defect is precisely that 30 places call `fetch()`
//     directly. The helper (`lib/api-client.ts`) is the repair, not the
//     guard.
//   * This test can do both things that matter: it reads the call site **and**
//     resolves the target route. It does not forbid "large number" but the
//     actual pairing — *client asks for more than `MAX_PAGE_SIZE` from a
//     route that uses `paginate()`*. Exactly that ends in 422 and exactly that
//     is the finding.
//
// The second, more important part: the handover list `NOT_YET_ON_CONTRACT`. Three
// call sites today ask for more than 100 from routes that do NOT use
// `paginate()` but clamp to 500 themselves. They work — until someone switches
// the route to the contract. Then this test turns red, and it does so at the
// call site, not only in a tenant's browser. An entry that no longer
// applies also makes the test fail: an exception list that does not have to
// shrink is not an exception list.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { MAX_PAGE_SIZE } from "@/lib/pagination-contract";

const WEB_SRC = join(__dirname, "../..");
const API_ROOT = join(WEB_SRC, "app/api/v1");

/**
 * Call sites that request more than `MAX_PAGE_SIZE` but whose target route
 * does not use `paginate()` (it clamps to 500 itself and knows no
 * `page`). No 422 today — but no contract either.
 *
 * Switching the routes over lies with strand 1a; see
 * `docs/UMSETZUNG-WELLE-1B.md`, section "What 1a must take over".
 */
const NOT_YET_ON_CONTRACT: ReadonlyArray<string> = [
  "app/(dashboard)/eam/applications/page.tsx",
  "app/(dashboard)/eam/data-flows/page.tsx",
  "app/(dashboard)/programmes/[id]/events/page.tsx",
  // File authority of strand 1c (apps/web/src/components/**) — the same situation:
  // `GET /api/v1/processes/[id]/audit-trail` and
  // `GET /api/v1/compliance/frameworks/[code]` clamp by themselves.
  "components/process/process-audit-trail-tab.tsx",
  "components/documents/ai-draft-policy-dialog.tsx",
];

/**
 * Call sites under another owner's file authority that violate the contract
 * and were not allowed to be touched in this wave. The list MUST become empty.
 *
 * **It is empty.** Listed here were `process-controls-tab.tsx` (selection
 * dialog for controls) and `process-review-config.tsx` (reviewer selection);
 * both requested `limit=200` from a `paginate()` route, received 422 and showed
 * the result as an empty list — one as "this organisation has no
 * controls", the other as "there is nobody who could be entered as a
 * reviewer". Both now go through `fetchAllPages` and, on
 * error, say that something failed instead of inventing a statement about the
 * data.
 *
 * A new entry here needs the same evidence as an entry in
 * `NOT_YET_ON_CONTRACT`: which route, why not now, and who follows up on it.
 */
const HANDOVER_1C: ReadonlyArray<string> = [];

interface CallSite {
  file: string;
  line: number;
  limit: number;
  url: string | null;
}

/**
 * `path.relative()` returns backslash-separated paths on Windows; every entry
 * in `NOT_YET_ON_CONTRACT` / `HANDOVER_1C` is written with forward slashes.
 * Without this, every finding fails to match its allowlist entry on Windows
 * (`app\(dashboard)\...` !== `app/(dashboard)/...`), producing both a false
 * "entry no longer applies" and a false "unknown call site" at once.
 */
function toPosix(p: string): string {
  return p.split("\\").join("/");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p);
  }
  return out;
}

/**
 * Resolves `/api/v1/foo/${bar}/baz` to the matching `route.ts`. Dynamic
 * segments are mapped to the single `[…]` directory of that level.
 */
function routeFor(url: string): string | null {
  const urlPath = url.split("?")[0];
  if (!urlPath.startsWith("/api/v1/")) return null;
  let dir = API_ROOT;
  for (const seg of urlPath
    .slice("/api/v1/".length)
    .split("/")
    .filter(Boolean)) {
    const literal = join(dir, seg);
    if (
      !/\$\{/.test(seg) &&
      existsSync(literal) &&
      statSync(literal).isDirectory()
    ) {
      dir = literal;
      continue;
    }
    const dynamicDir = readdirSync(dir).find(
      (e) => /^\[.*\]$/.test(e) && statSync(join(dir, e)).isDirectory(),
    );
    if (!dynamicDir) return null;
    dir = join(dir, dynamicDir);
  }
  const rf = join(dir, "route.ts");
  return existsSync(rf) ? rf : null;
}

/**
 * Collects every place where client code sends a page size above
 * `MAX_PAGE_SIZE` to its own API — as `?limit=NNN` in a URL
 * or as `limit: "NNN"` in a `URLSearchParams` object.
 */
function callSites(): CallSite[] {
  const files = walk(WEB_SRC).filter(
    (f) =>
      !f.includes(`${join("app", "api")}`) &&
      !f.includes("__tests__") &&
      !f.endsWith("api-client.ts") &&
      !f.endsWith("pagination-contract.ts"),
  );
  const hits: CallSite[] = [];

  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      // Comments do not count — they often describe the defect.
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      const matches = [
        ...line.matchAll(/limit=(\d+)/g),
        ...line.matchAll(/limit:\s*"(\d+)"/g),
      ];
      for (const m of matches) {
        const n = Number(m[1]);
        if (n <= MAX_PAGE_SIZE) continue;
        // URL on the same line or — for URLSearchParams — in the file.
        const inline = line.match(/["'`](\/api\/v1\/[^"'`?\s]*)/);
        const inFile = lines
          .slice(Math.max(0, i - 15), i + 15)
          .join("\n")
          .match(/["'`](\/api\/v1\/[^"'`?\s]*)/);
        hits.push({
          file: toPosix(relative(WEB_SRC, file)),
          line: i + 1,
          limit: n,
          url: (inline ?? inFile)?.[1] ?? null,
        });
      }
    });
  }
  return hits;
}

function usesPaginate(url: string | null): boolean {
  if (!url) return false;
  const rf = routeFor(url);
  if (!rf) return false;
  return /\bpaginate\s*\(/.test(readFileSync(rf, "utf8"));
}

describe("OP-050 — no client call above MAX_PAGE_SIZE against a paginate() route", () => {
  const all = callSites();

  it("finds no call site that would run into 422", () => {
    const violations = all
      .filter((f) => usesPaginate(f.url))
      // The handover to 1c is by name, dated and cross-checked in the next
      // test — it must not grow and has to disappear.
      .filter((f) => !HANDOVER_1C.includes(f.file))
      .map(
        (f) =>
          `${f.file}:${f.line} — limit=${f.limit} against ${f.url} ` +
          `(route uses paginate() ⇒ 422 ⇒ empty list)`,
      );
    expect(violations).toEqual([]);
  });

  it("keeps the handover list to strand 1c current", () => {
    const open = all
      .filter((f) => HANDOVER_1C.includes(f.file))
      .map((f) => f.file);
    // Every listed file must still violate; otherwise the entry is dead
    // and belongs removed (together with this line in the log).
    for (const file of HANDOVER_1C) {
      expect(
        open,
        `${file} is fixed — remove its entry from HANDOVER_1C`,
      ).toContain(file);
    }
  });

  it("keeps NOT_YET_ON_CONTRACT current: none of these routes uses paginate()", () => {
    for (const file of NOT_YET_ON_CONTRACT) {
      const hits = all.filter((f) => f.file === file);
      expect(
        hits.length,
        `${file} no longer asks for more than ${MAX_PAGE_SIZE} — remove its ` +
          `entry from NOT_YET_ON_CONTRACT`,
      ).toBeGreaterThan(0);
      for (const f of hits) {
        expect(
          usesPaginate(f.url),
          `${file}:${f.line} — the route ${f.url} now uses paginate(). ` +
            `The call site must move to ${MAX_PAGE_SIZE} plus paging, ` +
            `otherwise it gets 422 from now on.`,
        ).toBe(false);
      }
    }
  });

  it("knows no call site outside the two lists", () => {
    const known = new Set([...NOT_YET_ON_CONTRACT, ...HANDOVER_1C]);
    const unknown = all
      .filter((f) => !known.has(f.file))
      .map((f) => `${f.file}:${f.line} (limit=${f.limit} → ${f.url})`);
    expect(unknown).toEqual([]);
  });
});
