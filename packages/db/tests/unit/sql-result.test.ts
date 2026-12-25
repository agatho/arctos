// [ARCTOS-FULL-2026-08-31 / Wave 4b, Strand 6 · OP-065]
// `packages/db/src/sql-result.ts` — the normalisation of the driver's return
// value, and taking exactly one row.
//
// Why this file
// -------------
// The module header of `sql-result.ts` describes a class of defect that has
// already cost this repository dearly once: `.rows` does not exist with the
// `postgres-js` driver, and `res.rows[0]` was therefore `undefined` at
// runtime — not a type error, but a POST route that returned
// `data: undefined`. Until 2026-09-03 none of this module's four helpers was
// covered.
//
// `requireRow` was added in this wave. In eight seed and operations scripts
// it replaces the access `const [row] = await sql\`… RETURNING id\``, which
// became visible as `T | undefined` under `noUncheckedIndexedAccess`. The
// decision it makes — no record means abort, not "carry on with undefined as
// the UUID" — thereby lives in one place and is pinned down here.

import { describe, it, expect } from "vitest";
import { toRows, firstRow, rowCount, requireRow } from "../../src/sql-result";

describe("toRows — both driver shapes", () => {
  it("takes an array (postgres-js RowList) unchanged", () => {
    expect(toRows([{ id: 1 }, { id: 2 }])).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it("unwraps a `pg` QueryResult", () => {
    expect(toRows({ rows: [{ id: 1 }] })).toEqual([{ id: 1 }]);
  });

  it("returns an empty array for null/undefined instead of throwing", () => {
    expect(toRows(null)).toEqual([]);
    expect(toRows(undefined)).toEqual([]);
    expect(toRows({})).toEqual([]);
  });
});

describe("firstRow / rowCount", () => {
  it("firstRow returns the first row or undefined", () => {
    expect(firstRow([{ id: 1 }, { id: 2 }])).toEqual({ id: 1 });
    expect(firstRow([])).toBeUndefined();
    expect(firstRow(null)).toBeUndefined();
  });

  it("rowCount counts both shapes the same", () => {
    expect(rowCount([{ id: 1 }, { id: 2 }])).toBe(2);
    expect(rowCount({ rows: [{ id: 1 }] })).toBe(1);
    expect(rowCount(null)).toBe(0);
  });
});

describe("requireRow — no record means abort", () => {
  it("returns the first row", () => {
    expect(requireRow([{ id: "a" }, { id: "b" }], "Test")).toEqual({ id: "a" });
  });

  it("throws with the given label when there is no row", () => {
    // That is the whole purpose: the failure arises where the row is
    // missing, and says which one. Before, a seed carried on with `undefined`
    // as the UUID and failed somewhere later — or not at all, and still
    // reported success at the end.
    expect(() => requireRow([], "Create ISO27001 template")).toThrow(
      /Create ISO27001 template: query returned no row/,
    );
  });

  it("distinguishes a missing row from an empty row", () => {
    // `{}` is a row. Only an empty result is not one.
    expect(requireRow([{}], "Test")).toEqual({});
  });
});
