/**
 * [ARCTOS-FULL-2026-08-31 · Wave 8e · OP-080]
 *
 * `react-hooks/incompatible-library` was the last of the eight
 * compiler rules from `eslint-plugin-react-hooks@7` that was globally `off`.
 * The justification for it was true — "not fixable from here",
 * `@tanstack/react-table` returns functions that the compiler cannot
 * memoise — but it applied to 2,298 files, although it said something about
 * only TWO.
 *
 * Since this wave the rule is set to `error` and is switched off only for the
 * two files named explicitly. This test pins exactly
 * that — not ESLint's behaviour (the lint run checks that
 * itself), but the FORM of the exception: it must stay named and
 * countable.
 *
 * Decision: docs/ADR-028-tanstack-table-und-react-compiler.md
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WEB = path.join(__dirname, "../../..");
const CONFIG = path.join(WEB, "eslint.config.mjs");
const SRC = path.join(WEB, "src");

const EXCEPTIONS = [
  "src/app/(dashboard)/audit-log/page.tsx",
  "src/components/ui/data-table.tsx",
];

function allSources(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) allSources(p, acc);
    else if (/\.tsx?$/.test(p)) acc.push(p);
  }
  return acc;
}

describe("Wave 8e — incompatible-library is on, the exception is by name", () => {
  const config = readFileSync(CONFIG, "utf8");

  it("the rule is set to error globally, not to off", () => {
    expect(config).toMatch(/"react-hooks\/incompatible-library":\s*"error"/);
    // A global `off` would be the old version. Exactly ONE `off` may
    // appear — the one in the named exception block.
    const offs = [
      ...config.matchAll(/"react-hooks\/incompatible-library":\s*"off"/g),
    ];
    expect(offs).toHaveLength(1);
  });

  it("the exception block names exactly the two known files", () => {
    for (const file of EXCEPTIONS) {
      expect(config).toContain(`"${file}"`);
    }
  });

  it("there are exactly these two useLegacyTable call sites in the source", () => {
    // If this list grows without anyone touching the exception block, the
    // lint run fails. If it grows TOGETHER with the exception block, this test fails —
    // the decision then belongs in the ADR, not in a line.
    //
    // [OP-234] Since @tanstack/react-table 9 the hook of the v8-compatible
    // entry point is called `useLegacyTable` (from `@tanstack/react-table/legacy`); the name
    // `useReactTable` no longer appears in the source. Both spellings
    // count, so that a rollback to the old name would not go unnoticed.
    const hits = allSources(SRC)
      .filter((p) => !p.includes("__tests__"))
      .filter((p) =>
        /\buse(React|Legacy)Table\s*\(/.test(readFileSync(p, "utf8")),
      )
      .map((p) => `src/${path.relative(SRC, p).split(path.sep).join("/")}`)
      .sort();
    expect(hits).toEqual([...EXCEPTIONS].sort());
  });

  it("the decision is filed as an ADR and listed in the index", () => {
    const adr = path.join(
      WEB,
      "../../docs/ADR-028-tanstack-table-und-react-compiler.md",
    );
    const text = readFileSync(adr, "utf8");
    expect(text).toMatch(/^\*\*Status:\*\* Accepted/m);
    // The ADR must name the cross-check — a decision without the
    // evidence that the rule takes effect is exactly the kind of justification that
    // this audit has collected.
    expect(text).toContain("Gegengeprüft");
    const index = readFileSync(
      path.join(WEB, "../../docs/adr-index.md"),
      "utf8",
    );
    expect(index).toContain("ADR-028-tanstack-table-und-react-compiler.md");
  });
});
