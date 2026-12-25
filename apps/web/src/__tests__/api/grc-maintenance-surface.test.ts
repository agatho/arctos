// grc-maintenance-surface.test.ts — the guard for OP-001.
//
// [ARCTOS-FULL-2026-08-31 · OP-001]
//
// The finding is a MISSING surface, not a wrong value. A guard over it
// therefore has to do two things:
//
//   A  **Pin the surface that exists now** — page, read route, write route
//      and a link that makes the page reachable. The last point is not a
//      formality: `processes/[id]/racm` is built, without i18n and linked
//      from NO place in the tree — measured at `c635a970`, only the page
//      itself, three tests and `audit-pack/route.ts` mention the word
//      "racm", and none of them is a link a user could follow. A
//      maintenance surface that nobody finds maintains nothing.
//   B  **Keep honest track of the rest.** Six of the ten tables still have
//      no form. The list lives here and MUST shrink — once a table gets a
//      form, the test turns red until the entry disappears.
//
// Plus the two conversions where a `||` instead of `??` would have turned a
// statement into a gap.

import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  createSodRuleSchema,
  putStepBiaSchema,
  updateProcessLaneSchema,
} from "@grc/shared";
import {
  biaValuesFrom,
  lanePatchFrom,
} from "@/app/api/v1/processes/_lib/grc-maintenance";

const SRC = join(__dirname, "../..");
const APP = join(SRC, "app");

/** The four built forms: table → page, read route, write route. */
const BUILT = [
  {
    table: "process_lane",
    page: "app/(dashboard)/processes/[id]/lanes/page.tsx",
    read: "app/api/v1/processes/[id]/lanes/route.ts",
    write: "app/api/v1/processes/[id]/lanes/[laneId]/route.ts",
    href: "/lanes",
  },
  {
    table: "sod_rule",
    page: "app/(dashboard)/processes/sod-rules/page.tsx",
    read: "app/api/v1/processes/sod-rules/route.ts",
    write: "app/api/v1/processes/sod-rules/[ruleId]/route.ts",
    href: "/processes/sod-rules",
  },
  {
    table: "process_step_raci",
    page: "app/(dashboard)/processes/[id]/step-raci/page.tsx",
    read: "app/api/v1/processes/[id]/step-raci/route.ts",
    write: "app/api/v1/processes/[id]/step-raci/[stepId]/route.ts",
    href: "/step-raci",
  },
  {
    table: "process_step_bia",
    page: "app/(dashboard)/processes/[id]/step-bia/page.tsx",
    read: "app/api/v1/processes/[id]/step-bia/route.ts",
    write: "app/api/v1/processes/[id]/step-bia/[stepId]/route.ts",
    href: "/step-bia",
  },
] as const;

/**
 * The six deferred ones, each with its reason in one sentence. The list is a
 * handover, not a tolerance: it MUST shrink, and the test says so as soon as
 * one of these tables gets a form.
 */
const DEFERRED: ReadonlyArray<{ table: string; reason: string }> = [
  {
    table: "process_step_ropa",
    reason:
      "Three tables in one go (RoPA, data categories, recipients) — the next work package, not one done on the side.",
  },
  {
    table: "process_step_data_category",
    reason:
      "Functionally one unit with process_step_ropa (migration 0448) — the category chips cannot be shown without the RoPA row above them.",
  },
  {
    table: "process_step_recipient",
    reason:
      "Functionally one unit with process_step_ropa; polymorphic via kind (vendor|org_unit) and therefore two pick lists in one form.",
  },
  {
    table: "process_step_document",
    reason:
      "Needs the document picker from the DMS; the link is ON DELETE RESTRICT and therefore evidence, not a label.",
  },
  {
    table: "process_event_activity_map",
    reason:
      "Filled by machine (an import with 400 activity names creates 400 rows); the form only corrects — without an import path it has nothing to show.",
  },
  {
    table: "user_diagram_preference",
    reason:
      "The writer belongs in `components/bpmn/grc-view-select.tsx` — a file owned by someone else in this wave (OP-003).",
  },
];

/** All ten tables from STUFE2-E §6.4. */
const ALL_TEN = [
  "process_lane",
  "sod_rule",
  "process_step_raci",
  "process_step_ropa",
  "process_step_data_category",
  "process_step_recipient",
  "process_step_bia",
  "process_step_document",
  "process_event_activity_map",
  "user_diagram_preference",
] as const;

