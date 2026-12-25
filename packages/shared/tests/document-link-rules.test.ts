// [OP-523] Who may link a document to which record.
import { describe, it, expect } from "vitest";
import {
  documentLinkScope,
  isAuditorDocumentLinkType,
  AUDITOR_DOCUMENT_LINK_ENTITY_TYPES,
  DOCUMENT_LINK_ENTITY_TYPES,
} from "../src/document-link-rules";

describe("documentLinkScope", () => {
  it("gives the linking roles every record", () => {
    for (const role of [
      "admin",
      "risk_manager",
      "control_owner",
      "dpo",
      "process_owner",
    ]) {
      expect(documentLinkScope([role])).toBe("all");
    }
  });

  it("confines an auditor-only user to audit records", () => {
    expect(documentLinkScope(["auditor"])).toBe("audit");
    expect(documentLinkScope(["auditor", "viewer"])).toBe("audit");
  });

  it("does not confine an auditor who also holds a linking role", () => {
    expect(documentLinkScope(["auditor", "dpo"])).toBe("all");
  });

  it("gives other roles nothing", () => {
    expect(documentLinkScope(["viewer"])).toBe("none");
    expect(documentLinkScope([])).toBe("none");
  });
});

describe("isAuditorDocumentLinkType", () => {
  it("accepts the audit record types", () => {
    for (const type of [
      "audit",
      "audit_checklist",
      "audit_evidence",
      "finding",
    ]) {
      expect(isAuditorDocumentLinkType(type)).toBe(true);
    }
  });

  it("refuses records of the first and second line", () => {
    for (const type of ["risk", "control", "process", "dpia", "vendor"]) {
      expect(isAuditorDocumentLinkType(type)).toBe(false);
    }
  });

  it("offers every audit record type in the general list too", () => {
    for (const type of AUDITOR_DOCUMENT_LINK_ENTITY_TYPES) {
      expect(DOCUMENT_LINK_ENTITY_TYPES).toContain(type);
    }
  });
});
