// [OP-503] Message catalogues once carried UTF-8 text that had been decoded
// as Windows-1252 and saved again ("â€”" for "—", "fÃ¼r" for "für"). Such
// text renders as garbage in the UI, so any catalogue containing these byte
// patterns fails here.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Lead bytes of a two-byte UTF-8 sequence read as Windows-1252, followed by a
// continuation byte read the same way; plus the three-byte punctuation lead.
// Built from code points so the source stays ASCII: a literal non-breaking
// space in a regex literal trips no-irregular-whitespace.
const cp = (...codes: number[]) => String.fromCharCode(...codes);
const MOJIBAKE = new RegExp(
  `${cp(0xe2, 0x20ac)}|${cp(0xc3)}[${cp(0x80)}-${cp(0xbf)}]|${cp(0xc2)}[${cp(0xa0)}-${cp(0xbf)}]`,
);

const ROOTS = [
  join(__dirname, "../../../messages"),
  join(__dirname, "../../../../../packages/email/src"),
];

// [OP-505] Only the source catalogues count. `messages/de.json` and
// `messages/en.json` are bundles that scripts/build-messages.ts generates
// (git-ignored); a stale local bundle failed this test on a clean tree.
function jsonFiles(dir: string, depth = 0): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return jsonFiles(path, depth + 1);
    if (dir === ROOTS[0] && depth === 0) return [];
    return name.endsWith(".json") ? [path] : [];
  });
}

describe("message catalogues", () => {
  it("detects the mojibake shapes", () => {
    expect(MOJIBAKE.test("images â€” max 50MB")).toBe(true);
    expect(MOJIBAKE.test("Landesamt fÃ¼r Datenschutz")).toBe(true);
    expect(MOJIBAKE.test("images — max 50MB, für, Ärger, ½")).toBe(false);
  });

  it("contain no double-encoded UTF-8", () => {
    const offenders = ROOTS.flatMap(jsonFiles).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line, i) => ({ line, at: `${file}:${i + 1}` }))
        .filter(({ line }) => MOJIBAKE.test(line))
        .map(({ at }) => at),
    );
    expect(offenders).toEqual([]);
  });
});
