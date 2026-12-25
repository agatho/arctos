/**
 * [OP-502] The crisis risk panel derived the impact from a table keyed
 * `low` … `catastrophic` — none of them a `crisis_severity` value — so every
 * scenario scored with the fallback 3.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { crisisSeverityImpact } from "@/lib/crisis-severity";

/** The values of `pgEnum("crisis_severity", [...])`, read from the schema source. */
function dbEnumValues(): string[] {
  const schema = readFileSync(
    path.join(__dirname, "../../../../../packages/db/src/schema/bcms.ts"),
    "utf8",
  );
  const m = /pgEnum\(\s*"crisis_severity",\s*\[([^\]]*)\]/.exec(schema);
  if (!m) throw new Error("crisis_severity enum not found in bcms.ts");
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

describe("crisisSeverityImpact", () => {
  it("maps every value of the crisis_severity enum to its own impact level", () => {
    const values = dbEnumValues();
    expect(values).toEqual([
      "level_1_incident",
      "level_2_emergency",
      "level_3_crisis",
      "level_4_catastrophe",
    ]);
    expect(values.map(crisisSeverityImpact)).toEqual([2, 3, 4, 5]);
  });

  it("no longer gives every scenario the same impact", () => {
    const impacts = new Set(dbEnumValues().map(crisisSeverityImpact));
    expect(impacts.size).toBe(4);
  });

  it("falls back to the middle of the scale for values outside the enum", () => {
    expect(crisisSeverityImpact("catastrophic")).toBe(3);
    expect(crisisSeverityImpact("toString")).toBe(3);
    expect(crisisSeverityImpact(null)).toBe(3);
    expect(crisisSeverityImpact(undefined)).toBe(3);
  });

  it("spans 2 to 25 together with likelihood 1-5, so the critical band is reachable", () => {
    expect(5 * crisisSeverityImpact("level_4_catastrophe")).toBe(25);
    expect(1 * crisisSeverityImpact("level_1_incident")).toBe(2);
  });
});
