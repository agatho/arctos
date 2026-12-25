/**
 * Sprint 21: XLIFF 2.0 Export/Import utilities
 * Standard format for Translation Memory tools (SDL Trados, memoQ)
 */

// [ARCTOS-FULL-2026-08-31 / WP6 · S05-18] `sanitizeTranslation()` used to
// escape HTML entities and was thereby applied to EVERY stored translation —
// including those from the application itself, where it corrupted the
// domain texts ("> 10.000 EUR" became "&gt; 10.000 EUR"). The escaping is now
// called what it is and is only used here: for text from an EXTERNAL
// translation file. The behaviour of this import path does not change as a
// result.
import { escapeHtmlEntities } from "./language-resolver";

// ── Types ────────────────────────────────────────────────────────

export interface XliffTranslationUnit {
  id: string;
  entityType: string;
  entityId: string;
  field: string;
  source: string;
  target: string;
  note?: string;
}

export interface XliffDocument {
  sourceLanguage: string;
  targetLanguage: string;
  units: XliffTranslationUnit[];
}

export interface XliffImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ unitId: string; error: string }>;
  conflicts: number;
}

// ── Export ────────────────────────────────────────────────────────

// [OP-065] Two helpers instead of thirty index accesses.
//
// `group1` returns the first capture group of a SUCCESSFUL match. That it is
// present follows from the respective pattern (`([^"]+)`, `(\w+)` — all
// require at least one character), but the compiler cannot see that; it only
// knows `string | undefined`. The fallback "" is the same empty content that
// downstream processing assumes for an empty field anyway — and it sits in
// ONE place instead of thirty.
//
// `column` does the same for a CSV line whose column count is checked
// directly above.
function group1(m: RegExpMatchArray | RegExpExecArray): string {
  return m[1] ?? "";
}

function column(cols: readonly string[], i: number): string {
  return cols[i] ?? "";
}

/**
 * Generate XLIFF 2.0 XML string from translation units.
 */
export function generateXliff(doc: XliffDocument): string {
  const escapedUnits = doc.units.map((unit) => {
    const sourceEscaped = escapeXml(unit.source);
    const targetEscaped = escapeXml(unit.target);
    const noteXml = unit.note
      ? `\n        <notes><note>${escapeXml(unit.note)}</note></notes>`
      : "";
    return `    <unit id="${escapeXml(unit.id)}">
      <metadata>
        <meta type="entityType">${escapeXml(unit.entityType)}</meta>
        <meta type="entityId">${escapeXml(unit.entityId)}</meta>
        <meta type="field">${escapeXml(unit.field)}</meta>
      </metadata>${noteXml}
      <segment>
        <source xml:lang="${escapeXml(doc.sourceLanguage)}">${sourceEscaped}</source>
        <target xml:lang="${escapeXml(doc.targetLanguage)}">${targetEscaped}</target>
      </segment>
    </unit>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0"
  srcLang="${escapeXml(doc.sourceLanguage)}"
  trgLang="${escapeXml(doc.targetLanguage)}">
  <file id="arctos-translations">
${escapedUnits.join("\n")}
  </file>
</xliff>`;
}

/**
 * Parse an XLIFF 2.0 XML string into translation units.
 * Uses simple regex-based parsing (no DOM dependency for server).
 */
export function parseXliff(xml: string): XliffDocument {
  // Extract source and target languages
  const srcLangMatch = xml.match(/srcLang="([^"]+)"/);
  const trgLangMatch = xml.match(/trgLang="([^"]+)"/);

  if (!srcLangMatch || !trgLangMatch) {
    throw new Error("Invalid XLIFF: missing srcLang or trgLang attributes");
  }

  const sourceLanguage = group1(srcLangMatch);
  const targetLanguage = group1(trgLangMatch);

  // Extract units
  //
  // [ARCTOS-FULL-2026-08-31 · CodeQL js/polynomial-redos] This used to be
  // `/<unit id="([^"]+)">([\s\S]*?)<\/unit>/g` in an `exec` loop. The lazy
  // `[\s\S]*?` is cheap as long as it finds something — but EVERY opener
  // without a following `</unit>` makes it run to the end of the string.
  // With n openers without closers that is n²/2 steps: an uploaded file with
  // 60 000 `<unit id="a">` and no `</unit>` blocked the event loop of the
  // whole Node process for seconds (the import path
  // POST /api/v1/translations/import accepts up to 50 MB).
  //
  // Segmenting instead: find the next `</unit>` via `indexOf`, take the piece
  // before it and search for the opener ONLY within it. Openers without
  // closers thereby cost nothing. The selected pairs are the same as before:
  // there is no further `</unit>` in the segment, so the closer found is
  // exactly the one the old search would have found from the opener — and
  // `<unit>` does not nest in XLIFF.
  const CLOSING_TAG = "</unit>";
  const unitRegex = /<unit id="([^"]+)">([\s\S]*)$/;
  const units: XliffTranslationUnit[] = [];

  let cursor = 0;
  for (;;) {
    const closingIndex = xml.indexOf(CLOSING_TAG, cursor);
    if (closingIndex === -1) break;

    const segment = xml.slice(cursor, closingIndex);
    cursor = closingIndex + CLOSING_TAG.length;

    const unitMatch = segment.match(unitRegex);
    if (!unitMatch) continue;

    const unitId = unescapeXml(group1(unitMatch));
    const unitContent = unitMatch[2] ?? "";

    // Extract metadata
    const entityTypeMatch = unitContent.match(
      /<meta type="entityType">([^<]+)<\/meta>/,
    );
    const entityIdMatch = unitContent.match(
      /<meta type="entityId">([^<]+)<\/meta>/,
    );
    const fieldMatch = unitContent.match(/<meta type="field">([^<]+)<\/meta>/);

    // Extract source and target
    //
    // [ARCTOS-FULL-2026-08-31 · CodeQL js/polynomial-redos] This used to be
    // `[^>]*` for the attribute area. That does NOT exclude `<`, so every
    // `<source` fragment without `>` is a valid start position whose `[^>]*`
    // runs to the end of the body — quadratic in the number of fragments.
    // `[^<>]*` ends every such start position immediately. The behaviour
    // stays the same: a literal `<` in the attribute area is not well-formed
    // XML, and `escapeXml()` in this file never produces one there.
    const sourceMatch = unitContent.match(/<source[^<>]*>([^<]*)<\/source>/);
    const targetMatch = unitContent.match(/<target[^<>]*>([^<]*)<\/target>/);

    if (!entityTypeMatch || !entityIdMatch || !fieldMatch || !sourceMatch) {
      continue; // Skip malformed units
    }

    units.push({
      id: unitId,
      entityType: unescapeXml(group1(entityTypeMatch)),
      entityId: unescapeXml(group1(entityIdMatch)),
      field: unescapeXml(group1(fieldMatch)),
      source: unescapeXml(group1(sourceMatch)),
      target: targetMatch
        ? escapeHtmlEntities(unescapeXml(group1(targetMatch)))
        : "",
    });
  }

  return { sourceLanguage, targetLanguage, units };
}

