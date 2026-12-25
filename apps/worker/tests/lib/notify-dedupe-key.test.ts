// notify-dedupe-key.test.ts — [ARCTOS-FULL-2026-08-31 · OP-105]
//
// The finding was not "the key is ugly", but: a reminder whose title counts
// down is delivered again every day, even though the dedup window is one
// week. Both are covered here as tests.

import { describe, it, expect } from "vitest";
import { deriveDedupeKey } from "../../src/lib/notify";

type Values = Parameters<typeof deriveDedupeKey>[0];

function notification(over: Partial<Values> = {}): Values {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    orgId: "22222222-2222-4222-8222-222222222222",
    type: "deadline_approaching",
    entityType: "dd_session",
    entityId: "33333333-3333-4333-8333-333333333333",
    title: "DD reminder: Contoso — 7 days remaining",
    templateKey: "dd_session_reminder",
    ...over,
  } as Values;
}

const MONDAY = new Date("2026-09-07T08:00:00Z");
const TUESDAY = new Date("2026-09-08T08:00:00Z");

describe("deriveDedupeKey", () => {
  it("stays the same when only the title counts down (OP-105)", () => {
    const monday = deriveDedupeKey(notification(), "week", MONDAY);
    const tuesday = deriveDedupeKey(
      notification({ title: "DD reminder: Contoso — 6 days remaining" }),
      "week",
      TUESDAY,
    );
    expect(tuesday).toBe(monday);
  });

  it("stays the same when only the urgency level in the title changes", () => {
    const warning = deriveDedupeKey(
      notification({ title: "[WARNING] ISMS NC: NC-1 Kennwortrichtlinie" }),
      "day",
      MONDAY,
    );
    const overdue = deriveDedupeKey(
      notification({
        title: "[CRITICAL_OVERDUE] ISMS NC: NC-1 Kennwortrichtlinie",
      }),
      "day",
      MONDAY,
    );
    expect(overdue).toBe(warning);
  });

  it("still separates what is meant differently", () => {
    // Two deadlines of the same whistleblower case to the same person: same
    // entity, same type, different template.
    const acknowledgment = deriveDedupeKey(
      notification({
        entityType: "wb_case",
        templateKey: "wb_acknowledge_reminder",
        title: "Whistleblowing: WB-7 — acknowledgment deadline approaching",
      }),
      "day",
      MONDAY,
    );
    const response = deriveDedupeKey(
      notification({
        entityType: "wb_case",
        templateKey: "wb_response_reminder",
        title: "Whistleblowing: WB-7 — 3-month response deadline approaching",
      }),
      "day",
      MONDAY,
    );
    expect(response).not.toBe(acknowledgment);
  });

  it("still separates by entity, recipient and window", () => {
    const base = deriveDedupeKey(notification(), "week", MONDAY);
    expect(
      deriveDedupeKey(notification({ entityId: "other" }), "week", MONDAY),
    ).not.toBe(base);
    expect(
      deriveDedupeKey(notification({ userId: "other" }), "week", MONDAY),
    ).not.toBe(base);
    // Next calendar week: new key, the reminder may come back.
    expect(
      deriveDedupeKey(notification(), "week", new Date("2026-09-15T08:00:00Z")),
    ).not.toBe(base);
  });

  it("falls back to the title without a templateKey — better one too many there", () => {
    const withoutTemplate = notification({ templateKey: null });
    const a = deriveDedupeKey(withoutTemplate, "week", MONDAY);
    const b = deriveDedupeKey(
      { ...withoutTemplate, title: "another title" } as Values,
      "week",
      MONDAY,
    );
    expect(a).not.toBe(b);
  });

  it("returns null for dedupeWindow 'none'", () => {
    expect(deriveDedupeKey(notification(), "none", MONDAY)).toBeNull();
  });
});
