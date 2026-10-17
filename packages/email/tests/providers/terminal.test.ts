import { describe, it, expect } from "vitest";
import { isTerminal, TERMINAL_CLASSES } from "../../src/providers/types";

// [Whole-branch review, Important 5] `misconfigured` (a missing/wrong
// RESEND_API_KEY at deploy) used to be listed as terminal, which failed
// every queued message permanently on its FIRST attempt — statutory
// priority-10 mail included, and unrecoverable for an `org_id IS NULL` row,
// which has no org-scoped admin API to retry it through. It is an operator
// state, not a defect in any given message, so it must reschedule with
// backoff like `transient` and `rate_limited` do, not die immediately.
describe("TERMINAL_CLASSES / isTerminal", () => {
  it("does not treat misconfigured as terminal", () => {
    expect(TERMINAL_CLASSES).not.toContain("misconfigured");
    expect(isTerminal("misconfigured")).toBe(false);
  });

  it("still treats invalid_recipient and rejected as terminal", () => {
    expect(isTerminal("invalid_recipient")).toBe(true);
    expect(isTerminal("rejected")).toBe(true);
  });

  it("still treats rate_limited and transient as non-terminal", () => {
    expect(isTerminal("rate_limited")).toBe(false);
    expect(isTerminal("transient")).toBe(false);
  });
});
