// [OP-489] The health probe reports file storage the process cannot write.

import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { fileWriteDirs, unwritableDirs } from "@/lib/storage-health";

const root = mkdtempSync(join(tmpdir(), "op489-"));
const blocker = join(root, "a-file");
writeFileSync(blocker, "x");

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("unwritableDirs", () => {
  it("accepts an existing writable directory", async () => {
    expect(await unwritableDirs([root])).toEqual([]);
  });

  it("accepts a missing directory below a writable one", async () => {
    expect(await unwritableDirs([join(root, "uploads", "documents")])).toEqual(
      [],
    );
  });

  it("rejects a directory that cannot be created", async () => {
    const dir = join(blocker, "documents");
    expect(await unwritableDirs([root, dir])).toEqual([dir]);
  });
});

describe("fileWriteDirs", () => {
  it("follows UPLOAD_DIR and REPORT_OUTPUT_DIR", () => {
    const dirs = fileWriteDirs({
      UPLOAD_DIR: "/app/uploads/documents",
      REPORT_OUTPUT_DIR: "/app/reports",
    } as unknown as NodeJS.ProcessEnv);
    expect(dirs.slice(0, 2)).toEqual([
      "/app/uploads/documents",
      "/app/reports",
    ]);
    expect(dirs[2]).toMatch(/public[\\/]uploads$/);
  });
});

describe("GET /api/v1/health", () => {
  it("degrades with storage not_writable but keeps HTTP 200", async () => {
    vi.resetModules();
    vi.doMock("@grc/db", () => ({
      db: { execute: vi.fn().mockResolvedValue([{ "?column?": 1 }]) },
    }));
    vi.doMock("drizzle-orm", () => ({ sql: () => "SELECT 1" }));
    vi.doMock("@/lib/logger", () => ({
      log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    }));
    const previous = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = join(blocker, "documents");
    try {
      const { GET } = await import("@/app/api/v1/health/route");
      const res = await GET();
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.status).toBe("degraded");
      expect(body.storage).toBe("not_writable");
      expect(JSON.stringify(body)).not.toContain(blocker);
    } finally {
      if (previous === undefined) delete process.env.UPLOAD_DIR;
      else process.env.UPLOAD_DIR = previous;
    }
  });
});
