// [OP-540] The AI Act pages offered values their API rejected with 422
// (incident status "mitigating", corrective action "decommission", penalty
// types "market_restriction" / "withdrawal_order", authority direction
// "outgoing" / "incoming", GPAI model type "open_source", AI-system statuses
// on the GPAI form, effectiveness "effective" / ... against a 1-5 number).
//
// The selects now render the option lists exported next to the schemas.
// This test pins both halves: every listed value passes the schema, the old
// values do not, every listed value has a label in DE and EN, and the pages
// render the lists instead of literal <SelectItem value="..."> entries.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  AI_AUTHORITY_DIRECTIONS,
  AI_CORRECTIVE_ACTION_TYPES,
  AI_CORRECTIVE_EFFECTIVENESS_RATINGS,
  AI_GPAI_MODEL_STATUSES,
  AI_GPAI_MODEL_TYPES,
  AI_INCIDENT_STATUSES,
  AI_PENALTY_TYPES,
  createAiAuthorityCommunicationSchema,
  createAiCorrectiveActionSchema,
  createAiGpaiModelSchema,
  createAiPenaltySchema,
  updateAiCorrectiveActionSchema,
  updateAiGpaiModelSchema,
  updateAiIncidentSchema,
} from "@grc/shared";
import { withoutEmptyValues } from "@/lib/json-payload";
import {
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from "@/lib/datetime-local";

const SRC = path.join(__dirname, "../..");
const MESSAGES = path.join(SRC, "../messages");

function catalogue(locale: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(MESSAGES, locale, "ai-act.json"), "utf8"),
  ) as Record<string, unknown>;
}

function lookup(obj: Record<string, unknown>, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (acc, part) => (acc as Record<string, unknown> | undefined)?.[part],
      obj,
    );
}

const page = (p: string) =>
  readFileSync(path.join(SRC, "app/(dashboard)/ai-act", p), "utf8");

const LISTS = [
  {
    name: "incident status",
    values: AI_INCIDENT_STATUSES,
    accepts: (v: string) => updateAiIncidentSchema.safeParse({ status: v }),
    old: ["mitigating", "contained"],
    labels: "incidentDetail.statusOption",
    pages: ["incidents/[id]/page.tsx"],
    constant: "AI_INCIDENT_STATUSES",
  },
  {
    name: "corrective action type",
    values: AI_CORRECTIVE_ACTION_TYPES,
    accepts: (v: string) =>
      createAiCorrectiveActionSchema.safeParse({
        title: "x",
        priority: "low",
        action_type: v,
      }),
    old: [],
    labels: "correctiveAction.typeOption",
    pages: ["corrective-actions/page.tsx", "corrective-actions/[id]/page.tsx"],
    constant: "AI_CORRECTIVE_ACTION_TYPES",
  },
  {
    name: "corrective action effectiveness",
    values: AI_CORRECTIVE_EFFECTIVENESS_RATINGS,
    accepts: (v: string) =>
      updateAiCorrectiveActionSchema.safeParse({ effectiveness_rating: v }),
    old: ["3"],
    labels: "correctiveAction.effectivenessOption",
    pages: ["corrective-actions/[id]/page.tsx"],
    constant: "AI_CORRECTIVE_EFFECTIVENESS_RATINGS",
  },
  {
    name: "penalty type",
    values: AI_PENALTY_TYPES,
    accepts: (v: string) =>
      createAiPenaltySchema.safeParse({ authority: "x", penalty_type: v }),
    old: [],
    labels: "penalties.typeOption",
    pages: ["penalties/page.tsx"],
    constant: "AI_PENALTY_TYPES",
  },
  {
    name: "authority direction",
    values: AI_AUTHORITY_DIRECTIONS,
    accepts: (v: string) =>
      createAiAuthorityCommunicationSchema.safeParse({
        authority_name: "x",
        subject: "y",
        direction: v,
      }),
    old: ["inbound", "outbound"],
    labels: "authority",
    pages: ["authority/page.tsx"],
    constant: "AI_AUTHORITY_DIRECTIONS",
  },
  {
    name: "GPAI model type",
    values: AI_GPAI_MODEL_TYPES,
    accepts: (v: string) =>
      createAiGpaiModelSchema.safeParse({
        name: "x",
        provider: "y",
        model_type: v,
      }),
    old: [],
    labels: "gpai.modelTypeOption",
    pages: ["gpai/page.tsx", "gpai/[id]/page.tsx"],
    constant: "AI_GPAI_MODEL_TYPES",
  },
  {
    name: "GPAI model status",
    values: AI_GPAI_MODEL_STATUSES,
    accepts: (v: string) => updateAiGpaiModelSchema.safeParse({ status: v }),
    old: ["under_review", "compliant", "non_compliant"],
    labels: "gpai.statusOption",
    pages: ["gpai/[id]/page.tsx"],
    constant: "AI_GPAI_MODEL_STATUSES",
  },
] as const;

