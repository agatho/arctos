// [OP-513] The approval step needs risk_manager among ALL roles the user
// holds in the organisation; the route passed only the first role across
// every organisation.
import { describe, expect, it } from "vitest";

import { validatePhaseTransition } from "../src/lib/evaluation-phase-engine";

describe("validatePhaseTransition roles", () => {
  it("accepts a risk_manager whose first role is another one", () => {
    expect(
      validatePhaseTransition("approval", "active", {}, ["dpo", "risk_manager"])
        .valid,
    ).toBe(true);
  });

  it("refuses when no held role qualifies", () => {
    const res = validatePhaseTransition("approval", "active", {}, [
      "control_owner",
      "process_owner",
    ]);
    expect(res.valid).toBe(false);
  });

  it("still accepts a single role", () => {
    expect(
      validatePhaseTransition("approval", "active", {}, "admin").valid,
    ).toBe(true);
  });
});
