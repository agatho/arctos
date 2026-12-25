// [OP-529] German texts use real umlauts and ß, never ae/oe/ue/ss.
//
// The predictive risk dashboard showed "Wichtigste Fruehwarnungen"; a sweep of
// the German catalogue found 67 more such spellings in 20 files ("haette",
// "Lueckenanalyse", "Standardmaessig", "ausserhalb", …). Two checks keep them
// out:
//
//  1. A word with ae/oe/ue/ss whose umlaut or ß spelling is used elsewhere in
//     the German catalogue is a transliteration. This needs no word list and
//     leaves "Quelle", "neue", "aktuell" or "Steuer" alone, because "Qülle",
//     "neü", "aktüll" and "Stüer" occur nowhere.
//  2. Stems that are always a transliteration in German UI text, for words
//     that occur only once and so have no correct twin for check 1.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DE = path.join(__dirname, "../../../messages/de");

/** Lower-case stems that are never correct German spelling. */
const KNOWN_TRANSLITERATIONS = [
  "frueh",
  "lueck",
  "rueck",
  "fuege",
  "gemaess",
  "massnahm",
  "schluessel",
  "ueber",
  "koenn",
  "moecht",
  "muess",
  "waehl",
  "aender",
  "pruef",
  "groess",
  "verfueg",
  "naechst",
  "spaet",
  "zusaetz",
  "moeglich",
  "gueltig",
  "loesch",
  "schliess",
  "regelmaess",
];

const WORD = /[A-Za-zÄÖÜäöüß]+/g;

function strings(node: unknown, at: string, out: Array<[string, string]>) {
  if (typeof node === "string") out.push([at, node]);
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node))
      strings(v, at ? `${at}.${k}` : k, out);
  return out;
}

const ENTRIES = fs
  .readdirSync(DE)
  .filter((f) => f.endsWith(".json"))
  .flatMap((f) =>
    strings(JSON.parse(fs.readFileSync(path.join(DE, f), "utf8")), f, []),
  );

const VOCABULARY = new Set(
  ENTRIES.flatMap(([, s]) => (s.match(WORD) ?? []).map((w) => w.toLowerCase())),
);

/** Every spelling of `word` with one or more pairs replaced. */
function respellings(word: string): string[] {
  const lower = word.toLowerCase();
  const pairs: Array<[number, string]> = [];
  for (const [pair, letter] of [
    ["ae", "ä"],
    ["oe", "ö"],
    ["ue", "ü"],
    ["ss", "ß"],
  ] as const) {
    for (let i = lower.indexOf(pair); i >= 0; i = lower.indexOf(pair, i + 1))
      pairs.push([i, letter]);
  }
  const out: string[] = [];
  for (let mask = 1; mask < 1 << Math.min(pairs.length, 4); mask++) {
    let s = lower;
    // Replace right to left so earlier indices stay valid.
    const chosen = pairs.filter((_, i) => mask & (1 << i));
    for (const [i, letter] of [...chosen].sort((a, b) => b[0] - a[0]))
      s = s.slice(0, i) + letter + s.slice(i + 2);
    out.push(s);
  }
  return out;
}

/** Acronyms and code-like tokens ("ISAE", "ToE", "OVERDUE") are not words. */
const isPlainWord = (w: string) => /^[A-ZÄÖÜ]?[a-zäöüß]+$/.test(w);

describe("German catalogue spells umlauts and ß", () => {
  it("has no word whose umlaut spelling is used elsewhere", () => {
    const offenders = ENTRIES.flatMap(([at, s]) =>
      (s.match(WORD) ?? [])
        .filter((w) => isPlainWord(w) && /ae|oe|ue|ss/i.test(w))
        .filter((w) => respellings(w).some((r) => VOCABULARY.has(r)))
        .map((w) => `${at}: ${w}`),
    );
    expect(offenders).toEqual([]);
  });

  it("has no known transliterated stem", () => {
    const offenders = ENTRIES.flatMap(([at, s]) =>
      (s.match(WORD) ?? [])
        .filter(isPlainWord)
        .filter((w) =>
          KNOWN_TRANSLITERATIONS.some((stem) => w.toLowerCase().includes(stem)),
        )
        .map((w) => `${at}: ${w}`),
    );
    expect(offenders).toEqual([]);
  });

  it("respells each pair independently", () => {
    expect(respellings("Fruehwarnungen")).toEqual(["frühwarnungen"]);
    expect(respellings("ausserhalb")).toContain("außerhalb");
    expect(respellings("Quelle")).toEqual(["qülle"]);
  });
});
