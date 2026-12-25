// The advisory lock and the job's own queries must come from DIFFERENT pools.
//
// `withJobLock()` reserves one connection and holds it for the entire runtime
// of the job, because a SESSION advisory lock ends when its session ends. The
// job then runs its own queries, which need a connection too. If both come
// from the same pool, that is a cycle rather than contention: with `max: 10`,
// ten concurrently scheduled crons take all ten slots for their locks and each
// then waits for a work connection that can only be freed by a job finishing —
// which none of them can. No value of `max` removes the cycle; only two pools
// do.
//
// Measured on the test instance 2026-09-25 before the split: about ten crons
// fire together on the hour, the last `phase: "finish"` was 06:58, and nothing
// completed for the next 52 minutes. Postgres showed exactly ten `grc_worker`
// connections, every one `idle` — checked out client-side with no query
// running — while `/health` (a bare `SELECT 1`) hung past the container's 10 s
// healthcheck timeout and `/automation/health`, which touches no database,
// answered in 93 ms. The container had been `unhealthy` for nine days, which
// is how long this had been recurring every hour.
//
// This is a source-level guard on purpose. Reproducing the deadlock needs a
// real database and ten concurrent jobs, and a test that hangs for 52 minutes
// to prove a point is not a test anyone will keep. What actually has to hold
// is one line: the lock is reserved from a pool the job's work never uses.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "..", "..", "..", "..");

const jobRuntime = readFileSync(
  join(REPO_ROOT, "apps", "worker", "src", "lib", "job-runtime.ts"),
  "utf8",
);
const dbIndex = readFileSync(
  join(REPO_ROOT, "packages", "db", "src", "index.ts"),
  "utf8",
);

describe("advisory lock pool is separate from the work pool", () => {
  it("withJobLock reserves from lockClient", () => {
    expect(jobRuntime).toContain("lockClient.reserve()");
  });

  it("withJobLock does NOT reserve from the base pool", () => {
    // The exact regression: `baseClient.reserve()` here pins a work-pool slot
    // for the whole job and deadlocks the pool under a concurrent burst.
    expect(jobRuntime).not.toContain("baseClient.reserve()");
  });

  it("lockClient is its own pool, not an alias of the base pool", () => {
    // An alias (`export { client as lockClient }`) would satisfy the import
    // while leaving both names pointing at the same ten slots — the deadlock
    // intact and the guard above green. Require a distinct construction.
    expect(dbIndex).toMatch(/const lockClient = postgres\(/);
    expect(dbIndex).not.toMatch(/client as lockClient/);
  });

  it("the lock pool is at least as wide as the base pool", () => {
    // Every concurrently running job holds exactly one lock connection, so the
    // lock pool bounds how many jobs can run at once. Narrower than the work
    // pool would make it the new bottleneck.
    //
    // [OP-440] The sizes are `poolSize(process.env, "NAME", <default>)` now;
    // the default is what this compares.
    const lockMax =
      /const lockClient = postgres\([^)]*?max:\s*(?:poolSize\([^,]+,\s*"[A-Z_]+",\s*)?(\d+)/s.exec(
        dbIndex,
      );
    const baseMax =
      /const client = postgres\([^)]*?max:\s*(?:poolSize\([^,]+,\s*"[A-Z_]+",\s*)?(\d+)/s.exec(
        dbIndex,
      );

    expect(
      lockMax,
      "lockClient pool must declare an explicit max",
    ).not.toBeNull();
    expect(baseMax, "base pool must declare an explicit max").not.toBeNull();
    expect(Number(lockMax![1])).toBeGreaterThanOrEqual(Number(baseMax![1]));
  });

  it("the tenant pools keep the lock pool at least as wide as the base pool", () => {
    // [OP-440] update-all.sh gives tenant workers their own sizes; the rule
    // above has to hold for those as well.
    const updateAll = readFileSync(
      join(REPO_ROOT, "deploy", "update-all.sh"),
      "utf8",
    );
    const lock = /tenant_pool TENANT_DB_LOCK_POOL_MAX (\d+)/.exec(updateAll);
    const base = /tenant_pool TENANT_DB_POOL_MAX (\d+)/.exec(updateAll);
    expect(lock, "tenant lock pool default").not.toBeNull();
    expect(base, "tenant base pool default").not.toBeNull();
    expect(Number(lock![1])).toBeGreaterThanOrEqual(Number(base![1]));
  });
});
