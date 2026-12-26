import { describe, it, expect } from "vitest";

import { createAbacSimulationScenarioSchema } from "../src/schemas/abac";
import { createSimulationScenarioSchema } from "../src/schemas/simulation";

// The scenario of a process simulation (table simulation_scenario) and the
// scenario of a risk simulation are two things with similar names. The
// process route validated with the schema of the other one.
describe("process simulation scenario", () => {
  const body = {
    name: "Ist-Zustand 2026",
    caseCount: 480,
    timePeriodDays: 365,
    resourceConfig: [
      { id: "it", name: "IT-Betrieb", capacity: 3, costPerHour: 62 },
    ],
  };

  it("accepts a scenario with case count, period and resources", () => {
    const parsed = createAbacSimulationScenarioSchema.parse(body);
    expect(parsed.caseCount).toBe(480);
    expect(parsed.timePeriodDays).toBe(365);
    expect(parsed.resourceConfig).toHaveLength(1);
  });

  it("fills in the defaults of the table", () => {
    expect(createAbacSimulationScenarioSchema.parse({ name: "x" })).toEqual({
      name: "x",
      caseCount: 1000,
      timePeriodDays: 30,
      resourceConfig: [],
    });
  });

  it("is not what the risk simulation schema accepts", () => {
    expect(createSimulationScenarioSchema.safeParse(body).success).toBe(false);
  });
});
