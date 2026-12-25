import { describe, it, expect } from "vitest";
import {
  cciFactorWeightsSchema,
  updateCciConfigurationSchema,
  cciPeriodSchema,
  cciHistoryQuerySchema,
  cciDepartmentsQuerySchema,
  cacheInvalidateSchema,
  cciTrendSchema,
  cciSnapshotSchema,
} from "../src/schemas/compliance-culture";

describe("cciFactorWeightsSchema", () => {
  it("should accept valid weights summing to 1.0", () => {
    const valid = {
      task_compliance: 0.2,
      policy_ack_rate: 0.15,
      training_completion: 0.15,
      incident_response_time: 0.2,
      audit_finding_closure: 0.15,
      self_assessment_participation: 0.15,
    };
    const result = cciFactorWeightsSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it("should reject weights not summing to 1.0", () => {
    const invalid = {
      task_compliance: 0.5,
      policy_ack_rate: 0.5,
      training_completion: 0.15,
      incident_response_time: 0.2,
      audit_finding_closure: 0.15,
      self_assessment_participation: 0.15,
    };
    const result = cciFactorWeightsSchema.safeParse(invalid);
    expect(result.success).toBe(false);
  });

  it("should reject negative weights", () => {
    const negative = {
      task_compliance: -0.1,
      policy_ack_rate: 0.25,
      training_completion: 0.25,
      incident_response_time: 0.2,
      audit_finding_closure: 0.2,
      self_assessment_participation: 0.2,
    };
    const result = cciFactorWeightsSchema.safeParse(negative);
    expect(result.success).toBe(false);
  });

  it("should reject weights > 1.0", () => {
    const tooHigh = {
      task_compliance: 1.5,
      policy_ack_rate: 0,
      training_completion: 0,
      incident_response_time: 0,
      audit_finding_closure: 0,
      self_assessment_participation: 0,
    };
    const result = cciFactorWeightsSchema.safeParse(tooHigh);
    expect(result.success).toBe(false);
  });
});

describe("updateCciConfigurationSchema", () => {
  it("should accept valid configuration update", () => {
    const valid = {
      factorWeights: {
        task_compliance: 0.2,
        policy_ack_rate: 0.15,
        training_completion: 0.15,
        incident_response_time: 0.2,
        audit_finding_closure: 0.15,
        self_assessment_participation: 0.15,
      },
    };
    const result = updateCciConfigurationSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });
});

describe("cciPeriodSchema", () => {
  it("should accept valid YYYY-MM format", () => {
    expect(cciPeriodSchema.safeParse("2026-03").success).toBe(true);
    expect(cciPeriodSchema.safeParse("2025-12").success).toBe(true);
    expect(cciPeriodSchema.safeParse("2026-01").success).toBe(true);
  });

  it("should reject invalid formats", () => {
    expect(cciPeriodSchema.safeParse("2026-13").success).toBe(false);
    expect(cciPeriodSchema.safeParse("2026-00").success).toBe(false);
    expect(cciPeriodSchema.safeParse("26-03").success).toBe(false);
    expect(cciPeriodSchema.safeParse("2026/03").success).toBe(false);
    expect(cciPeriodSchema.safeParse("March 2026").success).toBe(false);
  });
});

describe("cciHistoryQuerySchema", () => {
  it("should accept valid months", () => {
    expect(cciHistoryQuerySchema.safeParse({ months: 12 }).success).toBe(true);
    expect(cciHistoryQuerySchema.safeParse({ months: "6" }).success).toBe(true);
  });

  it("should default to 12", () => {
    const result = cciHistoryQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.months).toBe(12);
    }
  });

  it("should reject out-of-range months", () => {
    expect(cciHistoryQuerySchema.safeParse({ months: 0 }).success).toBe(false);
    expect(cciHistoryQuerySchema.safeParse({ months: 37 }).success).toBe(false);
  });
});

describe("cciTrendSchema", () => {
  it("should accept valid trends", () => {
    expect(cciTrendSchema.safeParse("up").success).toBe(true);
    expect(cciTrendSchema.safeParse("down").success).toBe(true);
    expect(cciTrendSchema.safeParse("stable").success).toBe(true);
  });

  it("should reject invalid trends", () => {
    expect(cciTrendSchema.safeParse("sideways").success).toBe(false);
  });
});

describe("cacheInvalidateSchema", () => {
  it("should accept empty object", () => {
    expect(cacheInvalidateSchema.safeParse({}).success).toBe(true);
  });

  it("should accept valid org ID", () => {
    expect(
      cacheInvalidateSchema.safeParse({
        orgId: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
    ).toBe(true);
  });

  it("should reject invalid UUID", () => {
    expect(
      cacheInvalidateSchema.safeParse({ orgId: "not-a-uuid" }).success,
    ).toBe(false);
  });
});

// ── [N-2 · Wave 6a] Two schemas were in the import list of this suite and
// were touched by not a single assertion. An import is not coverage; the
// suite claimed it anyway. Instead of removing the imports, the checks are
// now here — and `cciSnapshotSchema` revealed its actual finding in the
// process (see below).
describe("cciDepartmentsQuerySchema", () => {
  it("accepts a valid period", () => {
    const r = cciDepartmentsQuerySchema.safeParse({ period: "2026-01" });
    expect(r.success).toBe(true);
  });

  it("rejects a period that does not match the format", () => {
    const r = cciDepartmentsQuerySchema.safeParse({ period: "2026-Q1" });
    expect(r.success).toBe(false);
  });
});

describe("cciSnapshotSchema", () => {
  // The comment on the schema says "for API response validation". Measured
  // on 2026-09-07, it has NO caller outside this suite:
  //   grep -rn cciSnapshotSchema --include=*.ts apps packages
  //   -> schemas/compliance-culture.ts:75 (declaration), this file
  // So it validates no response. Until someone wires it up, this suite at
  // least pins down WHAT it would assert.
  const validInput = {
    id: "11111111-1111-1111-1111-111111111111",
    orgId: "22222222-2222-2222-2222-222222222222",
    period: "2026-01",
    overallScore: 72,
    factorScores: { task_compliance: 80 },
    factorWeights: { task_compliance: 0.2 },
    rawMetrics: { task_compliance: { total: 10, successful: 8 } },
    trend: "up",
    createdAt: "2026-09-07T00:00:00.000Z",
  };

  it("accepts a complete snapshot", () => {
    expect(cciSnapshotSchema.safeParse(validInput).success).toBe(true);
  });

  it("rejects an overall score outside 0..100", () => {
    expect(
      cciSnapshotSchema.safeParse({ ...validInput, overallScore: 101 }).success,
    ).toBe(false);
  });

  it("rejects a weight outside 0..1", () => {
    expect(
      cciSnapshotSchema.safeParse({
        ...validInput,
        factorWeights: { task_compliance: 1.5 },
      }).success,
    ).toBe(false);
  });
});
