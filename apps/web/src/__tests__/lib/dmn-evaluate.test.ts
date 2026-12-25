// [OP-520] DMN decision tables: entries are decoded before comparison, and
// the batch test compares real evaluations with the expected outputs.
import { describe, expect, it } from "vitest";

import {
  evaluateDmnRules,
  outputsMeetExpectation,
  parseDmnRules,
} from "@/lib/dmn-evaluate";

const rule = (inputs: string[], outputs: string[]) =>
  `<rule>${inputs
    .map((t) => `<inputEntry><text>${t}</text></inputEntry>`)
    .join("")}${outputs
    .map((t) => `<outputEntry><text>${t}</text></outputEntry>`)
    .join("")}</rule>`;

const decision = (hitPolicy: string, rules: string[]) => ({
  hitPolicy,
  dmnXml: `<definitions><decisionTable>${rules.join("")}</decisionTable></definitions>`,
  inputSchema: [
    { id: "amount", name: "Amount", type: "number" },
    { id: "region", name: "Region", type: "string" },
  ],
  outputSchema: [
    { id: "approver", name: "Approver", type: "string" },
    { id: "level", name: "Level", type: "number" },
  ],
});

const approval = decision("FIRST", [
  rule(["&lt;1000", "-"], ['"team lead"', "1"]),
  rule(["[1000..10000]", '"EU","UK"'], ['"department head"', "2"]),
  rule(["&gt;10000", 'not("US")'], ['"board"', "3"]),
  rule(["-", "-"], ['"finance"', "9"]),
]);

describe("parseDmnRules", () => {
  it("decodes the XML entities of an entry", () => {
    expect(parseDmnRules(approval.dmnXml)[0]).toEqual({
      inputs: ["<1000", "-"],
      outputs: ['"team lead"', "1"],
    });
  });
});

describe("evaluateDmnRules", () => {
  const first = (inputs: Record<string, unknown>) =>
    evaluateDmnRules(approval, inputs);

  it("matches an encoded comparison", () => {
    expect(first({ amount: 500 })).toMatchObject({
      matchedRules: [0],
      outputs: [{ approver: "team lead", level: 1 }],
      totalRules: 4,
    });
  });

  it("matches ranges, lists and negations", () => {
    expect(first({ amount: 1000, region: "UK" }).matchedRules).toEqual([1]);
    expect(first({ amount: 10000, region: "EU" }).matchedRules).toEqual([1]);
    expect(first({ amount: 5000, region: "US" }).matchedRules).toEqual([3]);
    expect(first({ amount: "20000", region: "EU" }).matchedRules).toEqual([2]);
    expect(first({ amount: 20000, region: "US" }).matchedRules).toEqual([3]);
  });

  it("collects every match under COLLECT", () => {
    const all = evaluateDmnRules(
      { ...approval, hitPolicy: "COLLECT" },
      {
        amount: 200,
        region: "EU",
      },
    );
    expect(all.matchedRules).toEqual([0, 3]);
  });

  it("does not match a number condition against a missing value", () => {
    expect(first({ region: "EU" }).matchedRules).toEqual([3]);
  });
});

describe("outputsMeetExpectation", () => {
  it("compares expected values with the outputs", () => {
    const { outputs } = evaluateDmnRules(approval, { amount: 500 });
    expect(outputsMeetExpectation(outputs, { approver: "team lead" })).toBe(
      true,
    );
    expect(outputsMeetExpectation(outputs, { level: "1" })).toBe(true);
    expect(outputsMeetExpectation(outputs, { approver: "board" })).toBe(false);
  });
});
