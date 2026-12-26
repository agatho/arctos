import { describe, it, expect } from "vitest";
import { marketplaceVersionStatusValues } from "@grc/shared";

import {
  VERSION_TRANSITIONS,
  versionTransitionAllowed,
} from "@/lib/marketplace-version-status";

describe("marketplace version life cycle", () => {
  it("knows every status of the database enum, and no other", () => {
    expect(Object.keys(VERSION_TRANSITIONS).sort()).toEqual(
      [...marketplaceVersionStatusValues].sort(),
    );
    for (const targets of Object.values(VERSION_TRANSITIONS)) {
      for (const target of targets) {
        expect(marketplaceVersionStatusValues).toContain(target);
      }
    }
  });

  it("reaches approved from draft only through a review", () => {
    expect(versionTransitionAllowed("draft", "approved")).toBe(false);
    expect(versionTransitionAllowed("draft", "under_review")).toBe(true);
    expect(versionTransitionAllowed("under_review", "approved")).toBe(true);
  });

  it("lets a rejected version be reworked and a deprecated one stay put", () => {
    expect(versionTransitionAllowed("rejected", "draft")).toBe(true);
    expect(versionTransitionAllowed("rejected", "approved")).toBe(false);
    expect(VERSION_TRANSITIONS.deprecated).toEqual([]);
  });

  it("refuses an unknown status", () => {
    expect(versionTransitionAllowed("published", "approved")).toBe(false);
  });
});
