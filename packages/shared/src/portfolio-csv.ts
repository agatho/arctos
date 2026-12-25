// [OP-413] Rows of an application portfolio CSV, already split into header
// and cells, mapped onto architecture elements (type application) and their
// portfolio record. Headers are matched by German or English name, case and
// spacing ignored; values accept the stored key or the German/English label,
// numbers in German or English notation, dates as YYYY-MM-DD or DD.MM.YYYY.
// Every problem is reported with its row, nothing is guessed.

export interface PortfolioCsvRow {
  name: string;
  description?: string;
  department?: string;
  criticality?: "critical" | "important" | "normal" | "low";
  vendorName?: string;
  version?: string;
  licenseType?: "saas" | "on_premise" | "hybrid" | "open_source";
  lifecycleStatus?:
    "planned" | "active" | "phase_out" | "end_of_life" | "retired";
  timeClassification?: "tolerate" | "invest" | "migrate" | "eliminate";
  businessValue?: number;
  technicalCondition?: number;
  annualCost?: number;
  userCount?: number;
  costCenter?: string;
  goLiveDate?: string;
  plannedEol?: string;
}

type Field = keyof PortfolioCsvRow;

const HEADERS: Record<Field, string[]> = {
  name: ["name", "anwendung", "application"],
  description: ["description", "beschreibung"],
  department: ["department", "abteilung", "fachbereich"],
  criticality: ["criticality", "kritikalitaet", "kritikalität"],
  vendorName: ["vendor", "hersteller", "anbieter", "vendor name"],
  version: ["version"],
  licenseType: ["license type", "licence type", "lizenzmodell", "lizenz"],
  lifecycleStatus: ["lifecycle", "lifecycle status", "lebenszyklus"],
  timeClassification: ["time", "time classification", "time-klassifikation"],
  businessValue: ["business value", "geschaeftswert", "geschäftswert"],
  technicalCondition: [
    "technical condition",
    "technischer zustand",
    "technische qualitaet",
    "technische qualität",
  ],
  annualCost: [
    "annual cost",
    "jaehrliche kosten",
    "jährliche kosten",
    "kosten pro jahr",
  ],
  userCount: ["users", "user count", "nutzer", "anzahl nutzer"],
  costCenter: ["cost center", "kostenstelle"],
  goLiveDate: [
    "go-live",
    "go live",
    "go-live date",
    "einfuehrung",
    "einführung",
  ],
  plannedEol: [
    "planned eol",
    "end of life",
    "geplantes lebensende",
    "abloesung",
    "ablösung",
  ],
};

const ENUMS: Partial<Record<Field, Record<string, string>>> = {
  criticality: {
    critical: "critical",
    kritisch: "critical",
    important: "important",
    wichtig: "important",
    hoch: "important",
    normal: "normal",
    mittel: "normal",
    low: "low",
    niedrig: "low",
    gering: "low",
  },
  licenseType: {
    saas: "saas",
    on_premise: "on_premise",
    "on-premise": "on_premise",
    "on premise": "on_premise",
    hybrid: "hybrid",
    open_source: "open_source",
    "open source": "open_source",
    "open-source": "open_source",
  },
  lifecycleStatus: {
    planned: "planned",
    geplant: "planned",
    active: "active",
    aktiv: "active",
    produktiv: "active",
    phase_out: "phase_out",
    "phase out": "phase_out",
    auslaufend: "phase_out",
    end_of_life: "end_of_life",
    "end of life": "end_of_life",
    retired: "retired",
    abgeloest: "retired",
    abgelöst: "retired",
    stillgelegt: "retired",
  },
  timeClassification: {
    tolerate: "tolerate",
    tolerieren: "tolerate",
    invest: "invest",
    investieren: "invest",
    migrate: "migrate",
    migrieren: "migrate",
    eliminate: "eliminate",
    eliminieren: "eliminate",
  },
};

const INTEGER_RANGE: Partial<Record<Field, [number, number]>> = {
  businessValue: [1, 5],
  technicalCondition: [1, 5],
  userCount: [0, 10_000_000],
};

/** The CSV template header (English names; German ones are accepted too). */
export const PORTFOLIO_CSV_HEADERS = [
  "Name",
  "Description",
  "Department",
  "Criticality",
  "Vendor",
  "Version",
  "License type",
  "Lifecycle",
  "TIME",
  "Business value",
  "Technical condition",
  "Annual cost",
  "Users",
  "Cost center",
  "Go-live",
  "Planned EOL",
];

const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, " ");

