// [OP-369] paginatedResponse(data, total, page, limit) — in that order.
//
// Fifteen routes passed `limit, offset` as the last two arguments, so their
// responses said page = 50 and limit = 0, and totalPages came out as
// Infinity (serialised as null). Both are plain numbers, so the compiler
// cannot tell them apart; this scan does.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const API_ROOT = join(process.cwd(), "src/app/api");

function routeFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) routeFiles(full, acc);
    else if (name === "route.ts") acc.push(full);
  }
  return acc;
}

describe("paginatedResponse argument order (OP-369)", () => {
  it("no route passes limit and offset where page and limit belong", () => {
    const wrong = routeFiles(API_ROOT)
      .filter((f) =>
        /paginatedResponse\([^;]*,\s*limit,\s*offset\s*\)/.test(
          readFileSync(f, "utf8"),
        ),
      )
      .map((f) => relative(API_ROOT, f).replace(/\\/g, "/"));
    expect(wrong).toEqual([]);
  });

  // [OP-369] Fourteen more routes passed the length of the fetched page (or of
  // a list of every id) as the total, so clients saw one page at most, or
  // the route loaded the whole table to count it. The total is a count()
  // query with the list's own filter.
  it("no route reports the length of a fetched array as the total", () => {
    const wrong = routeFiles(API_ROOT)
      .filter((f) =>
        /paginatedResponse\(\s*\w+,\s*\w+\.length\b/.test(
          readFileSync(f, "utf8"),
        ),
      )
      .map((f) => relative(API_ROOT, f).replace(/\\/g, "/"));
    expect(wrong).toEqual([]);
  });
});
