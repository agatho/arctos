import { db } from "@grc/db";
import { sql } from "drizzle-orm";
import { log } from "@/lib/logger";
import { fileWriteDirs, unwritableDirs } from "@/lib/storage-health";

// GET /api/v1/health
//
// Liveness + readiness probe for ops tooling (Docker healthcheck,
// external uptime monitors, load balancers). Intentionally unauthenticated
// -- the probe needs to work before any session exists.
//
// Returns:
//   200 + { status: "healthy", ... } when the app can reach its DB
//   503 + { status: "degraded", reason: "database_unreachable" } when it is not
//
// No business data is exposed. Payload kept minimal to prevent info leaks
// to unauthenticated callers.
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079] Exactly this promise stood
// here above an `error: err.message.slice(0, 200)`. The endpoint is
// unauthenticated (`middleware.ts` allowlist), and the message that ended up
// there came from the database driver: `password authentication failed
// for user "grc_app"`, `connect ECONNREFUSED 127.0.0.1:5432`, `database
// "grc_v4c" does not exist` — role name, host, port, database name, to every
// anonymous caller. The sister endpoint `/api/health` has always done it
// right (`catch { dbOk = false; }`) and thereby proves that the message is
// not needed for the purpose of the probe. It is now in the log, where the
// operator looks for it anyway; the response carries only a stable reason
// that a monitor can evaluate.
export const dynamic = "force-dynamic";

export async function GET() {
  const start = Date.now();
  try {
    // Minimal round-trip -- select 1 is ~0.1ms when DB is healthy.
    await db.execute(sql`SELECT 1`);
    const dbLatencyMs = Date.now() - start;
    // [OP-489] File storage that cannot be written leaves the app usable
    // apart from every upload, so it degrades the status without failing
    // the probe (a restart would not fix a volume's owner). The paths go to
    // the log only, like the database error below.
    const unwritable = await unwritableDirs(fileWriteDirs());
    if (unwritable.length > 0) {
      log.error("health probe: file storage not writable", {
        dirs: unwritable,
      });
    }
    return Response.json(
      {
        status: unwritable.length > 0 ? "degraded" : "healthy",
        checkedAt: new Date().toISOString(),
        dbLatencyMs,
        storage: unwritable.length > 0 ? "not_writable" : "ok",
        service: "arctos-web",
      },
      { status: 200 },
    );
  } catch (err) {
    log.error("health probe: database unreachable", {
      error: err instanceof Error ? err.message : String(err),
    });
    return Response.json(
      {
        status: "degraded",
        checkedAt: new Date().toISOString(),
        reason: "database_unreachable",
        service: "arctos-web",
      },
      { status: 503 },
    );
  }
}
