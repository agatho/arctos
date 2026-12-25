// [OP-472] Zod contracts and status workflows of evidence requests, audit
// samples, exception reports and root cause analyses.

import { describe, it, expect } from "vitest";
import {
  EVIDENCE_REQUEST_STATUSES,
  EVIDENCE_REQUEST_PRIORITIES,
  EVIDENCE_REQUEST_TRANSITIONS,
  canTransitionEvidenceRequest,
  normalizeEvidenceRequestStatus,
  displayEvidenceRequestStatus,
  createEvidenceRequestSchema,
  updateEvidenceRequestSchema,
  evidenceRequestTransitionSchema,
  AUDIT_SAMPLE_METHODS,
  AUDIT_SAMPLE_STATUSES,
  AUDIT_SAMPLE_TRANSITIONS,
  MAX_JUDGMENTAL_SAMPLE_SIZE,
  canTransitionAuditSample,
  calculateSampleSizeSchema,
  createAuditSampleSchema,
  updateAuditSampleSchema,
  drawAuditSampleSchema,
  recordAuditSampleResultsSchema,
  EXCEPTION_TYPES,
  EXCEPTION_SEVERITIES,
  EXCEPTION_DETECTION_METHODS,
  EXCEPTION_ENTITY_TYPES,
  createExceptionReportSchema,
  updateExceptionReportSchema,
  resolveExceptionReportSchema,
  reopenExceptionReportSchema,
  RCA_METHODOLOGIES,
  RCA_STATUSES,
  RCA_TRANSITIONS,
  canTransitionRca,
  createRootCauseAnalysisSchema,
  updateRootCauseAnalysisSchema,
  rootCauseAnalysisTransitionSchema,
} from "../src/schemas";

const UUID = "550e8400-e29b-41d4-a716-446655440000";

describe("evidence requests", () => {
  it("exposes the page's priorities and the stored statuses", () => {
    expect(EVIDENCE_REQUEST_PRIORITIES).toEqual([
      "critical",
      "high",
      "medium",
      "low",
    ]);
    expect(EVIDENCE_REQUEST_STATUSES).not.toContain("overdue");
    for (const s of EVIDENCE_REQUEST_STATUSES) {
      expect(EVIDENCE_REQUEST_TRANSITIONS[s]).toBeDefined();
    }
  });

  it("allows request -> submitted -> accepted/rejected and nothing after accept", () => {
    expect(canTransitionEvidenceRequest("open", "submitted")).toBe(true);
    expect(canTransitionEvidenceRequest("submitted", "accepted")).toBe(true);
    expect(canTransitionEvidenceRequest("submitted", "rejected")).toBe(true);
    expect(canTransitionEvidenceRequest("rejected", "submitted")).toBe(true);
    expect(canTransitionEvidenceRequest("open", "accepted")).toBe(false);
    expect(canTransitionEvidenceRequest("accepted", "rejected")).toBe(false);
    expect(canTransitionEvidenceRequest("cancelled", "submitted")).toBe(false);
  });

  it("reads the legacy column default as open", () => {
    expect(normalizeEvidenceRequestStatus("pending")).toBe("open");
    expect(normalizeEvidenceRequestStatus("provided")).toBe("submitted");
    expect(canTransitionEvidenceRequest("pending", "submitted")).toBe(true);
  });

  it("derives overdue from the due date", () => {
    expect(
      displayEvidenceRequestStatus("open", "2026-01-01", "2026-02-01"),
    ).toBe("overdue");
    expect(
      displayEvidenceRequestStatus("open", "2026-03-01", "2026-02-01"),
    ).toBe("open");
    expect(displayEvidenceRequestStatus("open", null, "2026-02-01")).toBe(
      "open",
    );
    expect(
      displayEvidenceRequestStatus("submitted", "2026-01-01", "2026-02-01"),
    ).toBe("submitted");
  });

  it("validates create, update and transition bodies", () => {
    expect(
      createEvidenceRequestSchema.safeParse({
        title: "Access review export Q3",
        requestedFrom: UUID,
        dueDate: "2026-11-30",
      }).success,
    ).toBe(true);
    expect(
      createEvidenceRequestSchema.safeParse({ title: "x", requestedFrom: "me" })
        .success,
    ).toBe(false);
    expect(
      createEvidenceRequestSchema.safeParse({
        title: "x",
        requestedFrom: UUID,
        priority: "urgent",
      }).success,
    ).toBe(false);
    expect(updateEvidenceRequestSchema.safeParse({}).success).toBe(false);
    expect(
      updateEvidenceRequestSchema.safeParse({ dueDate: null }).success,
    ).toBe(true);
    expect(
      evidenceRequestTransitionSchema.safeParse({ status: "rejected" }).success,
    ).toBe(false);
    expect(
      evidenceRequestTransitionSchema.safeParse({
        status: "rejected",
        responseNote: "Screenshot is unreadable",
      }).success,
    ).toBe(true);
    expect(
      evidenceRequestTransitionSchema.safeParse({ status: "submitted" })
        .success,
    ).toBe(false);
    expect(
      evidenceRequestTransitionSchema.safeParse({
        status: "submitted",
        evidenceId: UUID,
      }).success,
    ).toBe(true);
    expect(
      evidenceRequestTransitionSchema.safeParse({ status: "open" }).success,
    ).toBe(false);
  });
});

