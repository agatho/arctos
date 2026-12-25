// [OP-533] The programme templates are bilingual reference data: English in
// `name` / `title` / `description`, German in the `...De` fields. No database
// needed; importing the seed module only creates the lazy client.

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { PROGRAMME_TEMPLATE_SEEDS } from "../../src/seeds/programme-templates";

interface TextItem {
  where: string;
  field: string;
  en: string | undefined;
  de: string | undefined;
  /** Column length of the English and German column, if limited. */
  max?: number;
}

function collectTexts(): TextItem[] {
  const out: TextItem[] = [];
  for (const t of PROGRAMME_TEMPLATE_SEEDS) {
    const at = t.code;
    out.push({ where: at, field: "name", en: t.name, de: t.nameDe, max: 200 });
    out.push({
      where: at,
      field: "description",
      en: t.description,
      de: t.descriptionDe,
    });
    for (const p of t.phases) {
      const w = `${at}/phase ${p.code}`;
      out.push({ where: w, field: "name", en: p.name, de: p.nameDe, max: 200 });
      if (p.description !== undefined || p.descriptionDe !== undefined) {
        out.push({
          where: w,
          field: "description",
          en: p.description,
          de: p.descriptionDe,
        });
      }
      for (const g of p.gateCriteria ?? []) {
        out.push({
          where: `${w}/gate ${g.check}`,
          field: "description",
          en: g.description,
          de: g.descriptionDe,
        });
      }
    }
    for (const s of t.steps) {
      const w = `${at}/step ${s.code}`;
      out.push({ where: w, field: "name", en: s.name, de: s.nameDe, max: 300 });
      if (s.description !== undefined || s.descriptionDe !== undefined) {
        out.push({
          where: w,
          field: "description",
          en: s.description,
          de: s.descriptionDe,
        });
      }
      (s.subtasks ?? []).forEach((sub, i) => {
        const ws = `${w}/subtask ${i + 1}`;
        out.push({
          where: ws,
          field: "title",
          en: sub.title,
          de: sub.titleDe,
          max: 300,
        });
        if (sub.description !== undefined || sub.descriptionDe !== undefined) {
          out.push({
            where: ws,
            field: "description",
            en: sub.description,
            de: sub.descriptionDe,
          });
        }
      });
    }
  }
  return out;
}

const texts = collectTexts();
const label = (t: TextItem) => `${t.where} ${t.field}`;

// Words that occur in German sentences and not in English ones. Matched as
// whole words, case-insensitively (the same heuristic as the catalog
// translation tests).
const GERMAN_WORDS =
  /\b(und|oder|der|die|das|des|dem|den|für|mit|nicht|bei|nach|wird|werden|sind|ist|eine?|einer|eines|einem|einen|auch|durch|über|unter|zur|zum|vom|pro|inkl|ggf|bzw|sowie|sicherstellen|erstellen|festlegen|durchführen|prüfen|Maßnahmen?|Geltungsbereich|Leitung|Nachweis|Schritt|Verantwortliche?r?)\b/i;

describe("programme template texts (OP-533)", () => {
  it("seeds the seven standard templates", () => {
    expect(PROGRAMME_TEMPLATE_SEEDS.map((t) => t.code).sort()).toEqual(
      [
        "cis-v8-ig1",
        "cis-v8-ig2",
        "cis-v8-ig3",
        "gdpr-2016-679",
        "iso22301-2019",
        "iso27001-2022",
        "iso42001-2023",
      ].sort(),
    );
    expect(texts.length).toBeGreaterThan(1000);
  });

  it("has an English and a German text for every item", () => {
    const missing = texts
      .filter((t) => !t.en?.trim() || !t.de?.trim())
      .map(label);
    expect(missing).toEqual([]);
  });

  it("keeps the English free of German", () => {
    const german = texts
      .filter(
        (t) => /[äöüÄÖÜß]/.test(t.en ?? "") || GERMAN_WORDS.test(t.en ?? ""),
      )
      .map((t) => `${label(t)}: ${t.en}`);
    expect(german).toEqual([]);
  });

  it("gives German readers German, not a copy of the English", () => {
    const copies = texts
      .filter((t) => t.en === t.de)
      .map((t) => `${label(t)}: ${t.en}`);
    expect(copies).toEqual([]);
  });

  it("writes German with umlauts, never with transliterations", () => {
    const transliterated =
      /\b(fuer|ueber|Massnahme|Pruef|Schluessel|Aenderung|Loeschung|Authorisiert)/i;
    expect(
      texts.filter((t) => transliterated.test(t.de ?? "")).map(label),
    ).toEqual([]);
  });

  it("fits every text into its column", () => {
    const tooLong = texts
      .filter(
        (t) =>
          t.max !== undefined &&
          ((t.en ?? "").length > t.max || (t.de ?? "").length > t.max),
      )
      .map(label);
    expect(tooLong).toEqual([]);
  });

  it("writes no German in the seed modules' code comments", () => {
    for (const file of [
      "programme-templates.ts",
      "cis-controls-templates.ts",
      "programme-template-types.ts",
    ]) {
      const comments = readFileSync(
        join(__dirname, "../../src/seeds", file),
        "utf8",
      )
        .split("\n")
        .filter((line) => line.trim().startsWith("//"));
      expect(
        comments.filter(
          (line) => /[äöüÄÖÜß]/.test(line) || GERMAN_WORDS.test(line),
        ),
        file,
      ).toEqual([]);
    }
  });
});