/**
 * [OP-506] Stable code of a row problem; a page words it in the reader's
 * language from `code` and `params`. `message` stays for API clients.
 */
type PortfolioCsvErrorCode =
  | "no_name_column"
  | "unknown_value"
  | "not_an_amount"
  | "integer_range"
  | "not_a_date"
  | "too_long"
  | "name_empty"
  | "duplicate_name";

interface PortfolioCsvError {
  row: number;
  message: string;
  code: PortfolioCsvErrorCode;
  params?: Record<string, string | number>;
}

/** "1.234,56", "1,234.56", "12.000" (thousands) and "12.5" all parse. */
function parseNumber(raw: string): number | null {
  let s = raw.trim().replace(/\s|€|eur|usd|\$/gi, "");
  if (s === "") return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    s =
      lastComma > lastDot
        ? s.replace(/\./g, "").replace(",", ".")
        : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s)
      ? s.replace(/,/g, "")
      : s.replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s)))
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

export function mapPortfolioCsv(
  header: string[],
  rows: string[][],
): {
  rows: PortfolioCsvRow[];
  errors: PortfolioCsvError[];
  unknownColumns: string[];
} {
  const column = new Map<number, Field>();
  const unknownColumns: string[] = [];
  header.forEach((h, i) => {
    const key = norm(h);
    const field = (Object.keys(HEADERS) as Field[]).find((f) =>
      HEADERS[f].includes(key),
    );
    if (field) column.set(i, field);
    else if (key !== "") unknownColumns.push(h);
  });
  const errors: PortfolioCsvError[] = [];
  if (![...column.values()].includes("name")) {
    errors.push({
      row: 1,
      message: 'No "Name" column',
      code: "no_name_column",
    });
    return { rows: [], errors, unknownColumns };
  }

  const out: PortfolioCsvRow[] = [];
  const seen = new Map<string, number>();
  rows.forEach((cells, index) => {
    const rowNo = index + 2; // header is row 1
    if (cells.every((c) => c.trim() === "")) return;
    const row: Partial<PortfolioCsvRow> = {};
    let ok = true;
    for (const [i, field] of column) {
      const raw = (cells[i] ?? "").trim();
      if (raw === "") continue;
      const fail = (
        message: string,
        code: PortfolioCsvErrorCode,
        params: Record<string, string | number> = {},
      ) => {
        errors.push({
          row: rowNo,
          message: `${header[i]}: ${message}`,
          code,
          params: { column: header[i] ?? "", value: raw, ...params },
        });
        ok = false;
      };
      const enumMap = ENUMS[field];
      if (enumMap) {
        const v = enumMap[norm(raw)] ?? enumMap[raw.toLowerCase()];
        if (v) (row as Record<string, unknown>)[field] = v;
        else fail(`unknown value "${raw}"`, "unknown_value");
      } else if (field === "annualCost") {
        const n = parseNumber(raw);
        if (n === null || n < 0)
          fail(`not an amount: "${raw}"`, "not_an_amount");
        else row.annualCost = n;
      } else if (field in INTEGER_RANGE) {
        const n = parseNumber(raw);
        const [min, max] = INTEGER_RANGE[field]!;
        if (n === null || !Number.isInteger(n) || n < min || n > max)
          fail(
            `expected a whole number ${min}-${max}, got "${raw}"`,
            "integer_range",
            { min, max },
          );
        else (row as Record<string, unknown>)[field] = n;
      } else if (field === "goLiveDate" || field === "plannedEol") {
        const d = parseDate(raw);
        if (!d)
          fail(`not a date (YYYY-MM-DD or DD.MM.YYYY): "${raw}"`, "not_a_date");
        else row[field] = d;
      } else {
        const max =
          field === "description" ? 5000 : field === "name" ? 500 : 200;
        if (raw.length > max)
          fail(`longer than ${max} characters`, "too_long", { max });
        else (row as Record<string, unknown>)[field] = raw;
      }
    }
    if (!row.name) {
      errors.push({ row: rowNo, message: "Name is empty", code: "name_empty" });
      return;
    }
    const key = row.name.toLowerCase();
    if (seen.has(key)) {
      errors.push({
        row: rowNo,
        message: `"${row.name}" already appears in row ${seen.get(key)}`,
        code: "duplicate_name",
        params: { name: row.name, firstRow: seen.get(key) ?? 0 },
      });
      return;
    }
    seen.set(key, rowNo);
    if (ok) out.push(row as PortfolioCsvRow);
  });
  return { rows: out, errors, unknownColumns };
}
