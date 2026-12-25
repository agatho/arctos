import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("../helpers/db-proxy");
  return dbMockFactory();
});

import { resetMockDb } from "../helpers/db-proxy";
import { chainable } from "../helpers/mock-db";

describe("processTechRadarMigrationAlerts", () => {
  beforeEach(() => {
    const m = resetMockDb();
    m.select.mockReturnValue(chainable([]));
    m.execute.mockResolvedValue([]);
  });

  it("smoke: import and run without throwing", async () => {
    const mod: Record<string, unknown> =
      await import("../../src/crons/tech-radar-migration-alerts");
    const fn = mod["processTechRadarMigrationAlerts"];
    expect(typeof fn).toBe("function");
    let threw = false;
    try {
      await Promise.resolve((fn as () => unknown)());
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
  });

  // [OP-402] Without a database: the task per application, and none
  // without anybody to assign it to.
  it("creates a task per candidate with an assignee", async () => {
    const m = resetMockDb();
    m.select.mockReturnValueOnce(chainable([{ orgId: "org-1" }]));
    m.execute
      .mockResolvedValueOnce([]) // set_config of withOrgContext
      .mockResolvedValueOnce([{ n: 2 }])
      .mockResolvedValueOnce([
        {
          link_id: "link-1",
          technology: "Legacy runtime",
          application: "Billing",
          assignee: "user-1",
        },
        {
          link_id: "link-2",
          technology: "Legacy runtime",
          application: "Intranet",
          assignee: null,
        },
      ]);
    const taskInsert = chainable([]);
    m.insert.mockReturnValueOnce(taskInsert);

    const { processTechRadarMigrationAlerts } =
      await import("../../src/crons/tech-radar-migration-alerts");
    const out = await processTechRadarMigrationAlerts();

    expect(out).toEqual({
      holdTechnologies: 2,
      alertsCreated: 1,
      withoutAssignee: 1,
    });
    const values = (taskInsert.values as ReturnType<typeof vi.fn>).mock
      .calls[0]![0] as {
      title: string;
      assigneeId: string;
      sourceEntityId: string;
    };
    expect(values).toMatchObject({
      title: "Migrate Billing off Legacy runtime",
      assigneeId: "user-1",
      sourceEntityId: "link-1",
    });
  });
});
