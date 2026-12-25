// [OP-447] One scale for the risk register and the IS risk pages.
import { describe, expect, it } from "vitest";
import { riskScoreLevel } from "../src/risk-score-level";

describe("riskScoreLevel", () => {
  it("maps the band edges of the heat map", () => {
    expect(riskScoreLevel(1)).toBe("low");
    expect(riskScoreLevel(4)).toBe("low");
    expect(riskScoreLevel(5)).toBe("medium");
    expect(riskScoreLevel(8)).toBe("medium");
    expect(riskScoreLevel(9)).toBe("high");
    expect(riskScoreLevel(14)).toBe("high");
    expect(riskScoreLevel(15)).toBe("veryHigh");
    expect(riskScoreLevel(19)).toBe("veryHigh");
    expect(riskScoreLevel(20)).toBe("critical");
    expect(riskScoreLevel(25)).toBe("critical");
  });

  it("rates an unscored scenario (0) as low", () => {
    expect(riskScoreLevel(0)).toBe("low");
  });
});
