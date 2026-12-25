// [OP-401] Which routes an external-auditor-only member reaches.

import { describe, expect, it } from "vitest";

import {
  externalAuditorMayReach,
  isExternalAuditorOnly,
} from "@/lib/external-audit-access";

describe("isExternalAuditorOnly", () => {
  const org = "org-1";

  it("is true only when every role in the org is external_auditor", () => {
    expect(
      isExternalAuditorOnly([{ orgId: org, role: "external_auditor" }], org),
    ).toBe(true);
    expect(
      isExternalAuditorOnly(
        [
          { orgId: org, role: "external_auditor" },
          { orgId: org, role: "auditor" },
        ],
        org,
      ),
    ).toBe(false);
    // A role in another organisation does not widen the access here.
    expect(
      isExternalAuditorOnly(
        [
          { orgId: org, role: "external_auditor" },
          { orgId: "org-2", role: "admin" },
        ],
        org,
      ),
    ).toBe(true);
    expect(isExternalAuditorOnly([], org)).toBe(false);
  });
});

describe("externalAuditorMayReach", () => {
  it("admits routes that name the role, the portal, audit management and the shell", () => {
    expect(externalAuditorMayReach("/api/v1/risks", ["external_auditor"])).toBe(
      true,
    );
    for (const path of [
      "/api/v1/external-audit/shares",
      "/api/v1/audit-mgmt/audits",
      "/api/v1/users/me",
      "/api/v1/notifications",
      "/api/v1/health",
    ]) {
      expect(externalAuditorMayReach(path, []), path).toBe(true);
    }
  });

  it("refuses every other module and an unknown path", () => {
    for (const path of [
      "/api/v1/risks",
      "/api/v1/contracts",
      "/api/v1/dpms/ropa",
      "/api/v1/users",
      "/api/v1/audit-mgmtx",
    ]) {
      expect(externalAuditorMayReach(path, []), path).toBe(false);
    }
    expect(externalAuditorMayReach(null, [])).toBe(false);
  });
});
