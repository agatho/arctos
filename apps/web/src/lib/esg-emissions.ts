// [OP-473] GHG inventory view of the carbon accounting data
// (emission_source + emission_activity_data + emission_factor), shaped for
// /esg/emissions. Pure functions; the route does the querying.

export interface EmissionActivityRow {
  id: string;
  sourceId: string;
  scope: number;
  scope3Category: number | null;
  sourceName: string;
  facilityName: string | null;
  periodStart: string;
  periodEnd: string;
  quantity: string;
  unit: string;
  dataQuality: string;
  evidenceReference: string | null;
  computationMethod: string | null;
  /** Set by the compute_co2e trigger when the row references a factor. */
  co2eTonnes: string | null;
  /** kg CO2e per unit of activity, from emission_factor. */
  factorValue: string | null;
  factorUnit: string | null;
  factorSource: string | null;
}

interface EmissionEntry {
  id: string;
  sourceId: string;
  scope: number;
  scope3Category: number | null;
  computationMethod: string | null;
  category: string;
  activityData: number;
  activityUnit: string;
  emissionFactor: number;
  emissionFactorUnit: string;
  factorSource: string | null;
  /** Tonnes CO2e. */
  co2e: number;
  /** False when no factor was resolved for the row, so it carries no CO2e. */
  hasFactor: boolean;
  dataQuality: string;
  source?: string;
  periodStart: string;
  periodEnd: string;
}

interface EmissionTotals {
  scope1Total: number;
  /** Location-based scope 2 (ESRS E1-6 headline figure). */
  scope2Total: number;
  scope2MarketTotal: number;
  scope3Total: number;
  /** Scope 1 + location-based scope 2 + scope 3. */
  total: number;
}

interface EmissionsOverview {
  year: number;
  unit: "tCO2e";
  scope1: EmissionEntry[];
  scope2Location: EmissionEntry[];
  scope2Market: EmissionEntry[];
  scope3: EmissionEntry[];
  /** Rows without a resolved emission factor (they count as 0 t). */
  entriesWithoutFactor: number;
  summary: EmissionTotals & { previousYear?: EmissionTotals };
}

/** Activity-data unit → the unit suffix of emission_factor.unit ("kgCO2e/<suffix>"). */
// Person transport (business travel, commuting) is factored per passenger-km:
// a distance travelled by a person is recorded in km.
const FACTOR_UNIT_SUFFIX: Record<string, string> = {
  liters: "liter",
  tonnes: "tonne",
  nights: "night",
  km: "pkm",
};

/** The units the activity-data form offers (createActivityDataSchema). */
export const ACTIVITY_UNITS = [
  "kWh",
  "MWh",
  "GJ",
  "liters",
  "m3",
  "kg",
  "tonnes",
  "km",
  "nights",
  "EUR",
] as const;

export function factorUnitSuffix(unit: string): string {
  return FACTOR_UNIT_SUFFIX[unit] ?? unit;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function toEntry(row: EmissionActivityRow): EmissionEntry {
  const quantity = Number(row.quantity);
  const co2e = row.co2eTonnes === null ? 0 : Number(row.co2eTonnes);
  const hasFactor = row.factorValue !== null;
  return {
    id: row.id,
    sourceId: row.sourceId,
    scope: row.scope,
    scope3Category: row.scope3Category,
    computationMethod: row.computationMethod,
    category:
      row.scope === 3 && row.scope3Category !== null
        ? `C${row.scope3Category} · ${row.sourceName}`
        : row.sourceName,
    activityData: quantity,
    activityUnit: row.unit,
    emissionFactor: hasFactor ? Number(row.factorValue) : 0,
    emissionFactorUnit: row.factorUnit ?? "-",
    factorSource: row.factorSource,
    co2e: round3(co2e),
    hasFactor,
    dataQuality: row.dataQuality,
    source: row.evidenceReference ?? row.facilityName ?? undefined,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
  };
}

function totalsOf(entries: readonly EmissionEntry[]): EmissionTotals {
  let scope1 = 0;
  let scope2Location = 0;
  let scope2Market = 0;
  let scope3 = 0;
  for (const e of entries) {
    if (e.scope === 1) scope1 += e.co2e;
    else if (e.scope === 2) {
      if (e.computationMethod === "market_based") scope2Market += e.co2e;
      else scope2Location += e.co2e;
    } else if (e.scope === 3) scope3 += e.co2e;
  }
  return {
    scope1Total: round3(scope1),
    scope2Total: round3(scope2Location),
    scope2MarketTotal: round3(scope2Market),
    scope3Total: round3(scope3),
    total: round3(scope1 + scope2Location + scope3),
  };
}

/**
 * Split the rows of `year` and `year - 1` (by period start) into the
 * overview. Rows of other years are ignored.
 */
export function buildEmissionsOverview(
  rows: readonly EmissionActivityRow[],
  year: number,
): EmissionsOverview {
  const current: EmissionEntry[] = [];
  const previous: EmissionEntry[] = [];
  for (const row of rows) {
    const rowYear = Number(row.periodStart.slice(0, 4));
    if (rowYear === year) current.push(toEntry(row));
    else if (rowYear === year - 1) previous.push(toEntry(row));
  }

  const isMarket = (e: EmissionEntry) => e.computationMethod === "market_based";

  return {
    year,
    unit: "tCO2e",
    scope1: current.filter((e) => e.scope === 1),
    scope2Location: current.filter((e) => e.scope === 2 && !isMarket(e)),
    scope2Market: current.filter((e) => e.scope === 2 && isMarket(e)),
    scope3: current.filter((e) => e.scope === 3),
    entriesWithoutFactor: current.filter((e) => !e.hasFactor).length,
    summary: {
      ...totalsOf(current),
      ...(previous.length > 0 ? { previousYear: totalsOf(previous) } : {}),
    },
  };
}
