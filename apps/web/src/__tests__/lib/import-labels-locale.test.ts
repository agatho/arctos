// [OP-497] Import wizard labels, validation messages and the template header
// row follow the requester's language; codes + params stay stable.
import { describe, it, expect, vi, beforeEach } from "vitest";
import deImport from "../../../messages/de/import.json";
import enImport from "../../../messages/en/import.json";
import deServerOutput from "../../../messages/de/server-output.json";
import enServerOutput from "../../../messages/en/server-output.json";

const executeMock = vi.fn(async (): Promise<unknown[]> => []);

vi.mock("@grc/db", () => ({
  db: { execute: () => executeMock() },
}));

import { validateRows, resolveFK } from "@/lib/import-export/validation-engine";
import { autoDetectMapping } from "@/lib/import-export/column-mapper";
import { generateTemplate } from "@/lib/import-export/export-engine";
import {
  ENTITY_REGISTRY,
  getEntityDefinition,
} from "@/lib/import-export/entity-registry";
import {
  importErrorText,
  importFieldLabel,
  importFieldLabels,
} from "@/lib/import-export/import-labels";
import {
  importErrorDisplay,
  type ImportTranslator,
} from "@/lib/import-export/import-error-text";
import { translatorFromTrees } from "@/lib/output-i18n";

beforeEach(() => {
  executeMock.mockReset();
  executeMock.mockResolvedValue([]);
});

const ROW = { Titel: "", Kategorie: "galactic", Quelle: "erm" };
const MAPPING = {
  Titel: "title",
  Kategorie: "risk_category",
  Quelle: "risk_source",
};

describe("validation messages", () => {
  it("carry a stable code and params in either language", async () => {
    const de = await validateRows([ROW], MAPPING, "risk", "org-1", "de");
    const en = await validateRows([ROW], MAPPING, "risk", "org-1", "en");
    const strip = (r: typeof de) =>
      r.errors.map(({ code, params, field, row }) => ({
        code,
        params,
        field,
        row,
      }));
    expect(strip(de)).toEqual(strip(en));
    expect(de.errors.map((e) => e.code)).toEqual(["required", "invalidEnum"]);
    expect(de.errors[1]!.params).toMatchObject({
      field: "risk_category",
      value: "galactic",
    });
  });

  it("render the error text in the request's language with field labels", async () => {
    const de = await validateRows([ROW], MAPPING, "risk", "org-1", "de");
    const en = await validateRows([ROW], MAPPING, "risk", "org-1", "en");
    expect(de.errors[0]!.error).toBe("Titel ist ein Pflichtfeld.");
    expect(en.errors[0]!.error).toBe("Title is required.");
    expect(de.errors[1]!.error).toContain("„galactic“ für Kategorie");
    expect(en.errors[1]!.error).toContain("'galactic' for Category");
  });

  it("report an unresolved reference with code, params and the table label", async () => {
    const rule = getEntityDefinition("risk")!.fkResolutionRules[0]!;
    const result = await resolveFK(rule, "nobody@example.com", "org-1");
    expect(result.success).toBe(false);
    expect(result.code).toBe("fkNoMatch");
    expect(
      importErrorText("de", "risk", result.code!, result.params),
    ).toContain("in Benutzer");
    expect(
      importErrorText("en", "risk", result.code!, result.params),
    ).toContain("in users");
  });

  it("are rendered by the page from code + params in its own language", () => {
    const t = (tree: Record<string, unknown>): ImportTranslator =>
      translatorFromTrees(tree, deImport as Record<string, unknown>);
    const stored = {
      error: "Titel ist ein Pflichtfeld.",
      code: "required" as const,
      params: { field: "title" },
    };
    expect(
      importErrorDisplay(
        t(enImport as Record<string, unknown>),
        "risk",
        stored,
      ),
    ).toBe("Title is required.");
    // A legacy entry without a code keeps its stored text.
    expect(
      importErrorDisplay(t(enImport as Record<string, unknown>), "risk", {
        error: "legacy text",
      }),
    ).toBe("legacy text");
  });
});

