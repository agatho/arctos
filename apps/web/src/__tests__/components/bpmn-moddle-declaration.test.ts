/**
 * [ARCTOS-FULL-2026-08-31 · OP-038] Two ambient `declare module "bpmn-moddle"`.
 *
 * **What the register claims** (`OFFENE-PUNKTE-REGISTER.md`, OP-038, from
 * `STUFE2-B2-EINBINDUNG.md` §5.1 item 2): "the narrower app version knows
 * neither `ModdleWarning` nor the two-argument `toXML` signature".
 *
 * **Checked against the code, that is no longer true.** Measured on
 * 2026-09-02, both files carry `ModdleWarning`, `FromXmlResult`,
 * `ToXmlOptions` and `toXML(element, options)`;
 * `apps/web/src/types/bpmn-moddle.d.ts` says in its own header: "The
 * declarations are now identical in substance; when one changes, change
 * both." The reported type error when importing `@grc/bpmn` from `apps/web`
 * no longer occurs — `npx tsc --noEmit -p apps/web/tsconfig.json` runs
 * through without errors with the `@grc/bpmn/grc` and `@grc/bpmn/draw`
 * imports of the diagram surface.
 *
 * **What remains** is the finding behind it: two ambient declarations of the
 * same module in two TypeScript programs are a silent source of errors, and
 * the sentence "change both" is a comment, not a guard. Exactly this missing
 * guard is the cause that allowed the drift to arise in the first place.
 *
 * **Why a guard here and not the merge.** The merge touches
 * `packages/bpmn/src/model/bpmn-moddle.d.ts` (file ownership of another
 * strand) and `apps/web/src/types/`. This test keeps the two versions in
 * line until the responsible strand unifies them; it is the cheaper half and
 * the one that bites immediately.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..", "..");
const APP_DECL = join(ROOT, "apps", "web", "src", "types", "bpmn-moddle.d.ts");
const PKG_DECL = join(
  ROOT,
  "packages",
  "bpmn",
  "src",
  "model",
  "bpmn-moddle.d.ts",
);

/**
 * The declaration block without comments and whitespace.
 *
 * What is compared is the **substance**, not the text: the two files justify
 * themselves differently, and they are meant to. What must match is the type
 * surface.
 */
function surface(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};,()<>|])\s*/g, "$1")
    .trim();
}

describe("OP-038 — the two bpmn-moddle declarations", () => {
  it("describe the same type surface", () => {
    // If this comparison breaks, exactly the source of errors the register
    // describes is back: one program knows a signature, the other does not,
    // and the same source text compiles in one place and not in the other.
    expect(surface(APP_DECL)).toBe(surface(PKG_DECL));
  });

  it("both carry the parts whose absence the register reports", () => {
    // The evidence for the correction to the register: the specifically
    // named gaps ("knows neither ModdleWarning nor the two-argument toXML
    // signature") are closed in **both** versions.
    for (const path of [APP_DECL, PKG_DECL]) {
      const text = readFileSync(path, "utf8");
      expect(text, `${path}: ModdleWarning missing`).toContain(
        "interface ModdleWarning",
      );
      expect(text, `${path}: ToXmlOptions missing`).toContain(
        "interface ToXmlOptions",
      );
      expect(
        /toXML\(\s*element:\s*ModdleElement,\s*options\?:\s*ToXmlOptions,?\s*\)/.test(
          text,
        ),
        `${path}: two-argument toXML signature missing`,
      ).toBe(true);
    }
  });

  it("there are exactly these two and no third", () => {
    // A third version would be the next stage of the same error. The test
    // counts them instead of trusting that nobody creates one.
    const found = declarationsUnder(join(ROOT, "apps"))
      .concat(declarationsUnder(join(ROOT, "packages")))
      .sort();
    expect(found).toEqual([APP_DECL, PKG_DECL].sort());
  });
});

/** All `.d.ts` under `dir` that contain `declare module "bpmn-moddle"`. */
function declarationsUnder(dir: string): string[] {
  // [ARCTOS-FULL-2026-08-31 / Wave 4b-5 · OP-173] Until `apps/web` was added
  // to the lint ratchet, this read
  //
  //     const { readdirSync, statSync } = require("node:fs") as typeof import("node:fs");
  //
  // — a `require()` in a file that, three lines further up, already imports
  // the same module statically and works with `import.meta.dirname`, and is
  // therefore unquestionably an ES module. Measured:
  // `node --input-type=module -e 'require("node:fs")'` -> `ReferenceError:
  // require is not defined in ES module scope`. It was carried solely by the
  // CJS interop of the Vitest runner; under any native ESM loader the
  // function would have died on its first call. On top of that,
  // `as typeof import("node:fs")` was an assertion about a value that
  // TypeScript does not know here at all — it would have covered any typo in
  // the module name. Both go away with the static import.
  const out: string[] = [];
  const walk = (current: string): void => {
    // [OP-257 · js/file-system-race] Previously: `readdirSync(current)`, then
    // `statSync(full)`, then `readFileSync(full)` — between check and use
    // there is a window in which the entry can change. The kind of entry now
    // comes from the SAME `readdir` call; so there is no window any more and
    // one system call fewer per entry.
    //
    // A difference that deserves naming: `statSync` follows a symlink,
    // `dirent.isDirectory()` does not. For this tree that is without
    // consequence — `node_modules` is excluded, and that is where the only
    // linked directories sit (npm workspaces).
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (
        entry.name === "node_modules" ||
        entry.name === ".next" ||
        entry.name === "dist"
      ) {
        continue;
      }
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!full.endsWith(".d.ts")) continue;
      if (
        /declare\s+module\s+["']bpmn-moddle["']/.test(
          readFileSync(full, "utf8"),
        )
      ) {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out;
}