describe("OP-001 · part A — the built surface", () => {
  it.each(BUILT)(
    "$table has a page, a read route and a write route",
    ({ page, read, write }) => {
      expect(existsSync(join(SRC, page)), page).toBe(true);
      expect(existsSync(join(SRC, read)), read).toBe(true);
      expect(existsSync(join(SRC, write)), write).toBe(true);
    },
  );

  it.each(BUILT)("$table: the page is translated", ({ page }) => {
    const src = readFileSync(join(SRC, page), "utf8");
    // The i18n ratchet counts files without `useTranslations`. A new
    // violation here would break it — but only in the CI run. Here it fails
    // immediately.
    expect(src).toMatch(/useTranslations\("processGrc"\)/);
  });

  it.each(BUILT)(
    "$table: the page loads via the contract client, not via bare fetch",
    ({ page }) => {
      const src = readFileSync(join(SRC, page), "utf8");
      expect(src).toMatch(/from "@\/lib\/api-client"/);
      // OP-050: a bare `fetch(` without a status check is the way a 422
      // turns into an empty list. These four pages must not take it.
      expect(src).not.toMatch(/[^a-zA-Z.]fetch\(/);
    },
  );

  it.each(BUILT)(
    "$table: on failure the page shows the error, not the empty state",
    ({ page }) => {
      const src = readFileSync(join(SRC, page), "utf8");
      expect(src).toMatch(/ErrorRetry/);
    },
  );

  it("the process page links all four forms", () => {
    const detail = readFileSync(
      join(APP, "(dashboard)/processes/[id]/page.tsx"),
      "utf8",
    );
    for (const { href, table } of BUILT) {
      expect(detail, `${table}: no link to ${href}`).toContain(href);
    }
  });

  it("the write routes run inside the audit context", () => {
    // Nine of the ten tables hang off `audit_trigger` (STUFE2-E §1). Without
    // `withAuditContext` the change would sit without an author in a
    // hash-chained table — the record would exist and be useless.
    for (const { write } of BUILT) {
      const src = readFileSync(join(SRC, write), "utf8");
      expect(src, write).toMatch(/withAuditContext/);
      expect(src, write).toMatch(/withErrorHandler/);
    }
  });
});

describe("OP-001 · part B — what is deferred is named", () => {
  it("built + deferred yields exactly the ten tables", () => {
    const covered = [
      ...BUILT.map((g) => g.table),
      ...DEFERRED.map((z) => z.table),
    ].sort();
    expect(covered).toEqual([...ALL_TEN].sort());
  });

  it("every deferred table carries a reason", () => {
    for (const z of DEFERRED) {
      expect(z.reason.length, z.table).toBeGreaterThan(30);
    }
  });

  it("no deferred table secretly has a form after all", () => {
    // As soon as someone builds one, this test turns red — and the entry
    // must disappear from the handover list. An exception list that does
    // not have to shrink is not one.
    const allRoutes: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === "route.ts") allRoutes.push(p);
      }
    };
    walk(join(APP, "api/v1/processes"));

    const writing = allRoutes.filter((f) => {
      const src = readFileSync(f, "utf8");
      return /export const (POST|PUT|PATCH|DELETE)/.test(src);
    });
    for (const z of DEFERRED) {
      const camel = z.table.replace(/_([a-z])/g, (_, c: string) =>
        c.toUpperCase(),
      );
      const hits = writing.filter((f) =>
        new RegExp(`\\b${camel}\\b`).test(readFileSync(f, "utf8")),
      );
      expect(hits, `${z.table} now has a write route`).toEqual([]);
    }
  });
});

