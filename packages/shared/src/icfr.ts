// [OP-407] Conclusion on internal control over financial reporting (ICFR).
//
// A control is relevant when it carries at least one financial statement
// assertion. Per fiscal year it is concluded from its design evaluation
// (walkthrough or design test), its operating test and the deficiencies
// still open on it. The conclusion for the organisation follows SOX 404
// practice: only an open material weakness makes ICFR not effective; a
// control that failed a test without a classified deficiency, or one not yet
// tested, leaves the conclusion incomplete.

export type TestOutcome = "effective" | "partially_effective" | "ineffective";

export type DeficiencyClass =
  "deficiency" | "significant_deficiency" | "material_weakness";

export interface IcfrControlInput {
  assertions: string[];
  design: TestOutcome | null;
  operating: TestOutcome | null;
  openDeficiencies: DeficiencyClass[];
}

type IcfrControlConclusion = "effective" | "deficient" | "not_tested";

type IcfrConclusion = "effective" | "not_effective" | "incomplete" | "no_scope";

export function concludeIcfrControl(
  c: IcfrControlInput,
): IcfrControlConclusion {
  const failed = (o: TestOutcome | null) => o !== null && o !== "effective";
  if (c.openDeficiencies.length > 0 || failed(c.design) || failed(c.operating))
    return "deficient";
  if (c.design === "effective" && c.operating === "effective")
    return "effective";
  return "not_tested";
}

export function concludeIcfr(
  controls: IcfrControlInput[],
  assertions: readonly string[],
) {
  const per = controls.map((c) => ({ c, conclusion: concludeIcfrControl(c) }));
  const open = {
    deficiency: 0,
    significant_deficiency: 0,
    material_weakness: 0,
  };
  for (const c of controls) for (const d of c.openDeficiencies) open[d]++;
  const notTested = per.filter((p) => p.conclusion === "not_tested").length;
  // Failed a test, but nobody has classified the deficiency yet.
  const unclassified = per.filter(
    (p) => p.conclusion === "deficient" && p.c.openDeficiencies.length === 0,
  ).length;

  let conclusion: IcfrConclusion;
  if (controls.length === 0) conclusion = "no_scope";
  else if (open.material_weakness > 0) conclusion = "not_effective";
  else if (notTested > 0 || unclassified > 0) conclusion = "incomplete";
  else conclusion = "effective";

  return {
    conclusion,
    controls: controls.length,
    designEvaluated: controls.filter((c) => c.design !== null).length,
    operatingTested: controls.filter((c) => c.operating !== null).length,
    effective: per.filter((p) => p.conclusion === "effective").length,
    deficient: per.filter((p) => p.conclusion === "deficient").length,
    notTested,
    unclassified,
    openDeficiencies: open,
    assertions: assertions.map((a) => {
      const covering = per.filter((p) => p.c.assertions.includes(a));
      return {
        assertion: a,
        controls: covering.length,
        effective: covering.filter((p) => p.conclusion === "effective").length,
      };
    }),
  };
}
