// [OP-475] Schemas behind the questionnaire lifecycle (archive/duplicate), the
// review decision on a submitted DD session, its PDF exports and the supplier
// evidence upload.

import { describe, it, expect } from "vitest";
import {
  acceptDdSessionSchema,
  ddReportQuerySchema,
  duplicateTemplateSchema,
  portalEvidenceUploadSchema,
  PORTAL_EVIDENCE_ALLOWED_MIMES,
  PORTAL_EVIDENCE_MAX_FILE_SIZE,
  PORTAL_EVIDENCE_SESSION_LIMIT,
} from "../src/schemas";

const UUID = "550e8400-e29b-41d4-a716-446655440000";

describe("duplicateTemplateSchema", () => {
  it("accepts an empty body", () => {
    expect(duplicateTemplateSchema.safeParse({}).success).toBe(true);
  });

  it("trims a given name", () => {
    const r = duplicateTemplateSchema.parse({ name: "  Copy of A  " });
    expect(r.name).toBe("Copy of A");
  });

  it("rejects a blank or overlong name", () => {
    expect(duplicateTemplateSchema.safeParse({ name: "   " }).success).toBe(
      false,
    );
    expect(
      duplicateTemplateSchema.safeParse({ name: "x".repeat(501) }).success,
    ).toBe(false);
  });
});

describe("acceptDdSessionSchema", () => {
  it("accepts no comment and a short comment", () => {
    expect(acceptDdSessionSchema.safeParse({}).success).toBe(true);
    expect(
      acceptDdSessionSchema.safeParse({ comment: "Reviewed, fine." }).success,
    ).toBe(true);
  });

  it("rejects a comment over 2000 characters", () => {
    expect(
      acceptDdSessionSchema.safeParse({ comment: "x".repeat(2001) }).success,
    ).toBe(false);
  });
});

describe("ddReportQuerySchema", () => {
  it("accepts de, en and no language", () => {
    expect(ddReportQuerySchema.parse({}).lang).toBeUndefined();
    expect(ddReportQuerySchema.parse({ lang: "en" }).lang).toBe("en");
    expect(ddReportQuerySchema.parse({ lang: "de" }).lang).toBe("de");
  });

  it("rejects another language", () => {
    expect(ddReportQuerySchema.safeParse({ lang: "fr" }).success).toBe(false);
  });
});

describe("portalEvidenceUploadSchema", () => {
  const valid = {
    questionId: UUID,
    fileName: "iso-certificate.pdf",
    fileType: "application/pdf",
    fileSize: 1024,
  };

  it("accepts every allowed MIME type", () => {
    for (const fileType of PORTAL_EVIDENCE_ALLOWED_MIMES) {
      expect(
        portalEvidenceUploadSchema.safeParse({ ...valid, fileType }).success,
      ).toBe(true);
    }
  });

  it("rejects an executable and an HTML file", () => {
    for (const fileType of ["application/x-msdownload", "text/html"]) {
      expect(
        portalEvidenceUploadSchema.safeParse({ ...valid, fileType }).success,
      ).toBe(false);
    }
  });

  it("enforces the 25 MB file limit and rejects empty files", () => {
    expect(PORTAL_EVIDENCE_MAX_FILE_SIZE).toBe(25 * 1024 * 1024);
    expect(
      portalEvidenceUploadSchema.safeParse({
        ...valid,
        fileSize: PORTAL_EVIDENCE_MAX_FILE_SIZE,
      }).success,
    ).toBe(true);
    expect(
      portalEvidenceUploadSchema.safeParse({
        ...valid,
        fileSize: PORTAL_EVIDENCE_MAX_FILE_SIZE + 1,
      }).success,
    ).toBe(false);
    expect(
      portalEvidenceUploadSchema.safeParse({ ...valid, fileSize: 0 }).success,
    ).toBe(false);
  });

  it("keeps the 100 MB session limit", () => {
    expect(PORTAL_EVIDENCE_SESSION_LIMIT).toBe(100 * 1024 * 1024);
  });

  it("rejects a question id that is not a UUID", () => {
    expect(
      portalEvidenceUploadSchema.safeParse({ ...valid, questionId: "q-1" })
        .success,
    ).toBe(false);
  });
});