describe("audit sampling", () => {
  it("knows the page's methods and statuses", () => {
    expect(AUDIT_SAMPLE_METHODS).toContain("monetary_unit");
    expect(AUDIT_SAMPLE_STATUSES).toEqual([
      "planned",
      "in_progress",
      "completed",
      "failed",
    ]);
    expect(AUDIT_SAMPLE_TRANSITIONS.completed).toEqual([]);
  });

  it("enforces the workflow", () => {
    expect(canTransitionAuditSample("planned", "in_progress")).toBe(true);
    expect(canTransitionAuditSample("in_progress", "failed")).toBe(true);
    expect(canTransitionAuditSample("in_progress", "planned")).toBe(true);
    expect(canTransitionAuditSample("planned", "completed")).toBe(false);
    expect(canTransitionAuditSample("completed", "planned")).toBe(false);
    expect(canTransitionAuditSample("bogus", "planned")).toBe(false);
  });

  it("defaults the calculator inputs and rejects expected >= tolerable", () => {
    const r = calculateSampleSizeSchema.safeParse({ populationSize: 500 });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.confidenceLevel).toBe(95);
      expect(r.data.tolerableDeviationRate).toBe(5);
      expect(r.data.expectedDeviationRate).toBe(0);
    }
    expect(
      calculateSampleSizeSchema.safeParse({
        populationSize: 500,
        tolerableDeviationRate: 2,
        expectedDeviationRate: 2,
      }).success,
    ).toBe(false);
    expect(
      calculateSampleSizeSchema.safeParse({ populationSize: 0 }).success,
    ).toBe(false);
  });

  it("requires a size for judgmental samples and caps it", () => {
    expect(
      createAuditSampleSchema.safeParse({
        populationSize: 100,
        sampleMethod: "judgmental",
      }).success,
    ).toBe(false);
    expect(
      createAuditSampleSchema.safeParse({
        populationSize: 100,
        sampleMethod: "judgmental",
        sampleSize: 10,
      }).success,
    ).toBe(true);
    expect(
      createAuditSampleSchema.safeParse({
        populationSize: 5000,
        sampleMethod: "judgmental",
        sampleSize: MAX_JUDGMENTAL_SAMPLE_SIZE + 1,
      }).success,
    ).toBe(false);
    expect(
      createAuditSampleSchema.safeParse({ populationSize: 10, sampleSize: 11 })
        .success,
    ).toBe(false);
    expect(updateAuditSampleSchema.safeParse({}).success).toBe(false);
    expect(updateAuditSampleSchema.safeParse({ controlId: null }).success).toBe(
      true,
    );
  });

  it("bounds the draw and the result batches", () => {
    expect(drawAuditSampleSchema.safeParse({ seed: "Q3-2026.a" }).success).toBe(
      true,
    );
    expect(drawAuditSampleSchema.safeParse({ seed: "has space" }).success).toBe(
      false,
    );
    expect(
      drawAuditSampleSchema.safeParse({
        population: Array.from({ length: 10_001 }, (_, i) => ({ ref: `${i}` })),
      }).success,
    ).toBe(false);
    expect(
      recordAuditSampleResultsSchema.safeParse({
        results: [{ position: 3, exception: true, note: "no approval" }],
      }).success,
    ).toBe(true);
    expect(
      recordAuditSampleResultsSchema.safeParse({ results: [] }).success,
    ).toBe(false);
    expect(
      recordAuditSampleResultsSchema.safeParse({
        results: Array.from({ length: 1001 }, (_, i) => ({
          position: i + 1,
          exception: false,
        })),
      }).success,
    ).toBe(false);
  });
});

