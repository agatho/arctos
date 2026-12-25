import { describe, it, expect, beforeEach, vi } from "vitest";

const entries = vi.hoisted(() => ({
  fn: vi.fn(async () => [] as Array<Record<string, unknown>>),
}));

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  // Added on the object itself: spreading would freeze the `db` getter.
  const out = dbMockFactory();
  out.templatePackEntries = entries.fn;
  return out;
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

describe("processImportJobs", () => {
  beforeEach(() => {
    const m = resetMockDb();
    m.select.mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([]);
  });

  it("smoke: import and run without throwing", async () => {
    const mod: Record<string, unknown> =
      await import("../../src/crons/import-job-processor");
    const fn = mod["processImportJobs"];
    expect(typeof fn).toBe("function");
    let threw = false;
    try {
      await Promise.resolve((fn as () => unknown)());
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
  });

  // [OP-404] Without a database: a pack is imported as controls, existing
  // ones are skipped, and the job is completed with the counts.
  it("imports the requirements of a template pack as controls", async () => {
    const m = resetMockDb();
    m.execute.mockResolvedValue([{ id: "job-1" }]);
    m.select
      .mockReturnValueOnce(
        chainable([
          {
            id: "job-1",
            orgId: "org-1",
            createdBy: "user-1",
            source: "template_pack",
            templatePackId: "pack-1",
          },
        ]),
      )
      .mockReturnValueOnce(
        chainable([{ key: "iso27001", frameworkKey: "iso27001" }]),
      )
      .mockReturnValueOnce(chainable([{ catalogEntryId: "e-1" }]));
    entries.fn.mockResolvedValueOnce([
      { id: "e-1", code: "A.5.1", name: "Policies", description: null },
      { id: "e-2", code: "A.5.2", name: "Roles", description: "Defined roles" },
    ]);
    const controlInsert = chainable([]);
    m.insert.mockReturnValueOnce(controlInsert);
    const jobUpdate = chainable([]);
    m.update.mockReturnValue(jobUpdate);

    const { processImportJobs } =
      await import("../../src/crons/import-job-processor");
    await processImportJobs();

    const inserted = (controlInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as Array<{
      title: string;
      catalogEntryId: string;
      tags: string[];
    }>;
    expect(inserted).toEqual([
      expect.objectContaining({
        title: "A.5.2 Roles",
        catalogEntryId: "e-2",
        tags: ["template-pack:iso27001", "type-to-review"],
      }),
    ]);
    const sets = (jobUpdate.set as ReturnType<typeof vi.fn>).mock.calls.map(
      (c) => c[0] as Record<string, unknown>,
    );
    expect(sets).toContainEqual(
      expect.objectContaining({
        status: "completed",
        totalItems: 2,
        processedItems: 1,
      }),
    );
  });
});
