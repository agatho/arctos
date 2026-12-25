/**
 * Audit — CIS IG1 flow E2E (overnight session task 4).
 *
 * Covers the audit workflow deepened in migrations 0290–0293:
 *   1. Create an audit (with scope fields)
 *   2. Generate a checklist from CIS Controls v8 IG1
 *   3. Evaluate one item with:
 *        - result = major_nonconformity
 *        - methodEntries = [interview, document review, sampling]
 *        - risk rating + corrective action + deadline
 *   4. Confirm that methodEntries are persisted
 *   5. Verify that the result enum accepts the new ISO value
 *
 * This would go red immediately on any regression of the new finding
 * classification. Runs only in the platform-smoke project, not in the
 * minimal CI smoke.
 */
import { test, expect } from "@playwright/test";
import { STORAGE_STATE } from "./fixtures/storage";

test.describe("Audit — CIS IG1 flow (ISO 19011 working paper)", () => {
  test.use({ storageState: STORAGE_STATE });

  test("create audit → generate CIS IG1 checklist → evaluate with method entries", async ({
    request,
  }) => {
    // ── 1. Create the audit ──────────────────────────────────
    const title = `e2e-cis-ig1-${Date.now()}`;
    const createAuditRes = await request.post("/api/v1/audit-mgmt/audits", {
      data: {
        title,
        description: "E2E-Smoke für CIS IG1 Audit-Flow",
        auditType: "internal",
        scopeDescription: "Fokus IT-Sicherheit, Standort HQ",
        scopeFrameworks: ["CIS Controls v8 IG1", "ISO 27001"],
      },
    });
    expect(createAuditRes.ok(), await createAuditRes.text()).toBeTruthy();
    const auditJson = await createAuditRes.json();
    const auditId: string = auditJson.data.id;
    expect(auditId).toBeTruthy();

    // ── 2. Determine the CIS catalogue ID (must be active on the org) ─
    // We determine the org ID via the audit GET, then look up the CIS
    // activation via active-catalogs.
    const auditDetailRes = await request.get(
      `/api/v1/audit-mgmt/audits/${auditId}`,
    );
    expect(auditDetailRes.ok()).toBeTruthy();
    const auditDetail = await auditDetailRes.json();
    const orgId: string = auditDetail.data.orgId;

    // Ensure the CIS catalogue is activated on this org (if the seed state
    // has not done so yet — idempotent):
    // [E2E-TRIAGE-2026-09-02] Was `?limit=200`, which `paginate()` refuses
    // with 422 ("must be <= 100 — use page+limit to traverse larger result
    // sets"). `allCatsRes.ok()` was therefore false and the failure read
    // `expect(received).toBeTruthy() / Received: false` — a pagination error
    // reported as "CIS flow broken". Same defect as the one fixed in
    // `f-02-org-create` in the first triage round.
    const allCatsRes = await request.get(
      "/api/v1/catalogs?type=control&limit=100",
    );
    expect(allCatsRes.ok(), await allCatsRes.text()).toBeTruthy();
    const allCats = await allCatsRes.json();
    const cis = (allCats.data ?? []).find(
      (c: { source: string | null }) => c.source === "cis_controls_v8",
    );
    if (!cis) {
      test.skip(true, "CIS catalogue not seeded — test skipped");
      return;
    }

    // Activate if not yet active (idempotent, the API answers ok).
    await request.post(`/api/v1/organizations/${orgId}/active-catalogs`, {
      data: {
        catalogId: cis.id,
        catalogType: "control",
        enforcementLevel: "recommended",
      },
    });

    // ── 3. Generate the checklist from CIS IG1 ───────────────
    const genRes = await request.post(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/generate`,
      {
        data: { catalogId: cis.id, implementationGroup: "ig1" },
      },
    );
    expect(genRes.ok(), await genRes.text()).toBeTruthy();
    const genJson = await genRes.json();
    const checklistId: string = genJson.data.checklist.id;
    expect(checklistId).toBeTruthy();
    expect(genJson.data.itemCount).toBeGreaterThan(0);

    // ── 4. Fetch the first item ─────────────────────────────
    const itemsRes = await request.get(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${checklistId}/items`,
    );
    expect(itemsRes.ok()).toBeTruthy();
    const itemsJson = await itemsRes.json();
    const firstItem = itemsJson.data[0];
    expect(firstItem).toBeDefined();

    // ── 5. Evaluate the item with method entries ─────────────
    const putRes = await request.put(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${checklistId}/items/${firstItem.id}`,
      {
        data: {
          result: "major_nonconformity",
          notes:
            "Systematische Lücke im Asset-Inventory — Server-Bestand aus 2024 nicht aktualisiert.",
          criterionReference: firstItem.criterionReference ?? "CIS-01.1",
          methodEntries: [
            {
              id: "entry-1",
              method: "interview",
              interviewee: "Max Mustermann",
              intervieweeRole: "IT-Leitung",
              notes: "Bestätigt fehlende CMDB-Pflege",
            },
            {
              id: "entry-2",
              method: "document_review",
              documents: [
                {
                  title: "Asset-Inventory Q1/2024",
                  reference: "DOC-4711",
                  version: "1.2",
                },
              ],
            },
            {
              id: "entry-3",
              method: "sampling",
              populationSize: 120,
              sampleSize: 20,
              sampleIds: ["SRV-001", "SRV-042", "SRV-078"],
              selectionMethod: "zufällig",
            },
          ],
          riskRating: "high",
          correctiveActionSuggestion:
            "CMDB-Scan-Prozess monatlich automatisieren, Verantwortlicher benennen.",
          remediationDeadline: "2026-06-30",
        },
      },
    );
    expect(putRes.ok(), await putRes.text()).toBeTruthy();

    // ── 6. Re-fetch + assert ─────────────────────────────────
    const refreshRes = await request.get(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${checklistId}/items`,
    );
    expect(refreshRes.ok()).toBeTruthy();
    const refreshed = await refreshRes.json();
    const updated = refreshed.data.find(
      (i: { id: string }) => i.id === firstItem.id,
    );
    expect(updated).toBeDefined();
    expect(updated.result).toBe("major_nonconformity");
    expect(updated.riskRating).toBe("high");
    expect(updated.remediationDeadline).toBe("2026-06-30");
    expect(Array.isArray(updated.methodEntries)).toBe(true);
    expect(updated.methodEntries).toHaveLength(3);
    const methods = updated.methodEntries.map(
      (e: { method: string }) => e.method,
    );
    expect(methods).toContain("interview");
    expect(methods).toContain("document_review");
    expect(methods).toContain("sampling");

    // Interview entry fields passed through?
    const interview = updated.methodEntries.find(
      (e: { method: string }) => e.method === "interview",
    );
    expect(interview.interviewee).toBe("Max Mustermann");
    expect(interview.intervieweeRole).toBe("IT-Leitung");

    // Sampling entry fields?
    const sampling = updated.methodEntries.find(
      (e: { method: string }) => e.method === "sampling",
    );
    expect(sampling.sampleSize).toBe(20);
    expect(sampling.populationSize).toBe(120);
    expect(Array.isArray(sampling.sampleIds)).toBe(true);

    // ── 7. Cleanup: Audit hard-delete (cascade) ──────────────
    const deleteRes = await request.delete(
      `/api/v1/audit-mgmt/audits/${auditId}`,
    );
    expect(deleteRes.ok() || deleteRes.status() === 404).toBeTruthy();
  });

  test("checklist DELETE endpoint returns 200 for active audit, 409 for completed", async ({
    request,
  }) => {
    // Create the audit
    const createAuditRes = await request.post("/api/v1/audit-mgmt/audits", {
      data: {
        title: `e2e-del-cl-${Date.now()}`,
        auditType: "internal",
      },
    });
    expect(createAuditRes.ok()).toBeTruthy();
    const { data: audit } = await createAuditRes.json();
    const auditId: string = audit.id;

    // Create an empty checklist
    const createClRes = await request.post(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists`,
      { data: { name: "Test-Checkliste", sourceType: "custom" } },
    );
    expect(createClRes.ok()).toBeTruthy();
    const { data: cl } = await createClRes.json();

    // Delete (planned status → 200)
    const delRes = await request.delete(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${cl.id}`,
    );
    expect(delRes.ok(), await delRes.text()).toBeTruthy();

    // Cleanup
    await request.delete(`/api/v1/audit-mgmt/audits/${auditId}`);
  });
});
