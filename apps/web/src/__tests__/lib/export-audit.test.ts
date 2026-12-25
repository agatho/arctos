// ARCTOS-FULL-2026-08-31 · WP8 · S07-14
//
// `exportContainsPersonalData()` replaces the literal list
// `["ropa_entry","incident"].includes(entityType)` with which both
// export routes set the PII flag in `data_export_log`.
// The finding: ten types are exportable, and according to the entity registry
// their export columns contain `owner_email`, `contact_person`,
// `reporter_email`, `responsible_email`, `tax_id` and `legal_name`. An
// export of 5,000 risks with all owner email addresses
// was logged as `contains_personal_data = false` — exactly the
// column a DPO later filters by.

import { describe, it, expect } from "vitest";
import { BULK_EXPORT_ROLES } from "@grc/auth";
import {
  exportContainsPersonalData,
  anyExportContainsPersonalData,
  mayExportPersonalData,
  PERSONAL_EXPORT_ROLES,
  clientIpForAudit,
} from "@/lib/export-audit";

describe("S07-14 — PII flags from the entity registry", () => {
  it("flags risk, control and process — they export free text and department", () => {
    // The three types that the old literal list treated as PII-free. Their
    // export columns contain `description` and `department`; the audit's
    // PII inventory lists free text as "PII possible", and risk
    // descriptions regularly contain names of responsible persons,
    // incidents and data subjects.
    for (const t of ["risk", "control", "process"]) {
      expect(exportContainsPersonalData(t), t).toBe(true);
    }
  });

  it("keeps flagging the two the old list knew about", () => {
    expect(exportContainsPersonalData("ropa_entry")).toBe(true);
    expect(exportContainsPersonalData("incident")).toBe(true);
  });

  it("treats an unknown entity type as personal rather than as harmless", () => {
    expect(exportContainsPersonalData("something_new")).toBe(true);
  });

  it("aggregates across a bulk selection", () => {
    expect(anyExportContainsPersonalData(["risk"])).toBe(true);
  });
});

describe("S07-14 — role cut for exports with personal data", () => {
  it("rejects the read-only role the audit exploited", () => {
    expect(mayExportPersonalData(["viewer"])).toBe(false);
    expect(mayExportPersonalData([])).toBe(false);
    expect(mayExportPersonalData(undefined)).toBe(false);
  });

  it("accepts the roles that own the data", () => {
    expect(mayExportPersonalData(["risk_manager"])).toBe(true);
    expect(mayExportPersonalData(["dpo"])).toBe(true);
  });

  it("stays a superset of WP3's BULK_EXPORT_ROLES (export-roles-superset)", () => {
    // The list in `export-audit.ts` is a literal so that the module
    // does not depend on `@grc/auth` (the smoke suites mock the package).
    // This test keeps both lists aligned: whatever may do a bulk export
    // must all the more be allowed to do a single export.
    for (const r of BULK_EXPORT_ROLES) {
      expect(PERSONAL_EXPORT_ROLES, `missing ${r}`).toContain(r);
    }
  });
});

describe("S07-14 — data_export_log.ip_address was always NULL", () => {
  it("reads the client address from the forwarding headers", () => {
    const req = new Request("http://localhost/x", {
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
    });
    expect(clientIpForAudit(req)).toBe("203.0.113.7");
    expect(clientIpForAudit(new Request("http://localhost/x"))).toBeNull();
  });
});
