// [OP-529] Computed keys over a literal list must exist in every locale.
//
// `scripts/audit-i18n-usage.mjs` matches literal `t("…")` calls; a computed
// key such as `t(`filters.${f}`)` is only recorded as "reachable prefix" and
// never checked. That is how `["all", "gaps", …].map((f) => t(`filters.${f}`))`
// on the SoA gap analysis rendered `ismsIntelligence.soaGap.filters.gaps` as
// visible text for months: the catalogue spelled the key `gapsOnly`.
//
// When the interpolated value comes from a list of string literals in the
// same file, the full set of keys is known statically. This test resolves
// exactly that case: an inline `["a", "b"].map((v) => … t(`p.${v}`) …)` or a
// module-level `const LIST = ["a", "b"] as const` mapped the same way, with
// `t` bound by `useTranslations("<ns>")` in the same file.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "../..");
const MESSAGES = path.join(SRC, "../messages");

type Tree = Record<string, unknown>;

/** The merged catalogue of one locale, built like `build-messages.ts`. */
function catalogue(locale: string): Tree {
  const dir = path.join(MESSAGES, locale);
  const merged: Tree = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const ns = file
      .replace(/\.json$/, "")
      .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    merged[ns] = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  }
  const common = (merged.common ?? {}) as Tree;
  return {
    ...common,
    ...merged,
    common: { ...common, ...((common.common ?? {}) as Tree) },
  };
}

function has(tree: Tree, key: string): boolean {
  let node: unknown = tree;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null || !(part in node))
      return false;
    node = (node as Tree)[part];
  }
  return typeof node === "string";
}

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "__tests__" || e.name === "node_modules") continue;
      sources(p, out);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name))
      out.push(p);
  }
  return out;
}

/** Index just past the `)` that closes the `(` at `open`, skipping quotes. */
function closeParen(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const end = src.indexOf(c, i + 1);
      if (end < 0) return src.length;
      i = end;
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return src.length;
}

const STRING_LIST = String.raw`\[\s*((?:"[^"\n]*"\s*,\s*)*"[^"\n]*"\s*,?\s*)\]`;
const literals = (list: string) =>
  [...list.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface ComputedKeyUse {
  file: string;
  key: string;
}

/** Every key a literal-list `.map` with a computed `t()` key produces. */
function computedKeys(file: string, src: string): ComputedKeyUse[] {
  const namespaces = new Map<string, Set<string>>();
  for (const m of src.matchAll(
    /(?:const|let)\s+(\w+)\s*=\s*useTranslations\(\s*(?:"([^"]*)")?\s*\)/g,
  )) {
    const set = namespaces.get(m[1]) ?? new Set<string>();
    set.add(m[2] ?? "");
    namespaces.set(m[1], set);
  }
  if (namespaces.size === 0) return [];

  const named = new Map<string, string[]>();
  for (const m of src.matchAll(
    new RegExp(
      String.raw`^(?:export\s+)?const\s+(\w+)(?:\s*:[^=\n]+)?\s*=\s*${STRING_LIST}\s*(?:as\s+const\s*)?;`,
      "gm",
    ),
  ))
    named.set(m[1], literals(m[2]));

  const maps: Array<{ values: string[]; open: number; param: string }> = [];
  const mapCall = String.raw`\.map\(\s*\(?\s*(\w+)\b[^)=]*\)?\s*=>`;
  for (const m of src.matchAll(new RegExp(STRING_LIST + mapCall, "g"))) {
    const open = m.index + m[0].indexOf(".map(") + 4;
    maps.push({ values: literals(m[1]), open, param: m[2] });
  }
  for (const [name, values] of named) {
    for (const m of src.matchAll(
      new RegExp(String.raw`\b${escapeRegex(name)}\s*` + mapCall, "g"),
    )) {
      const open = m.index + m[0].indexOf(".map(") + 4;
      maps.push({ values, open, param: m[1] });
    }
  }

  const out: ComputedKeyUse[] = [];
  for (const { values, open, param } of maps) {
    const body = src.slice(open, closeParen(src, open));
    for (const [bind, nsSet] of namespaces) {
      if (nsSet.size !== 1) continue; // ambiguous binding name
      const ns = [...nsSet][0];
      const call = new RegExp(
        String.raw`(?<![\w.$])${escapeRegex(bind)}\(\s*\x60([^\x60$]*)\$\{\s*${escapeRegex(param)}\s*\}([^\x60$]*)\x60`,
        "g",
      );
      for (const c of body.matchAll(call))
        for (const v of values) {
          // An empty entry is the "all" option of a filter list; the call
          // sites guard it (`status ? t(`s.${status}`) : t("all")`).
          if (v === "") continue;
          const key = [ns, `${c[1]}${v}${c[2]}`].filter(Boolean).join(".");
          out.push({ file: path.relative(SRC, file), key });
        }
    }
  }
  return out;
}

const USES = sources(SRC).flatMap((f) =>
  computedKeys(f, fs.readFileSync(f, "utf8")),
);

describe("computed i18n keys over literal lists", () => {
  it("finds the call sites it is meant to check", () => {
    expect(
      USES.some((u) => u.key === "ismsIntelligence.soaGap.filters.gaps"),
    ).toBe(true);
  });

  for (const locale of ["en", "de"]) {
    it(`every such key exists in ${locale}`, () => {
      const tree = catalogue(locale);
      const missing = USES.filter((u) => !has(tree, u.key)).map(
        (u) => `${u.file}\t${u.key}`,
      );
      expect([...new Set(missing)]).toEqual([]);
    });
  }

  it("resolves inline and named lists", () => {
    const inline = computedKeys(
      "x.tsx",
      `const t = useTranslations("ns");\n["a", "b"].map((f) => <b>{t(\`p.\${f}.label\`)}</b>)`,
    ).map((u) => u.key);
    expect(inline).toEqual(["ns.p.a.label", "ns.p.b.label"]);
    const named = computedKeys(
      "x.tsx",
      `const LIST = ["c"] as const;\nconst t = useTranslations("ns");\nLIST.map((v) => t(\`q.\${v}\`))`,
    ).map((u) => u.key);
    expect(named).toEqual(["ns.q.c"]);
  });
});
