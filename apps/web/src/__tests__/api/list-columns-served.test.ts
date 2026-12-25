// [OP-509 / OP-510] Every table column a list page renders must come from
// the route it fetches.
//
// Three list columns showed "—" for every row because no route ever sent the
// field: the documents' acknowledgment rate, the controls' "last tested" and
// the work items' responsible person. Nothing failed — a missing field is
// just undefined.
//
// For each page with `accessorKey: "<field>"` and a literal
// fetch("/api/v1/..."), the field must be named in one of the fetched route
// files, or be a column of a table the route selects whole
// (`.select().from(<table>)`, read from the Drizzle schemas).

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const WEB = path.resolve(__dirname, "../../..");
const APP = path.join(WEB, "src/app");
const API = path.join(APP, "api");
const SCHEMA = path.resolve(WEB, "../../packages/db/src/schema");

function walk(dir: string, name: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, name, acc);
    else if (e.name === name) acc.push(p);
  }
  return acc;
}

/** Field names per exported Drizzle table. */
function schemaColumns(): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  for (const file of fs.readdirSync(SCHEMA)) {
    if (!file.endsWith(".ts")) continue;
    const src = fs.readFileSync(path.join(SCHEMA, file), "utf8");
    const re =
      /export const (\w+) = pgTable\(\s*"[^"]+",\s*\{([\s\S]*?)\n\s{0,2}\}/g;
    for (const m of src.matchAll(re)) {
      const cols = new Set(
        [...m[2]!.matchAll(/^\s{4}(\w+):/gm)].map((c) => c[1]!),
      );
      tables.set(m[1]!, cols);
    }
  }
  return tables;
}

function routeFile(apiPath: string): string | null {
  const parts = apiPath
    .split("?")[0]!
    .replace(/\$\{[^}]+\}/g, "[id]")
    .replace(/^\/api\//, "")
    .split("/")
    .filter(Boolean);
  let dir = API;
  for (const part of parts) {
    const direct = path.join(dir, part);
    if (fs.existsSync(direct)) {
      dir = direct;
      continue;
    }
    const dyn = fs.existsSync(dir)
      ? fs.readdirSync(dir).find((d) => d.startsWith("["))
      : undefined;
    if (part.startsWith("[") && dyn) {
      dir = path.join(dir, dyn);
      continue;
    }
    return null;
  }
  const f = path.join(dir, "route.ts");
  return fs.existsSync(f) ? f : null;
}

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

describe("list columns are served by their route", () => {
  const tables = schemaColumns();
  const missing: string[] = [];

  for (const page of walk(APP, "page.tsx")) {
    if (page.includes(`${path.sep}api${path.sep}`)) continue;
    const src = fs.readFileSync(page, "utf8");
    const keys = [...src.matchAll(/accessorKey:\s*"(\w+)"/g)].map((m) => m[1]!);
    if (keys.length === 0) continue;
    const routes = [
      ...new Set(
        [...src.matchAll(/fetch\(\s*[`"](\/api\/v1\/[^`"]+)[`"]/g)]
          .map((m) => routeFile(m[1]!))
          .filter((r): r is string => r !== null),
      ),
    ];
    if (routes.length === 0) continue;
    const text = routes.map((r) => fs.readFileSync(r, "utf8")).join("\n");
    const whole = new Set<string>();
    for (const m of text.matchAll(/\.select\(\)\s*\.from\((\w+)\)/g)) {
      for (const c of tables.get(m[1]!) ?? []) whole.add(c);
    }
    for (const k of keys) {
      if (text.includes(k) || text.includes(snake(k)) || whole.has(k)) continue;
      missing.push(`${path.relative(WEB, page)}: ${k}`);
    }
  }

  it("names every rendered field in a fetched route", () => {
    expect(missing).toEqual([]);
  });
});
