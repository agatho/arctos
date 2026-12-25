// Sprint 21: XLIFF Export/Import Unit Tests
import { describe, it, expect } from "vitest";
import {
  generateXliff,
  parseXliff,
  generateCsv,
  parseCsv,
  type XliffDocument,
  type CsvRow,
} from "../src/utils/xliff";

// [OP-065] Under `noUncheckedIndexedAccess`, `arr[i]` is `T | undefined`.
// In a test a missing element is not an edge case to be pushed away with
// `!`, but a failure with a name — `at` makes it one.
function at<T>(arr: readonly T[], i: number): T {
  const value = arr[i];
  if (value === undefined) {
    throw new Error(`expected element ${i} is missing (length ${arr.length})`);
  }
  return value;
}

describe("generateXliff", () => {
  it("should generate valid XLIFF 2.0 XML", () => {
    const doc: XliffDocument = {
      sourceLanguage: "de",
      targetLanguage: "en",
      units: [
        {
          id: "risk:abc:title",
          entityType: "risk",
          entityId: "abc",
          field: "title",
          source: "Lieferkettenrisiko",
          target: "Supply Chain Risk",
        },
      ],
    };

    const xml = generateXliff(doc);

    expect(xml).toContain('xmlns="urn:oasis:names:tc:xliff:document:2.0"');
    expect(xml).toContain('srcLang="de"');
    expect(xml).toContain('trgLang="en"');
    expect(xml).toContain('<source xml:lang="de">Lieferkettenrisiko</source>');
    expect(xml).toContain('<target xml:lang="en">Supply Chain Risk</target>');
    expect(xml).toContain('<meta type="entityType">risk</meta>');
    expect(xml).toContain('<meta type="entityId">abc</meta>');
    expect(xml).toContain('<meta type="field">title</meta>');
  });

  it("should escape XML special characters", () => {
    const doc: XliffDocument = {
      sourceLanguage: "de",
      targetLanguage: "en",
      units: [
        {
          id: "test:1:title",
          entityType: "risk",
          entityId: "1",
          field: "title",
          source: 'Risiko & "Kontrolle"',
          target: 'Risk & "Control"',
        },
      ],
    };

    const xml = generateXliff(doc);
    expect(xml).toContain("Risiko &amp; &quot;Kontrolle&quot;");
  });

  it("should include notes when provided", () => {
    const doc: XliffDocument = {
      sourceLanguage: "de",
      targetLanguage: "en",
      units: [
        {
          id: "test:1:title",
          entityType: "risk",
          entityId: "1",
          field: "title",
          source: "A",
          target: "B",
          note: "GRC context",
        },
      ],
    };

    const xml = generateXliff(doc);
    expect(xml).toContain("<note>GRC context</note>");
  });
});

