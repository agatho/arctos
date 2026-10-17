// [OP-316] A tripwire for the restore path, not a test of this schema.
//
// OP-316 recorded the return path as UNPROVEN: `deploy/rollback.sh` restores a
// full custom-format dump with `--disable-triggers` (a no-op outside
// `--data-only`, per the PostgreSQL documentation) and never calls
// `timescaledb_pre_restore()` / `timescaledb_post_restore()`, which TimescaleDB
// documents around a restore. The register refused to "fix" either point from
// the documentation, because the answer had to come from an attempt.
//
// The attempt was run on 2026-10-14 against a database built from all 444
// migrations (TimescaleDB 2.30.2, pgvector 0.8.1), reproducing rollback.sh's
// own sequence -- DROP DATABASE, CREATE DATABASE, pg_restore with exactly its
// flags:
//
//   source database                              621 public tables, 4 orgs
//   restore as rollback.sh runs it today  exit 0, 0 errors, 621 tables, 4 orgs
//   the same + pre_restore/post_restore   exit 0, 0 errors, 621 tables, 4 orgs
//
// Identical. And `pg_dump --format=custom` warned about circular foreign keys
// exactly once, for `continuous_agg` -- not for the three tables the register
// quoted.
//
// The reason both paths agree is what this test pins: the schema has NO
// hypertables and NO continuous aggregates. Migrations 0136 and 0153 did call
// `create_hypertable()`, and S09-18 removed both calls because the call fails
// with `TS103 cannot create a unique index without the column "created_at"`
// against a single-column primary key. TimescaleDB's 22 catalog tables exist
// (the extension is installed, which is where pg_dump's warning comes from),
// and they are empty.
//
// So pre_restore/post_restore was deliberately NOT added to rollback.sh: it
// buys nothing measurable here, and it introduces a failure mode the current
// script does not have. `timescaledb_pre_restore()` puts the database into a
// restricted state that only `timescaledb_post_restore()` leaves. If
// pg_restore dies in between -- the exact situation a rollback is already in
// -- the database stays unusable. Trading a proven-harmless no-op flag for
// that, on the disaster-recovery path, without a hypertable to protect, is the
// wrong way round.
//
// This test is the condition that decision rests on. The day a migration adds
// a hypertable or a continuous aggregate, it fails, and the message says what
// to do.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

let sql: postgres.Sql;

beforeAll(() => {
  sql = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await sql?.end();
});

describe("OP-316 — the assumption deploy/rollback.sh rests on", () => {
  it("has no hypertables, so a plain pg_restore is sufficient", async () => {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM timescaledb_information.hypertables
    `;
    expect(
      row?.n,
      "A hypertable now exists. deploy/rollback.sh restores a full dump " +
        "WITHOUT timescaledb_pre_restore()/timescaledb_post_restore(), which " +
        "was measured as sufficient only because this schema had none (OP-316). " +
        "Teach the restore path the wrapping -- including a post_restore that " +
        "runs even when pg_restore fails -- and re-run the restore rehearsal " +
        "from docs/runbook.md before relying on a rollback.",
    ).toBe(0);
  });

  it("has no continuous aggregates, for the same reason", async () => {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM timescaledb_information.continuous_aggregates
    `;
    expect(
      row?.n,
      "A continuous aggregate now exists -- the one object pg_dump already " +
        "warns about by name ('circular foreign-key constraints on " +
        "continuous_agg'). See the hypertable assertion above: the restore " +
        "path needs the TimescaleDB wrapping before this is safe (OP-316).",
    ).toBe(0);
  });

  it("still carries the TimescaleDB catalog, which is where the dump warning comes from", async () => {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = '_timescaledb_catalog'
    `;
    // Measured at 22 on 2026-10-14. Asserted as "present", not as an exact
    // count: the number is an extension-version detail, and pinning it would
    // turn a TimescaleDB upgrade into a red test for no reason. What matters
    // is that the catalogue exists while nothing uses it -- the warning is
    // about these empty tables, not about project data.
    expect(row?.n).toBeGreaterThan(0);
  });
});
