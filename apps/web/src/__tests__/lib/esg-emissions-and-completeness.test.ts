// [OP-473] Pure helpers behind /esg/emissions and the ESRS completeness of
// the annual report, plus the query sequence of loadEsrsCompleteness.

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  makeMockDb,
  chainable,
  type MockDb,
} from "../api/helpers/mock-context";
import {
  buildEmissionsOverview,
  factorUnitSuffix,
  type EmissionActivityRow,
} from "@/lib/esg-emissions";
import {
  loadEsrsCompleteness,
  summarizeEsrsCompleteness,
} from "@/lib/esg-report-completeness";

let mockDb: MockDb;

vi.mock("@grc/db", () => {
  const tableStub = new Proxy(
    {},
    {
      get: (_t, p) => (typeof p === "symbol" ? undefined : `col_${String(p)}`),
    },
  );
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "db") return mockDb;
        if (prop === "__esModule") return true;
        if (typeof prop === "symbol") return undefined;
        return tableStub;
      },
      has: (_t, prop) => typeof prop === "string",
    },
  );
});

vi.mock("drizzle-orm", () => {
  const op = (name: string) =>
    vi.fn((...args: unknown[]) => ({ op: name, args }));
  return {
    eq: op("eq"),
    and: op("and"),
    gte: op("gte"),
    lte: op("lte"),
    inArray: op("inArray"),
    sql: (strings: TemplateStringsArray, ...vals: unknown[]) => ({
      sql: strings.raw,
      vals,
    }),
  };
});

beforeEach(() => {
  mockDb = makeMockDb();
});

function row(over: Partial<EmissionActivityRow>): EmissionActivityRow {
  return {
    id: "r",
    sourceId: "s",
    scope: 1,
    scope3Category: null,
    sourceName: "Fleet",
    facilityName: null,
    periodStart: "2025-01-01",
    periodEnd: "2025-12-31",
    quantity: "100",
    unit: "liters",
    dataQuality: "measured",
    evidenceReference: "Fuel card statement",
    computationMethod: null,
    co2eTonnes: "0.268",
    factorValue: "2.68",
    factorUnit: "kgCO2e/liter",
    factorSource: "DEFRA_2024",
    ...over,
  };
}

describe("factorUnitSuffix", () => {
  it("maps activity units onto the factor library's units", () => {
    expect(factorUnitSuffix("liters")).toBe("liter");
    expect(factorUnitSuffix("tonnes")).toBe("tonne");
    expect(factorUnitSuffix("nights")).toBe("night");
    expect(factorUnitSuffix("km")).toBe("pkm");
    expect(factorUnitSuffix("kWh")).toBe("kWh");
  });
});

describe("buildEmissionsOverview", () => {
  it("ignores rows outside the year and its predecessor", () => {
    const overview = buildEmissionsOverview(
      [row({ id: "old", periodStart: "2022-01-01" }), row({ id: "now" })],
      2025,
    );
    expect(overview.scope1.map((e) => e.id)).toEqual(["now"]);
    expect(overview.summary.previousYear).toBeUndefined();
  });

  it("totals location-based scope 2 into the headline figure only", () => {
    const overview = buildEmissionsOverview(
      [
        row({ id: "a", co2eTonnes: "1.5" }),
        row({
          id: "b",
          scope: 2,
          computationMethod: "location_based",
          co2eTonnes: "2",
        }),
        row({
          id: "c",
          scope: 2,
          computationMethod: "market_based",
          co2eTonnes: "0.5",
        }),
        row({ id: "d", scope: 3, co2eTonnes: "4" }),
      ],
      2025,
    );
    expect(overview.summary).toMatchObject({
      scope1Total: 1.5,
      scope2Total: 2,
      scope2MarketTotal: 0.5,
      scope3Total: 4,
      total: 7.5,
    });
  });

  it("prefers the evidence reference as the entry's source", () => {
    const [entry] = buildEmissionsOverview([row({})], 2025).scope1;
    expect(entry.source).toBe("Fuel card statement");
    expect(entry.emissionFactor).toBe(2.68);
  });
});

describe("summarizeEsrsCompleteness / loadEsrsCompleteness", () => {
  const coverage = [
    {
      datapointId: "1",
      datapointCode: "E1-6-01",
      nameEn: "Scope 1",
      nameDe: "Scope 1",
      esrsStandard: "E1",
      metricCount: 1,
      measurementCount: 2,
    },
    {
      datapointId: "2",
      datapointCode: "E1-6-02",
      nameEn: "Scope 2",
      nameDe: "Scope 2",
      esrsStandard: "E1",
      metricCount: 1,
      measurementCount: 0,
    },
    {
      datapointId: "3",
      datapointCode: "S1-6-01",
      nameEn: "Headcount",
      nameDe: "Beschäftigte",
      esrsStandard: "S1",
      metricCount: 0,
      measurementCount: 0,
    },
  ];

  it("computes totals, the per-standard table and typed gaps", () => {
    const summary = summarizeEsrsCompleteness(coverage);
    expect(summary.totalMandatory).toBe(3);
    expect(summary.covered).toBe(1);
    expect(summary.completenessPercent).toBe(33);
    expect(summary.byStandard).toEqual([
      {
        standard: "E1",
        totalDatapoints: 2,
        coveredDatapoints: 1,
        percentage: 50,
      },
      {
        standard: "S1",
        totalDatapoints: 1,
        coveredDatapoints: 0,
        percentage: 0,
      },
    ]);
    expect(summary.gaps.map((g) => [g.datapointCode, g.issue])).toEqual([
      ["E1-6-02", "no_value"],
      ["S1-6-01", "no_metric"],
    ]);
    expect(summary.gaps[1].datapointNameDe).toBe("Beschäftigte");
  });

  it("is 0 % with no gaps when nothing is in scope", () => {
    expect(summarizeEsrsCompleteness([])).toEqual({
      totalMandatory: 0,
      covered: 0,
      completenessPercent: 0,
      byStandard: [],
      gaps: [],
    });
  });

  it("loads the material standards of the year and their coverage", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: "a1", status: "completed" }]))
      .mockReturnValueOnce(
        chainable([
          { esrsStandard: "S1" },
          { esrsStandard: "E1" },
          { esrsStandard: "E1" },
        ]),
      )
      .mockReturnValueOnce(chainable(coverage));
    const result = await loadEsrsCompleteness("o1", 2025);
    expect(result.materialityComplete).toBe(true);
    expect(result.materialTopics).toEqual(["E1", "S1"]);
    expect(result.completenessPercent).toBe(33);
    expect(mockDb.select).toHaveBeenCalledTimes(3);
  });

  it("skips the coverage query when no topic is material", async () => {
    mockDb.select
      .mockReturnValueOnce(chainable([{ id: "a1", status: "in_progress" }]))
      .mockReturnValueOnce(chainable([]));
    const result = await loadEsrsCompleteness("o1", 2025);
    expect(result.materialityComplete).toBe(false);
    expect(result.gaps).toEqual([]);
    expect(mockDb.select).toHaveBeenCalledTimes(2);
  });
});