describe("exception reports", () => {
  it("matches the page's vocabulary", () => {
    expect(EXCEPTION_TYPES).toHaveLength(6);
    expect(EXCEPTION_SEVERITIES).toEqual(["critical", "high", "medium", "low"]);
    expect(EXCEPTION_DETECTION_METHODS).toContain("sampling");
    expect(EXCEPTION_ENTITY_TYPES).toContain("audit_sample");
  });

  it("validates create, update, resolve and reopen", () => {
    const ok = createExceptionReportSchema.safeParse({
      entityType: "control",
      entityId: UUID,
      exceptionType: "threshold_breach",
      title: "MFA coverage below 98 %",
      deviation: -3.5,
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.severity).toBe("medium");
      expect(ok.data.detectedMethod).toBe("manual");
    }
    expect(
      createExceptionReportSchema.safeParse({
        entityType: "spaceship",
        entityId: UUID,
        exceptionType: "variance",
        title: "x",
      }).success,
    ).toBe(false);
    expect(updateExceptionReportSchema.safeParse({}).success).toBe(false);
    expect(
      updateExceptionReportSchema.safeParse({ deviation: null }).success,
    ).toBe(true);
    expect(resolveExceptionReportSchema.safeParse({}).success).toBe(false);
    expect(
      resolveExceptionReportSchema.safeParse({ resolutionNote: "Patched" })
        .success,
    ).toBe(true);
    expect(
      reopenExceptionReportSchema.safeParse({ reason: "x".repeat(501) })
        .success,
    ).toBe(false);
  });
});

describe("root cause analysis", () => {
  it("matches the page's methodologies and statuses", () => {
    expect(RCA_METHODOLOGIES).toEqual([
      "5_why",
      "fishbone",
      "fault_tree",
      "pareto",
      "fmea",
    ]);
    expect(RCA_STATUSES).toEqual([
      "open",
      "in_progress",
      "completed",
      "closed",
    ]);
    expect(RCA_TRANSITIONS.closed).toEqual([]);
  });

  it("enforces the workflow", () => {
    expect(canTransitionRca("open", "in_progress")).toBe(true);
    expect(canTransitionRca("in_progress", "completed")).toBe(true);
    expect(canTransitionRca("completed", "closed")).toBe(true);
    expect(canTransitionRca("completed", "in_progress")).toBe(true);
    expect(canTransitionRca("open", "closed")).toBe(false);
    expect(canTransitionRca("closed", "open")).toBe(false);
  });

  it("validates create, update and transition bodies", () => {
    const ok = createRootCauseAnalysisSchema.safeParse({
      title: "Late user deprovisioning",
      findingId: UUID,
      rootCauses: [{ description: "No HR feed", category: "process" }],
      correctiveActions: [{ description: "Connect HR feed", ownerId: UUID }],
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.methodology).toBe("5_why");
      expect(ok.data.correctiveActions[0]?.status).toBe("planned");
      expect(ok.data.preventiveActions).toEqual([]);
    }
    expect(
      createRootCauseAnalysisSchema.safeParse({
        title: "x",
        methodology: "guessing",
      }).success,
    ).toBe(false);
    expect(
      createRootCauseAnalysisSchema.safeParse({
        title: "x",
        rootCauses: Array.from({ length: 101 }, () => ({ description: "c" })),
      }).success,
    ).toBe(false);
    expect(updateRootCauseAnalysisSchema.safeParse({}).success).toBe(false);
    expect(
      rootCauseAnalysisTransitionSchema.safeParse({ status: "closed" }).success,
    ).toBe(true);
    expect(
      rootCauseAnalysisTransitionSchema.safeParse({ status: "done" }).success,
    ).toBe(false);
  });
});