describe("OP-001 · part C — the two conversions", () => {
  it("lanePatchFrom touches only what was in the call", () => {
    const actor = { userId: "u1", now: new Date(0) };
    // Only `isExternal` set: the service provider must NOT be cleared along
    // with it. That is exactly what a `{ vendorId: v.vendorId ?? null, … }`
    // would do.
    const patch = lanePatchFrom({ isExternal: true }, actor);
    expect(Object.keys(patch).sort()).toEqual([
      "isExternal",
      "updatedAt",
      "updatedBy",
    ]);
    expect("vendorId" in patch).toBe(false);
  });

  it("lanePatchFrom distinguishes null (clear) from absent (unchanged)", () => {
    const actor = { userId: "u1", now: new Date(0) };
    expect(lanePatchFrom({ vendorId: null }, actor).vendorId).toBeNull();
    expect("vendorId" in lanePatchFrom({}, actor)).toBe(false);
  });

  it("lanePatchFrom normalises the country code to upper case", () => {
    const actor = { userId: "u1", now: new Date(0) };
    // `char(2)` in 0444 — "us" and "US" would otherwise be two third countries.
    expect(
      lanePatchFrom({ thirdCountry: "us" as string }, actor).thirdCountry,
    ).toBe("US");
  });

  it("biaValuesFrom lets 0 through: 0 means 'does not hold', not 'empty'", () => {
    const biaInput = {
      criticality: "high" as const,
      workaroundMaxDurationMinutes: 0,
      rpoMinutes: 0,
    };
    const v = biaValuesFrom(biaInput);
    expect(v.workaroundMaxDurationMinutes).toBe(0);
    expect(v.rpoMinutes).toBe(0);

    // [ARCTOS-FULL-2026-08-31 / Wave 4b-5 · OP-173] The counter-proof — on
    // the same input instead of on a literal.
    //
    // This used to read `expect(0 || null).toBeNull()`. That was a statement
    // about JavaScript, not about `biaValuesFrom`: the line would have stayed
    // green even if the function had used `|| null`, indeed even if it no
    // longer existed at all. ESLint reported exactly that as
    // `no-constant-binary-expression` ("Unexpected constant truthiness
    // on the left-hand side of a `||` expression") — the rule names an
    // assertion that cannot fail.
    //
    // Now the same input runs through the wrong normalisation, and the
    // test asserts the DIFFERENCE. If `biaValuesFrom` falls back to
    // `|| null`, the difference becomes equality and the last two
    // assertions break.
    const orNull = (n: number | undefined) => n || null;
    expect(orNull(biaInput.rpoMinutes)).toBeNull();
    expect(orNull(biaInput.workaroundMaxDurationMinutes)).toBeNull();
    expect(v.rpoMinutes).not.toBe(orNull(biaInput.rpoMinutes));
    expect(v.workaroundMaxDurationMinutes).not.toBe(
      orNull(biaInput.workaroundMaxDurationMinutes),
    );
  });

  it("biaValuesFrom turns missing values into null, not undefined", () => {
    const v = biaValuesFrom({ criticality: "low" });
    expect(v.mtpdMinutes).toBeNull();
    expect(v.workaround).toBeNull();
    expect(v.biaAssessmentId).toBeNull();
  });
});

describe("OP-001 · part D — the contracts of the forms", () => {
  it("the SoD self-pairing is permitted — it IS the violation", () => {
    // STUFE2-A2-GRC.md §7.3 explicitly forbids a
    // `CHECK (role_a_id <> role_b_id)`. A `refine` in the schema would be the
    // same block one layer higher and would have silently defeated
    // `computeSod`.
    const same = "11111111-1111-4111-8111-111111111111";
    const parsed = createSodRuleSchema.safeParse({
      roleAId: same,
      roleBId: same,
    });
    expect(parsed.success).toBe(true);
  });

  it("a third country without the 'external' flag is rejected", () => {
    // F5 would derive a trust boundary from it that the form has just denied.
    expect(
      updateProcessLaneSchema.safeParse({
        thirdCountry: "US",
        isExternal: false,
      }).success,
    ).toBe(false);
    expect(
      updateProcessLaneSchema.safeParse({
        thirdCountry: "US",
        isExternal: true,
      }).success,
    ).toBe(true);
  });

  it("an empty lane PATCH is rejected", () => {
    expect(updateProcessLaneSchema.safeParse({}).success).toBe(false);
  });

  it("the country code must be ISO 3166-1 alpha-2", () => {
    expect(
      updateProcessLaneSchema.safeParse({
        thirdCountry: "USA",
        isExternal: true,
      }).success,
    ).toBe(false);
    expect(
      updateProcessLaneSchema.safeParse({
        thirdCountry: "us",
        isExternal: true,
      }).success,
    ).toBe(false);
  });

  it("the BIA criticality is required and has no default", () => {
    // STUFE2-E §1.5: "a default value would be a claim here."
    expect(putStepBiaSchema.safeParse({}).success).toBe(false);
    const parsed = putStepBiaSchema.safeParse({ criticality: "medium" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.criticality).toBe("medium");
    }
  });

  it("negative minutes are rejected, 0 is not", () => {
    expect(
      putStepBiaSchema.safeParse({ criticality: "low", rtoMinutes: -1 })
        .success,
    ).toBe(false);
    expect(
      putStepBiaSchema.safeParse({
        criticality: "low",
        workaroundMaxDurationMinutes: 0,
      }).success,
    ).toBe(true);
  });
});
