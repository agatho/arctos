/**
 * [OP-546] The engine text of `packages/bpmn` and its catalogue here.
 *
 * The engine holds its sentences in English (`packages/bpmn/src/i18n/en`)
 * and asks the host for a translation per key (`arctos-bpmn-canvas.tsx`,
 * `bpmn.engine.*`). Two copies of the English text can drift apart, and a
 * German entry that lacks a key falls back to English without anyone
 * noticing. This test holds them together:
 *
 *   - `en/bpmn.json` `engine` is exactly the engine's English catalogue;
 *   - `de/bpmn.json` `engine` has the same keys, each with the same
 *     placeholders, and no entry that is still the English sentence.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { EN_TEXT } from "@grc/bpmn/i18n";

const MESSAGES = path.join(__dirname, "../../../messages");

function engineOf(locale: string): Record<string, string> {
  const json = JSON.parse(
    readFileSync(path.join(MESSAGES, locale, "bpmn.json"), "utf8"),
  ) as { engine?: unknown };
  const flat: Record<string, string> = {};
  const walk = (node: unknown, prefix: string): void => {
    if (typeof node === "string") {
      flat[prefix] = node;
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      walk(v, prefix ? `${prefix}.${k}` : k);
    }
  };
  walk(json.engine ?? {}, "");
  return flat;
}

const placeholders = (s: string): string[] =>
  [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("OP-546 engine text", () => {
  it("en/bpmn.json engine is exactly the engine's English catalogue", () => {
    expect(engineOf("en")).toEqual({ ...EN_TEXT });
  });

  it("de/bpmn.json engine has every key, with the same placeholders", () => {
    const de = engineOf("de");
    expect(Object.keys(de).sort()).toEqual(Object.keys(EN_TEXT).sort());
    for (const [key, en] of Object.entries(EN_TEXT)) {
      expect(placeholders(de[key] ?? ""), key).toEqual(placeholders(en));
    }
  });

  it("de/bpmn.json engine has no sentence left in English", () => {
    // A word both languages share ("Signal", "Pool", "Name", "min") or a
    // pure placeholder pattern ("{title} ({reason})") is the same in German
    // on purpose; a phrase of three or more words is not.
    const words = (s: string): number =>
      s.replace(/\{\w+\}/g, " ").match(/[A-Za-z]{2,}/g)?.length ?? 0;
    const de = engineOf("de");
    const untranslated = Object.entries(EN_TEXT)
      .filter(([key, en]) => de[key] === en && words(en) >= 3)
      .map(([key]) => key);
    expect(untranslated).toEqual([]);
  });
});
