// [OP-520] `paginatedResponse()` returns a Response. Twelve list routes
// passed it to `Response.json()`, which serialised the Response object to
// `{}`: the plugin lists, API keys, developer apps, invoices, import jobs,
// push registrations, playground snippets and usage always answered empty.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const API = path.join(__dirname, "../../app/api");

function routes(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) routes(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

describe("paginatedResponse is returned, not wrapped", () => {
  it("no route passes paginatedResponse() to Response.json()", () => {
    const offenders = routes(API).filter((f) =>
      /Response\.json\(\s*paginatedResponse\(/.test(fs.readFileSync(f, "utf8")),
    );
    expect(offenders.map((f) => path.relative(API, f))).toEqual([]);
  });
});
