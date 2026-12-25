// [OP-428] A cron names its mail body by `bodyKey` inside `templateData`,
// which is stored as JSON: a misspelt key type-checks, and the recipient
// silently gets the stored English fallback instead. Every literal bodyKey
// in the worker's sources must be a key of the catalogue, and every
// placeholder of that entry must be passed in the call's `bodyParams`.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { messages } from "../../../packages/email/src/messages/en";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

function walk(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (e.name.endsWith(".ts")) acc.push(p);
  }
  return acc;
}

const catalogue = messages as Record<
  string,
  { title: string; message: string }
>;

describe("bodyKey literals in apps/worker/src (OP-428)", () => {
  const uses: Array<{ file: string; key: string; params: string }> = [];
  const unmatched: string[] = [];
  for (const file of walk(SRC)) {
    const src = readFileSync(file, "utf8");
    let matched = 0;
    // A ternary between two keys may be wrapped over several lines.
    for (const m of src.matchAll(
      /bodyKey:\s*(?:[^"`,]{0,160}?\?\s*)?"(\w+)"(?:\s*:\s*"(\w+)")?\s*,\s*bodyParams:\s*\{([\s\S]*?)\}/g,
    )) {
      for (const key of [m[1], m[2]].filter(Boolean) as string[]) {
        uses.push({ file, key, params: m[3] ?? "" });
      }
      matched++;
    }
    // Keys kept in a lookup table (`bodyKey: "x"` without bodyParams next to
    // it) and the call that forwards them (`bodyKey: group.bodyKey,
    // bodyParams: {...}`): each table key must get the forwarded params.
    const forwarded = [
      ...src.matchAll(/bodyKey:\s*[\w.]+\s*,\s*bodyParams:\s*\{([\s\S]*?)\}/g),
    ].map((m) => m[1] ?? "");
    const tableKeys = [
      ...src.matchAll(/bodyKey:\s*"(\w+)"\s*,(?!\s*bodyParams)/g),
    ].map((m) => m[1]!);
    if (forwarded.length > 0 && tableKeys.length > 0) {
      for (const key of tableKeys) {
        uses.push({ file, key, params: forwarded.join(" ") });
      }
      matched += tableKeys.length + forwarded.length;
    }
    // [OP-497] `catalogueNotification("key", {...})` (lib/notify.ts) builds
    // the stored text and the reference in one call; its result is forwarded
    // as `bodyKey: x.bodyKey, bodyParams: x.bodyParams`. The call carries the
    // key and the params, so it is checked like a literal.
    for (const m of src.matchAll(
      /catalogueNotification\(\s*"(\w+)"\s*,\s*\{([\s\S]*?)\}\s*,?\s*\)/g,
    )) {
      uses.push({ file, key: m[1]!, params: m[2] ?? "" });
    }
    matched += [
      ...src.matchAll(
        /bodyKey:\s*\w+\.bodyKey\s*,\s*bodyParams:\s*\w+\.bodyParams\b/g,
      ),
    ].length;
    // The helper's own signature names the property as a type.
    matched += [...src.matchAll(/\bbodyKey:\s*MailBodyKey\b/g)].length;
    const total = (src.match(/\bbodyKey:/g) ?? []).length;
    if (total !== matched) unmatched.push(`${file}: ${total - matched}`);
  }

  it("finds the migrated call sites", () => {
    expect(uses.length).toBeGreaterThan(0);
  });

  // A bodyKey the pattern does not recognise would escape both checks below.
  it("recognises every bodyKey property", () => {
    expect(unmatched).toEqual([]);
  });

  it("names only keys the catalogue has", () => {
    const unknown = uses.filter((u) => !(u.key in catalogue));
    expect(unknown.map((u) => `${u.file}: ${u.key}`)).toEqual([]);
  });

  it("passes every placeholder of the entry", () => {
    const missing: string[] = [];
    for (const u of uses) {
      const entry = catalogue[u.key];
      if (!entry) continue;
      const names = new Set(
        [...`${entry.title} ${entry.message}`.matchAll(/\{(\w+)\}/g)].map(
          (m) => m[1]!,
        ),
      );
      for (const n of names) {
        if (!new RegExp(`\\b${n}\\b`).test(u.params)) {
          missing.push(`${u.file}: ${u.key} lacks ${n}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