// ── CSV Export/Import ────────────────────────────────────────────

export interface CsvRow {
  id: string;
  entityType: string;
  entityId: string;
  field: string;
  source: string;
  target: string;
}

/**
 * Generate CSV string from translation data.
 */
export function generateCsv(
  rows: CsvRow[],
  sourceLanguage: string,
  targetLanguage: string,
): string {
  const header = `id,entity_type,entity_id,field,source_${sourceLanguage},target_${targetLanguage}`;
  const lines = rows.map(
    (row) =>
      `${csvEscape(row.id)},${csvEscape(row.entityType)},${csvEscape(row.entityId)},${csvEscape(row.field)},${csvEscape(row.source)},${csvEscape(row.target)}`,
  );
  return [header, ...lines].join("\n");
}

/**
 * Parse CSV string into translation rows.
 */
export function parseCsv(csv: string): {
  sourceLanguage: string;
  targetLanguage: string;
  rows: CsvRow[];
} {
  const lines = csv.trim().split("\n");
  if (lines.length < 2) {
    throw new Error("Invalid CSV: requires header and at least one data row");
  }

  // `lines.length < 2` is checked directly above; `?? ""` spells that out for
  // the compiler without adding a reachable branch.
  const header = lines[0] ?? "";
  // Extract languages from header: source_de,target_en
  const sourceMatch = header.match(/source_(\w+)/);
  const targetMatch = header.match(/target_(\w+)/);

  if (!sourceMatch || !targetMatch) {
    throw new Error(
      "Invalid CSV header: expected source_XX and target_XX columns",
    );
  }

  const rows: CsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = csvParseLine(lines[i] ?? "");
    if (cols.length < 6) continue;

    rows.push({
      id: column(cols, 0),
      entityType: column(cols, 1),
      entityId: column(cols, 2),
      field: column(cols, 3),
      source: column(cols, 4),
      target: escapeHtmlEntities(column(cols, 5)),
    });
  }

  return {
    sourceLanguage: group1(sourceMatch),
    targetLanguage: group1(targetMatch),
    rows,
  };
}

// ── Helpers ────────────────────────────────────────────────────────

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// [ARCTOS-FULL-2026-08-31 · CodeQL js/double-escaping] This used to be a
// chain of five `replace()` calls that decoded `&amp;` FIRST — and was thus
// not the inverse of `escapeXml()`, which correctly encodes `&` first.
// Consequence: `&amp;lt;` was decoded twice and became `<`. A literal `&lt;`
// in a domain text (stored that way, exported that way) came back on import
// as `<` — the text changed, and the export→import round trip was not
// lossless. Now a single decoding pass via a lookup table, the same form as
// in `apps/web/src/lib/pdf.ts`.
const XML_ENTITY_MAP: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&amp;": "&",
};

function unescapeXml(str: string): string {
  return str.replace(
    /&(?:lt|gt|quot|apos|amp);/g,
    (m) => XML_ENTITY_MAP[m] ?? m,
  );
}

function csvEscape(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvParseLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        result.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
  }
  result.push(current);
  return result;
}
