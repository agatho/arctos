// BPM Overhaul Phase 4: ROPA profile validation + auto-DPIA logic test.

import { describe, it, expect } from "vitest";
import { z } from "zod";

// Re-derive the schema shape from the route so we don't import the route
// directly (it pulls auth + db). The shape must stay in sync with
// apps/web/src/app/api/v1/processes/[id]/ropa-profile/route.ts.

const ropaProfileSchema = z.object({
  isProcessingActivity: z.boolean(),
  processingPurpose: z.string().optional().nullable(),
  legalBasis: z
    .enum([
      "consent",
      "contract",
      "legal_obligation",
      "vital_interest",
      "public_interest",
      "legitimate_interest",
    ])
    .optional()
    .nullable(),
  legalBasisDetail: z.string().optional().nullable(),
  dataSubjectCategories: z.array(z.string()).optional(),
  personalDataCategories: z.array(z.string()).optional(),
  specialCategories: z.array(z.string()).optional(),
  recipients: z.array(z.string()).optional(),
  thirdCountryTransfers: z.boolean().optional(),
  thirdCountrySafeguards: z.string().optional().nullable(),
  retentionPeriodDescription: z.string().optional().nullable(),
  retentionPeriodMonths: z.number().int().nullable().optional(),
  tomDescription: z.string().optional().nullable(),
  requiresDpia: z.boolean().optional(),
  dpiaTriggerReason: z.string().optional().nullable(),
  dpiaId: z.string().guid().optional().nullable(),
  ropaEntryId: z.string().guid().optional().nullable(),
  controllerOrgId: z.string().guid().optional().nullable(),
  jointControllerOrgIds: z.array(z.string().guid()).optional(),
  processorVendorIds: z.array(z.string().guid()).optional(),
});

// #WP8-S07-10 — mirrors the route (apps/web/src/app/api/v1/processes/
// [id]/ropa-profile/route.ts). Previously this read
// `return input.requiresDpia ?? highRisk;` — the same line as in the
// route, and thus the same defect: `??` only applies to `undefined`, an
// explicit `false` won against the high-risk indicators.
function autoDpiaFlag(input: z.infer<typeof ropaProfileSchema>): boolean {
  const highRisk =
    (input.specialCategories?.length ?? 0) > 0 ||
    input.thirdCountryTransfers === true;
  return highRisk || input.requiresDpia === true;
}

describe("ropa profile validation", () => {
  it("rejects missing isProcessingActivity", () => {
    const r = ropaProfileSchema.safeParse({});
    expect(r.success).toBe(false);
  });

  it("accepts a minimal valid profile", () => {
    const r = ropaProfileSchema.safeParse({ isProcessingActivity: false });
    expect(r.success).toBe(true);
  });

  it("rejects invalid legal basis enum", () => {
    const r = ropaProfileSchema.safeParse({
      isProcessingActivity: true,
      legalBasis: "marketing_consent",
    });
    expect(r.success).toBe(false);
  });

  it("accepts the six Art. 6 legal bases", () => {
    for (const basis of [
      "consent",
      "contract",
      "legal_obligation",
      "vital_interest",
      "public_interest",
      "legitimate_interest",
    ]) {
      const r = ropaProfileSchema.safeParse({
        isProcessingActivity: true,
        legalBasis: basis,
      });
      expect(r.success, `legalBasis ${basis}`).toBe(true);
    }
  });

  it("rejects malformed dpiaId UUID", () => {
    const r = ropaProfileSchema.safeParse({
      isProcessingActivity: true,
      dpiaId: "not-a-uuid",
    });
    expect(r.success).toBe(false);
  });
});

describe("auto-DPIA trigger logic", () => {
  it("flags when special categories present", () => {
    expect(
      autoDpiaFlag({
        isProcessingActivity: true,
        specialCategories: ["health", "genetic"],
      }),
    ).toBe(true);
  });

  it("flags when third-country transfers enabled", () => {
    expect(
      autoDpiaFlag({ isProcessingActivity: true, thirdCountryTransfers: true }),
    ).toBe(true);
  });

  it("does not flag for a standard processing activity", () => {
    expect(
      autoDpiaFlag({
        isProcessingActivity: true,
        legalBasis: "contract",
        personalDataCategories: ["name", "email"],
      }),
    ).toBe(false);
  });

  it("respects explicit requiresDpia=true override", () => {
    expect(
      autoDpiaFlag({
        isProcessingActivity: true,
        requiresDpia: true,
      }),
    ).toBe(true);
  });

  // #WP8-S07-10 — this test used to be here:
  //
  //   it("respects explicit requiresDpia=false override even for high-risk")
  //     … specialCategories: ["health"], requiresDpia: false → toBe(false)
  //
  // It did not find the defect but pinned it down as intended
  // behaviour: a business role could deselect the mandatory assessment under
  // Art. 35 GDPR in the same request in which it declares special
  // categories. It has been replaced by its opposite.
  it("ignores requiresDpia=false when high-risk indicators are present", () => {
    expect(
      autoDpiaFlag({
        isProcessingActivity: true,
        specialCategories: ["health"],
        requiresDpia: false,
      }),
    ).toBe(true);
    expect(
      autoDpiaFlag({
        isProcessingActivity: true,
        thirdCountryTransfers: true,
        requiresDpia: false,
      }),
    ).toBe(true);
  });

  it("still allows requiresDpia=false when no indicator is present", () => {
    // Art. 35 requires a DPIA only where a high risk is likely —
    // without an indicator the decision stays with the controller.
    expect(
      autoDpiaFlag({ isProcessingActivity: true, requiresDpia: false }),
    ).toBe(false);
  });
});
