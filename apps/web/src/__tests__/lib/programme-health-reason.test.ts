// [OP-509] The programme cockpit showed the English sentence of the health
// evaluation ("≥ 20% of steps overdue (5/24)."). It is now worded from the
// signals in the reader's language.
import { describe, expect, it } from "vitest";
import { evaluateJourneyHealth } from "@grc/shared";

import { healthReasonText } from "@/lib/programme/health-reason";
import { createTranslator } from "next-intl";
import de from "../../../messages/de/programme.json";
import en from "../../../messages/en/programme.json";

const base = {
  totalSteps: 24,
  completedSteps: 0,
  inProgressSteps: 0,
  blockedSteps: 0,
  overdueSteps: 0,
  unassignedMandatorySteps: 0,
};

function reason(input: Partial<typeof base>, locale: "de" | "en") {
  const health = evaluateJourneyHealth({ ...base, ...input });
  const t = createTranslator({
    locale,
    messages: { programme: locale === "de" ? de : en },
    namespace: "programme",
  }) as unknown as (key: string, values?: Record<string, number>) => string;
  return healthReasonText(
    { ...health, aggregates: { totalSteps: input.totalSteps ?? 24 } },
    t,
  );
}

describe("healthReasonText", () => {
  it("words the 20 % overdue rule with both counts", () => {
    expect(reason({ overdueSteps: 5 }, "de")).toBe(
      "5 von 24 Schritten sind überfällig (mindestens 20 %).",
    );
    expect(reason({ overdueSteps: 5 }, "en")).toBe(
      "5 of 24 steps are overdue (at least 20 %).",
    );
  });

  it("joins several warnings and counts in the plural", () => {
    expect(reason({ overdueSteps: 1, unassignedMandatorySteps: 2 }, "de")).toBe(
      "1 Schritt ist überfällig. 2 Pflichtschritte haben keine verantwortliche Person.",
    );
  });

  it("names completed, empty and on-track programmes", () => {
    expect(reason({ completedSteps: 24 }, "de")).toBe(
      "Alle Schritte sind abgeschlossen.",
    );
    expect(reason({ totalSteps: 0 }, "en")).toBe(
      "The programme has no steps yet.",
    );
    expect(reason({ completedSteps: 3, inProgressSteps: 2 }, "de")).toBe(
      "Das Programm liegt im Plan.",
    );
  });
});