describe("column-mapping field labels", () => {
  it("label every registry field in both languages", () => {
    for (const def of Object.values(ENTITY_REGISTRY)) {
      const de = importFieldLabels("de", def);
      const en = importFieldLabels("en", def);
      for (const f of [...def.requiredFields, ...def.optionalFields]) {
        expect(de[f.name], `${def.key}.${f.name} de`).not.toBe(f.name);
        expect(en[f.name], `${def.key}.${f.name} en`).not.toBe(f.name);
      }
    }
    expect(importFieldLabel("de", "risk", "review_date")).toBe("Prüfdatum");
    expect(importFieldLabel("en", "risk", "review_date")).toBe("Review date");
  });
});

describe("import template", () => {
  it("writes the header row in the requested language", () => {
    const de = generateTemplate("risk", "de").data.toString("utf8");
    const en = generateTemplate("risk", "en").data.toString("utf8");
    expect(de.split("\n")[0]).toContain("Prüfdatum");
    expect(en.split("\n")[0]).toMatch(/^Title,Category,Source,/);
  });

  it("[OP-506] writes the example texts in the requested language", () => {
    const de = generateTemplate("risk", "de").data.toString("utf8");
    const en = generateTemplate("risk", "en").data.toString("utf8");
    expect(de).toContain("Ransomware-Angriff auf Kernsysteme");
    expect(de).toContain("Verschlüsselung kritischer Systeme");
    expect(en).toContain("Ransomware attack on core systems");
    expect(en).not.toMatch(/Angriff|Verschl|IT-Sicherheit/);
    // Codes, numbers, addresses and ISO dates are the same in both.
    expect(en.split("\n")[1]).toContain(",cyber,isms,");
    expect(en.split("\n")[1]).toContain(
      "max.mustermann@example.com,2026-06-30",
    );
    const bia = generateTemplate("bia", "de").data.toString("utf8");
    expect(bia).toContain("Produktionsstandort DE");
  });

  it("[OP-506] has an example text in both catalogues for every text cell", () => {
    type Examples = Record<string, Record<string, Record<string, string>>>;
    const trees: Record<string, { templateExamples?: Examples }> = {
      de: deImport,
      en: enImport,
    };
    for (const def of Object.values(ENTITY_REGISTRY)) {
      for (const row of def.templateExampleRows) {
        expect(row).toHaveLength(def.templateFields.length);
        for (const cell of row) {
          if (typeof cell !== "object") continue;
          const [r, field] = cell.example.split(".");
          for (const lang of ["de", "en"]) {
            expect(
              trees[lang]!.templateExamples?.[def.key]?.[r!]?.[field!],
              `${lang} ${def.key} ${cell.example}`,
            ).toBeTruthy();
          }
        }
      }
      for (const locale of ["de", "en"] as const) {
        const csv = generateTemplate(def.key, locale).data.toString("utf8");
        expect(csv, `${def.key} ${locale}`).not.toContain("templateExamples.");
      }
    }
  });

  it("maps a template downloaded in either language back onto its fields", () => {
    for (const def of Object.values(ENTITY_REGISTRY)) {
      for (const locale of ["de", "en"] as const) {
        const headers = def.templateFields.map((f) =>
          importFieldLabel(locale, def.key, f),
        );
        const { mapping } = autoDetectMapping(headers, def.key);
        expect(
          headers.map((h) => mapping[h]),
          `${def.key} ${locale}`,
        ).toEqual(def.templateFields);
      }
    }
  });
});

describe("export column headers", () => {
  it("come from the catalogue for every registry column, not from German code literals", () => {
    const de = deServerOutput.exports.columns as Record<
      string,
      Record<string, string>
    >;
    const en = enServerOutput.exports.columns as Record<
      string,
      Record<string, string>
    >;
    for (const def of Object.values(ENTITY_REGISTRY)) {
      for (const col of def.exportColumns) {
        expect(de[def.key]?.[col.key], `${def.key}.${col.key}`).toBeTruthy();
        expect(en[def.key]?.[col.key], `${def.key}.${col.key}`).toBeTruthy();
        // The registry header is only the fallback and is English.
        expect(col.header).toBe(en[def.key]![col.key]);
      }
    }
    expect(de.contract!.startDate).toBe("Beginn");
    expect(en.contract!.startDate).toBe("Start date");
  });
});
