// [OP-523] The process page offers exactly the transitions the status route
// accepts; the auditor (third line) approves, rejects and sends back nothing.
import { describe, it, expect } from "vitest";
import { offeredProcessTransitions } from "@/lib/process-transitions";

describe("offeredProcessTransitions", () => {
  it("offers approve and reject to the second line", () => {
    for (const role of ["risk_manager", "compliance_officer", "admin"]) {
      expect(offeredProcessTransitions("in_review", [role], false)).toEqual([
        "approved",
        "draft",
      ]);
    }
  });

  it("offers the auditor nothing, not even as designated reviewer", () => {
    expect(offeredProcessTransitions("in_review", ["auditor"], false)).toEqual(
      [],
    );
    expect(offeredProcessTransitions("in_review", ["auditor"], true)).toEqual(
      [],
    );
    expect(offeredProcessTransitions("approved", ["auditor"], false)).toEqual(
      [],
    );
  });

  it("offers send-back to the second line, publishing to admin only", () => {
    expect(
      offeredProcessTransitions("approved", ["risk_manager"], false),
    ).toEqual(["in_review"]);
    expect(offeredProcessTransitions("approved", ["admin"], false)).toEqual([
      "published",
      "in_review",
    ]);
  });

  it("lets a designated reviewer with an admitted role decide", () => {
    expect(
      offeredProcessTransitions("in_review", ["process_owner"], true),
    ).toEqual(["approved", "draft"]);
    expect(
      offeredProcessTransitions("in_review", ["process_owner"], false),
    ).toEqual([]);
  });

  it("uses every role held: an auditor who is also compliance officer approves", () => {
    expect(
      offeredProcessTransitions(
        "in_review",
        ["auditor", "compliance_officer"],
        false,
      ),
    ).toEqual(["approved", "draft"]);
  });

  it("offers nothing to a role the route does not admit", () => {
    expect(offeredProcessTransitions("in_review", ["viewer"], true)).toEqual(
      [],
    );
  });
});
