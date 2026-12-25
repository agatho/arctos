// [OP-493] Management-review cockpit values reach the reviewer and the
// protocol as translated labels, never as raw enum values.

import { describe, expect, it } from "vitest";
import deReview from "../../../messages/de/management-review.json";
import enReview from "../../../messages/en/management-review.json";
import {
  cockpitValueLabel,
  cockpitValueSummary,
  type CockpitTranslator,
} from "@/lib/management-review/cockpit-labels";

function translator(messages: Record<string, unknown>): CockpitTranslator {
  const lookup = (key: string): unknown =>
    key
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === "object"
            ? (node as Record<string, unknown>)[part]
            : undefined,
        messages,
      );
  const t = ((key: string) => {
    const value = lookup(key);
    if (typeof value !== "string") throw new Error(`missing ${key}`);
    return value;
  }) as CockpitTranslator;
  t.has = (key: string) => typeof lookup(key) === "string";
  return t;
}

const de = translator(deReview);
const en = translator(enReview);

describe("cockpitValueLabel", () => {
  it("translates incident severity and status", () => {
    expect(cockpitValueLabel(de, "incidentSeverity", "medium")).toBe("Mittel");
    expect(cockpitValueLabel(de, "incidentStatus", "contained")).toBe(
      "Eingedämmt",
    );
    expect(cockpitValueLabel(en, "incidentStatus", "contained")).toBe(
      "Contained",
    );
  });

  it("keeps an unknown value visible and renders a missing one as a dash", () => {
    expect(cockpitValueLabel(de, "riskStatus", "future_state")).toBe(
      "future_state",
    );
    expect(cockpitValueLabel(de, "auditConclusion", null)).toBe("—");
  });
});

describe("cockpitValueSummary", () => {
  it("labels every key of the record", () => {
    expect(
      cockpitValueSummary(de, "riskStatus", { identified: 2, treated: 3 }),
    ).toBe("Identifiziert: 2, Behandelt: 3");
  });
});

describe("cockpit value catalogue", () => {
  // The enum values the dashboard route returns, per kind.
  const ENUMS: Record<string, string[]> = {
    riskStatus: [
      "identified",
      "assessed",
      "treated",
      "accepted",
      "closed",
      "reopened",
    ],
    incidentSeverity: ["low", "medium", "high", "critical"],
    incidentStatus: [
      "detected",
      "triaged",
      "contained",
      "eradicated",
      "recovered",
      "lessons_learned",
      "closed",
    ],
    auditConclusion: [
      "conforming",
      "minor_nonconformity",
      "major_nonconformity",
      "not_applicable",
    ],
    actionStatus: [
      "draft",
      "in_evaluation",
      "in_review",
      "in_approval",
      "management_approved",
      "active",
      "in_treatment",
      "completed",
      "obsolete",
      "cancelled",
    ],
    toeResult: [
      "effective",
      "ineffective",
      "partially_effective",
      "not_tested",
    ],
    kriAlert: ["green", "yellow", "red"],
  };

  it.each(["de", "en"] as const)("covers every value in %s", (lang) => {
    const t = lang === "de" ? de : en;
    for (const [kind, values] of Object.entries(ENUMS)) {
      for (const value of values) {
        expect(
          t.has(`cockpit.values.${kind}.${value}`),
          `${kind}.${value}`,
        ).toBe(true);
      }
    }
  });
});