describe("[OP-540] AI Act option lists match their schemas", () => {
  for (const list of LISTS) {
    it(`${list.name}: every offered value is accepted, the old ones are not`, () => {
      for (const v of list.values) {
        expect(list.accepts(v).success, v).toBe(true);
      }
      for (const v of list.old) {
        expect(list.accepts(v).success, v).toBe(false);
      }
    });

    it(`${list.name}: every value has a label in DE and EN`, () => {
      for (const locale of ["de", "en"]) {
        const cat = catalogue(locale);
        for (const v of list.values) {
          expect(
            typeof lookup(cat, `${list.labels}.${v}`),
            `${locale}: ${list.labels}.${v}`,
          ).toBe("string");
        }
      }
    });

    it(`${list.name}: the pages render the shared list`, () => {
      for (const p of list.pages) {
        const src = page(p);
        expect(src, p).toContain(`${list.constant}.map(`);
        for (const v of list.values) {
          expect(src, `${p} still lists "${v}" literally`).not.toContain(
            `<SelectItem value="${v}">`,
          );
        }
      }
    });
  }

  it("no AI Act page keeps a free-text system id field", () => {
    for (const p of [
      "qms/page.tsx",
      "prohibited/page.tsx",
      "incidents/page.tsx",
      "corrective-actions/page.tsx",
    ]) {
      const src = page(p);
      expect(src, p).toContain("<AiSystemPicker");
      expect(src, p).not.toMatch(/ai_system_id: e\.target\.value/);
    }
  });

  it("the German page title is not the English one", () => {
    expect(catalogue("de").title).not.toBe(catalogue("en").title);
    expect(String(catalogue("de").title)).toContain("KI-Verordnung");
  });
});

describe("[OP-540] withoutEmptyValues", () => {
  it("drops null, undefined and empty strings from a create body", () => {
    expect(
      withoutEmptyValues({
        title: "x",
        ai_system_id: "",
        due_date: null,
        note: undefined,
        is_recall: false,
        count: 0,
      }),
    ).toEqual({ title: "x", is_recall: false, count: 0 });
  });

  it("keeps empty strings for a detail form so that clearing a field is saved", () => {
    expect(
      withoutEmptyValues(
        { root_cause: "", lessons_learned: null, status: "mitigated" },
        { keepEmptyStrings: true },
      ),
    ).toEqual({ root_cause: "", status: "mitigated" });
  });

  it("a stored incident row sent back is accepted once its nulls are gone", () => {
    const stored = {
      id: "a1000000-0000-0000-0000-b00000000001",
      title: "Biased ranking",
      description: null,
      severity: "critical",
      is_serious: true,
      status: "mitigated",
      affected_persons_count: null,
      root_cause: null,
      created_at: "2026-01-15T08:00:00Z",
    };
    expect(updateAiIncidentSchema.safeParse(stored).success).toBe(false);
    expect(
      updateAiIncidentSchema.safeParse(
        withoutEmptyValues(stored, { keepEmptyStrings: true }),
      ).success,
    ).toBe(true);
  });
});

describe("[OP-540] datetime-local conversion", () => {
  it("round-trips a local input value through ISO", () => {
    const iso = fromDateTimeLocalValue("2026-10-01T08:30");
    expect(iso).toMatch(/Z$/);
    expect(toDateTimeLocalValue(iso)).toBe("2026-10-01T08:30");
  });

  it("an empty or invalid value is null / empty", () => {
    expect(fromDateTimeLocalValue("")).toBeNull();
    expect(toDateTimeLocalValue(null)).toBe("");
    expect(toDateTimeLocalValue("not a date")).toBe("");
  });

  it("the incident schema refuses a future detection time", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(
      updateAiIncidentSchema.safeParse({ detected_at: future }).success,
    ).toBe(false);
    expect(
      updateAiIncidentSchema.safeParse({
        detected_at: "2026-10-01T06:30:00.000Z",
      }).success,
    ).toBe(true);
  });
});