describe("parseXliff", () => {
  it("should parse a valid XLIFF 2.0 document", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0"
  srcLang="de" trgLang="en">
  <file id="arctos-translations">
    <unit id="risk:abc:title">
      <metadata>
        <meta type="entityType">risk</meta>
        <meta type="entityId">abc</meta>
        <meta type="field">title</meta>
      </metadata>
      <segment>
        <source xml:lang="de">Lieferkettenrisiko</source>
        <target xml:lang="en">Supply Chain Risk</target>
      </segment>
    </unit>
  </file>
</xliff>`;

    const doc = parseXliff(xml);
    expect(doc.sourceLanguage).toBe("de");
    expect(doc.targetLanguage).toBe("en");
    expect(doc.units).toHaveLength(1);
    expect(at(doc.units, 0).entityType).toBe("risk");
    expect(at(doc.units, 0).entityId).toBe("abc");
    expect(at(doc.units, 0).field).toBe("title");
    expect(at(doc.units, 0).source).toBe("Lieferkettenrisiko");
    expect(at(doc.units, 0).target).toBe("Supply Chain Risk");
  });

  it("should throw for missing language attributes", () => {
    expect(() => parseXliff("<xliff></xliff>")).toThrow(
      "Invalid XLIFF: missing srcLang or trgLang",
    );
  });

  it("should sanitize target text (XSS prevention)", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0"
  srcLang="de" trgLang="en">
  <file id="test">
    <unit id="test:1:title">
      <metadata>
        <meta type="entityType">risk</meta>
        <meta type="entityId">1</meta>
        <meta type="field">title</meta>
      </metadata>
      <segment>
        <source xml:lang="de">Test</source>
        <target xml:lang="en">&lt;script&gt;alert(1)&lt;/script&gt;</target>
      </segment>
    </unit>
  </file>
</xliff>`;

    const doc = parseXliff(xml);
    // The target should have HTML entities escaped
    expect(at(doc.units, 0).target).not.toContain("<script>");
  });

  // [ARCTOS-FULL-2026-08-31 · CodeQL js/double-escaping] Cross-check for
  // `unescapeXml`: the old version decoded `&amp;` FIRST and was therefore
  // not the inverse of `escapeXml` (which correctly encodes `&` first). A
  // stored, literal `&lt;` appears in the file as `&amp;lt;` and was decoded
  // twice — the import turned it into a `<`. So the text changed on import.
  it("decodes &amp;lt; exactly once, not twice", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0"
  srcLang="de" trgLang="en">
  <file id="test">
    <unit id="test:1:title">
      <metadata>
        <meta type="entityType">risk</meta>
        <meta type="entityId">1</meta>
        <meta type="field">title</meta>
      </metadata>
      <segment>
        <source xml:lang="de">&amp;lt;</source>
        <target xml:lang="en">&amp;lt;</target>
      </segment>
    </unit>
  </file>
</xliff>`;

    const doc = parseXliff(xml);
    // `source` passes through without sanitisation: one round of decoding,
    // so the literal `&lt;` — not a `<`.
    expect(at(doc.units, 0).source).toBe("&lt;");
    // `target` then also runs through `escapeHtmlEntities()`; there the
    // literal `&lt;` becomes `&amp;lt;`. Under the old version this was
    // `&lt;`, because the text had already turned into a `<`.
    expect(at(doc.units, 0).target).toBe("&amp;lt;");
  });

  it("preserves a literal &lt; across generate → parse", () => {
    const original: XliffDocument = {
      sourceLanguage: "de",
      targetLanguage: "en",
      units: [
        {
          id: "risk:1:title",
          entityType: "risk",
          entityId: "1",
          field: "title",
          source: "&lt; und &amp; im Fachtext",
          target: "unverändert",
        },
      ],
    };

    const parsed = parseXliff(generateXliff(original));
    expect(at(parsed.units, 0).source).toBe("&lt; und &amp; im Fachtext");
  });

  // [ARCTOS-FULL-2026-08-31 · CodeQL js/polynomial-redos] Guard for the
  // two quadratic patterns. `parseXliff()` runs on the body of an uploaded
  // translation file (POST /api/v1/translations/import, up to 50 MB);
  // quadratic run time there blocks the Node event loop of the whole
  // process. The time budget is generous — the repaired version needs
  // milliseconds, the old one seconds.
  describe("malformed input does not run in quadratic time", () => {
    const BUDGET_MS = 2000;

    // 60,000 instead of 20,000 openers: the cost of the old pattern grows
    // with the square of the NUMBER of openers, not with the input length.
    // At 20,000 the old version stayed under the budget at ~0.7 s and the
    // test would have proved nothing; at 60,000 it needs ~6 s.
    it("discards 60 000 <unit> openers without </unit> in linear time", () => {
      const opener = '<unit id="a">Fuelltext';
      const xml = `<xliff srcLang="de" trgLang="en">${opener.repeat(60_000)}</xliff>`;

      const started = Date.now();
      const doc = parseXliff(xml);
      const elapsedMs = Date.now() - started;

      expect(doc.units).toHaveLength(0);
      expect(elapsedMs).toBeLessThan(BUDGET_MS);
    });

    it("discards 20 000 <source/<target fragments without > in linear time", () => {
      const body = "<source".repeat(20_000) + "<target".repeat(20_000);
      const xml = `<xliff srcLang="de" trgLang="en"><unit id="a">${body}</unit></xliff>`;

      const started = Date.now();
      const doc = parseXliff(xml);
      const elapsedMs = Date.now() - started;

      expect(doc.units).toHaveLength(0);
      expect(elapsedMs).toBeLessThan(BUDGET_MS);
    });
  });

  it("should round-trip: generate then parse", () => {
    const original: XliffDocument = {
      sourceLanguage: "de",
      targetLanguage: "en",
      units: [
        {
          id: "risk:1:title",
          entityType: "risk",
          entityId: "1",
          field: "title",
          source: "Risiko A",
          target: "Risk A",
        },
        {
          id: "risk:1:description",
          entityType: "risk",
          entityId: "1",
          field: "description",
          source: "Beschreibung A",
          target: "Description A",
        },
      ],
    };

    const xml = generateXliff(original);
    const parsed = parseXliff(xml);

    expect(parsed.sourceLanguage).toBe("de");
    expect(parsed.targetLanguage).toBe("en");
    expect(parsed.units).toHaveLength(2);
    expect(at(parsed.units, 0).source).toBe("Risiko A");
    expect(at(parsed.units, 0).target).toBe("Risk A");
    expect(at(parsed.units, 1).field).toBe("description");
  });
});

describe("generateCsv", () => {
  it("should generate CSV with correct header", () => {
    const rows: CsvRow[] = [
      {
        id: "risk:1:title",
        entityType: "risk",
        entityId: "1",
        field: "title",
        source: "Risiko",
        target: "Risk",
      },
    ];

    const csv = generateCsv(rows, "de", "en");
    expect(csv).toContain("id,entity_type,entity_id,field,source_de,target_en");
    expect(csv).toContain("risk:1:title,risk,1,title,Risiko,Risk");
  });

  it("should escape commas and quotes in values", () => {
    const rows: CsvRow[] = [
      {
        id: "test:1:title",
        entityType: "risk",
        entityId: "1",
        field: "title",
        source: 'Text with "quotes" and, commas',
        target: "Normal",
      },
    ];

    const csv = generateCsv(rows, "de", "en");
    expect(csv).toContain('"Text with ""quotes"" and, commas"');
  });
});

describe("parseCsv", () => {
  it("should parse a valid CSV", () => {
    const csv = `id,entity_type,entity_id,field,source_de,target_en
risk:1:title,risk,1,title,Risiko,Risk
risk:1:desc,risk,1,description,Beschreibung,Description`;

    const result = parseCsv(csv);
    expect(result.sourceLanguage).toBe("de");
    expect(result.targetLanguage).toBe("en");
    expect(result.rows).toHaveLength(2);
    expect(at(result.rows, 0).source).toBe("Risiko");
    expect(at(result.rows, 0).target).toBe("Risk");
  });

  it("should throw for invalid header", () => {
    expect(() => parseCsv("id,type,value\na,b,c")).toThrow(
      "Invalid CSV header",
    );
  });

  it("should throw for empty CSV", () => {
    expect(() => parseCsv("")).toThrow(
      "requires header and at least one data row",
    );
  });

  it("should handle quoted values with commas", () => {
    const csv = `id,entity_type,entity_id,field,source_de,target_en
test:1:title,risk,1,title,"Text, with commas",Normal`;

    const result = parseCsv(csv);
    expect(at(result.rows, 0).source).toBe("Text, with commas");
  });
});
