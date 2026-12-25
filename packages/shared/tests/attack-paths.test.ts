import { describe, expect, it } from "vitest";
import {
  findAttackPaths,
  hopProbability,
  type AttackGraphAsset,
} from "../src/attack-paths";

const asset = (
  id: string,
  over: Partial<AttackGraphAsset> = {},
): AttackGraphAsset => ({
  id,
  name: id,
  exposure: null,
  isCrownJewel: false,
  vulnerabilitySeverities: [],
  cves: [],
  controlGaps: [],
  ...over,
});

describe("OP-408 attack paths", () => {
  it("raises the hop probability with vulnerabilities, CVSS and gaps", () => {
    expect(hopProbability(asset("a"))).toBe(0.2);
    expect(
      hopProbability(asset("a", { vulnerabilitySeverities: ["high"] })),
    ).toBe(0.7);
    expect(
      hopProbability(asset("a", { cves: [{ id: "CVE-1", cvss: 9.8 }] })),
    ).toBe(0.95);
    expect(
      hopProbability(
        asset("a", {
          vulnerabilitySeverities: ["medium"],
          controlGaps: [{ controlId: "c1", title: "Patching" }],
        }),
      ),
    ).toBe(0.6);
  });

  it("keeps the most likely path per entry and crown jewel", () => {
    const assets = [
      asset("fw", { exposure: "internet" }),
      asset("app", { vulnerabilitySeverities: ["high"] }),
      asset("mail"),
      asset("db", {
        isCrownJewel: true,
        controlGaps: [{ controlId: "c1", title: "Patching" }],
      }),
      asset("hr", { exposure: "internal", isCrownJewel: true }),
    ];
    const edges = [
      { from: "fw", to: "app" },
      { from: "fw", to: "mail" },
      { from: "app", to: "db" },
      { from: "mail", to: "db" },
    ];
    const [path, ...rest] = findAttackPaths(assets, edges, { maxDepth: 5 });
    // Internal assets are not entry points; "hr" is unreachable.
    expect(rest).toEqual([]);
    expect(path!.pathJson.map((h) => h.assetId)).toEqual(["fw", "app", "db"]);
    expect(path!.hopCount).toBe(2);
    // 0.2 x 0.7 x 0.3
    expect(path!.riskScore).toBe(4.2);
    expect(path!.blockingControlsJson).toEqual([
      { controlId: "c1", controlName: "Patching", wouldEliminatePaths: 1 },
    ]);
  });

  it("respects the hop limit and the minimum risk score", () => {
    const assets = [
      asset("a", { exposure: "partner" }),
      asset("b"),
      asset("c", { isCrownJewel: true }),
    ];
    const edges = [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "a", to: "c" },
    ];
    const direct = findAttackPaths(assets, edges, { maxDepth: 1 });
    expect(direct.map((p) => p.hopCount)).toEqual([1]);
    expect(
      findAttackPaths(assets, edges, { maxDepth: 1, minRiskScore: 5 }),
    ).toEqual([]);
    expect(
      findAttackPaths(
        assets,
        [
          { from: "a", to: "b" },
          { from: "b", to: "c" },
        ],
        {
          maxDepth: 1,
        },
      ),
    ).toEqual([]);
  });

  it("treats an exposed crown jewel as a path of its own", () => {
    const [p] = findAttackPaths(
      [asset("shop", { exposure: "internet", isCrownJewel: true })],
      [],
      { maxDepth: 3 },
    );
    expect(p).toMatchObject({ hopCount: 0, riskScore: 20 });
  });
});
