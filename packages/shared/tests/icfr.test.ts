import { describe, expect, it } from "vitest";
import { concludeIcfr, concludeIcfrControl } from "../src/icfr";

const ok = {
  assertions: ["completeness"],
  design: "effective" as const,
  operating: "effective" as const,
  openDeficiencies: [],
};

describe("OP-407 ICFR conclusion", () => {
  it("concludes a control from design, operating test and deficiencies", () => {
    expect(concludeIcfrControl(ok)).toBe("effective");
    expect(concludeIcfrControl({ ...ok, operating: null })).toBe("not_tested");
    expect(
      concludeIcfrControl({ ...ok, operating: "partially_effective" }),
    ).toBe("deficient");
    expect(
      concludeIcfrControl({ ...ok, openDeficiencies: ["deficiency"] }),
    ).toBe("deficient");
    // A failed design is deficient even before the operating test.
    expect(
      concludeIcfrControl({ ...ok, design: "ineffective", operating: null }),
    ).toBe("deficient");
  });

  it("is not effective only with an open material weakness", () => {
    const all = ["completeness", "accuracy"];
    expect(concludeIcfr([], all).conclusion).toBe("no_scope");
    expect(concludeIcfr([ok], all).conclusion).toBe("effective");
    // A classified deficiency below a material weakness does not change it.
    expect(
      concludeIcfr(
        [ok, { ...ok, openDeficiencies: ["significant_deficiency"] }],
        all,
      ).conclusion,
    ).toBe("effective");
    expect(
      concludeIcfr(
        [ok, { ...ok, openDeficiencies: ["material_weakness"] }],
        all,
      ).conclusion,
    ).toBe("not_effective");
    // Untested, or failed without a classified deficiency: incomplete.
    expect(concludeIcfr([ok, { ...ok, operating: null }], all).conclusion).toBe(
      "incomplete",
    );
    const failed = concludeIcfr([{ ...ok, operating: "ineffective" }], all);
    expect(failed.conclusion).toBe("incomplete");
    expect(failed.unclassified).toBe(1);
  });

  it("reports assertion coverage, including gaps", () => {
    const s = concludeIcfr(
      [
        ok,
        { ...ok, assertions: ["completeness", "accuracy"], operating: null },
      ],
      ["completeness", "accuracy", "valuation"],
    );
    expect(s.assertions).toEqual([
      { assertion: "completeness", controls: 2, effective: 1 },
      { assertion: "accuracy", controls: 1, effective: 0 },
      { assertion: "valuation", controls: 0, effective: 0 },
    ]);
  });
});
