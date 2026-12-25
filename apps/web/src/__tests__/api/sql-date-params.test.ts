// [OP-380] No Date object may be interpolated into a raw drizzle sql``
// template.
//
// A value in sql`` reaches the postgres driver without a column to map it,
// and the driver does not serialise a Date there: it throws
// ERR_INVALID_ARG_TYPE ("The string argument must be of type string ...
// Received an instance of Date"). Measured on 2026-10-22; ten queries did
// this, among them GET /erm/maturity (500 on every request), the NIS2
// deadline monitor, the API-key expiry check and the regulatory source
// fetcher. The fix is an ISO string with a cast
// (${d.toISOString()}::timestamptz). Comparisons built with drizzle's own
// operators (gte(column, date)) are fine: the column maps the value.
//
// This scan finds identifiers declared as `new Date(...)` (or typed Date)
// and fails when one of them, or a bare `new Date(...)`, is interpolated
// into a sql`` template without being converted first.

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const REPO = path.resolve(__dirname, "../../../../..");
const ROOTS = ["apps/web/src", "apps/worker/src", "packages"].map((r) =>
  path.join(REPO, r),
);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "__tests__" || e.name === "tests") continue;
      sourceFiles(p, out);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

function findDateParams(source: string): string[] {
  // Comments may quote the bad pattern on purpose.
  const code = source
    .split("\n")
    .map((l) => (/^\s*(\/\/|\*)/.test(l) ? "" : l))
    .join("\n");
  if (!code.includes("sql`")) return [];

  const dateVars = new Set<string>();
  // `= new Date(...)` with nothing chained after the call.
  for (const m of code.matchAll(
    /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::\s*Date\s*)?=\s*new Date\((?:[^()]|\([^()]*\))*\)\s*;/g,
  )) {
    dateVars.add(m[1]!);
  }
  for (const m of code.matchAll(
    /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*:\s*Date\b/g,
  )) {
    dateVars.add(m[1]!);
  }

  const hits: string[] = [];
  for (const m of code.matchAll(/sql`((?:[^`\\]|\\.)*)`/g)) {
    for (const im of m[1]!.matchAll(/\$\{\s*([^}]+?)\s*\}/g)) {
      const expr = im[1]!;
      const bareNew = /^new Date\((?:[^()]|\([^()]*\))*\)$/.test(expr);
      if (bareNew || dateVars.has(expr)) {
        const line = code.slice(0, m.index).split("\n").length;
        hits.push(`line ${line}: \${${expr}}`);
      }
    }
  }
  return hits;
}

describe("sql`` templates take no Date objects (OP-380)", () => {
  it("the scan recognises the defect and its fix", () => {
    const bad = [
      "const cutoff = new Date(Date.now() - 1000);",
      "q.where(sql`${t.createdAt} >= ${cutoff}`);",
      "q.where(sql`${t.createdAt} >= ${new Date()}`);",
    ].join("\n");
    expect(findDateParams(bad)).toHaveLength(2);

    const good = [
      "const cutoff = new Date(Date.now() - 1000);",
      "const year = new Date().getUTCFullYear();",
      "q.where(sql`${t.createdAt} >= ${cutoff.toISOString()}::timestamptz`);",
      "q.where(sql`${t.year} = ${year}`);",
    ].join("\n");
    expect(findDateParams(good)).toEqual([]);
  });

  it("no source file interpolates a Date into sql``", () => {
    const offenders: string[] = [];
    for (const root of ROOTS) {
      for (const file of sourceFiles(root)) {
        for (const hit of findDateParams(fs.readFileSync(file, "utf8"))) {
          offenders.push(`${path.relative(REPO, file)} ${hit}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
