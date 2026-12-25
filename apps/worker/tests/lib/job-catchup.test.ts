// [ARCTOS-FULL-2026-08-31 · Wave 5c · OP-100]
//
// The scheduler from S10-02 fires a job exactly when the current minute
// matches its expression. If that one minute lands in a restart, deploy or
// outage window, the job does NOT RUN AT ALL that day — and no row is created
// in `job_run` that an alert could trip over. The gap is a missing row, not a
// conspicuous one.
//
// `findMissedRuns` is the answer to that, and it is deliberately pure:
// schedules, last runs, "now" — list. This suite checks it without a
// database.
//
// Against the state before this wave it fails on import:
// `findMissedRuns` and `previousRunAtOrBefore` did not exist.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JOB_REGISTRY, findMissedRuns } from "../../src/lib/job-registry";
import type { MissedRun } from "../../src/lib/job-registry";
import {
  parseCron,
  cronMatches,
  previousRunAtOrBefore,
  nextRunAfter,
} from "../../src/lib/scheduler";
import type { JobDefinition } from "../../src/lib/scheduler";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const at = (iso: string) => new Date(iso);
const noop = async () => ({});

function job(name: string, schedule: string): JobDefinition {
  return { name, schedule, run: noop };
}

/** Names of the missed runs, in registry order. */
function names(missed: readonly MissedRun[]): string[] {
  return missed.map((m) => m.job.name);
}

describe("previousRunAtOrBefore (OP-100)", () => {
  it("finds the last scheduled time before a point in time", () => {
    const p = parseCron("30 6 * * *");
    expect(
      previousRunAtOrBefore(p, at("2026-09-05T09:12:00Z"))?.toISOString(),
    ).toBe("2026-09-05T06:30:00.000Z");
  });

  it("reaches back across midnight", () => {
    const p = parseCron("30 6 * * *");
    expect(
      previousRunAtOrBefore(p, at("2026-09-05T02:00:00Z"))?.toISOString(),
    ).toBe("2026-09-04T06:30:00.000Z");
  });

  it("counts the current minute itself as a scheduled time", () => {
    // "Strictly before" would make a restart in exactly the job's minute
    // skip the job's own due time.
    const p = parseCron("30 6 * * *");
    expect(
      previousRunAtOrBefore(p, at("2026-09-05T06:30:41Z"))?.toISOString(),
    ).toBe("2026-09-05T06:30:00.000Z");
  });

  it("reaches back across the month boundary for a monthly expression", () => {
    const p = parseCron("0 3 1 * *");
    expect(
      previousRunAtOrBefore(p, at("2026-09-15T00:00:00Z"))?.toISOString(),
    ).toBe("2026-09-01T03:00:00.000Z");
  });

  it("is the counterpart of nextRunAfter", () => {
    for (const expr of [
      "30 6 * * *",
      "0 */6 * * *",
      "0 3 1 * *",
      "0 5 * * 1",
    ]) {
      const p = parseCron(expr);
      const from = at("2026-09-05T09:12:00Z");
      const prev = previousRunAtOrBefore(p, from);
      expect(prev, expr).not.toBeNull();
      if (!prev) continue;
      expect(cronMatches(p, prev), expr).toBe(true);
      const next = nextRunAfter(p, prev);
      expect(next, expr).not.toBeNull();
      // "Now" lies between the last due time and the next one.
      expect(next && next.getTime() > from.getTime(), expr).toBe(true);
    }
  });
});

describe("findMissedRuns (OP-100)", () => {
  const now = at("2026-09-05T09:00:00Z");

  it("detects a daily job whose minute fell into the restart window", () => {
    const jobs = [job("morning-report", "30 6 * * *")];
    const missed = findMissedRuns(
      jobs,
      new Map([["morning-report", at("2026-09-04T06:30:00Z")]]),
      now,
    );
    expect(names(missed)).toEqual(["morning-report"]);
    expect(missed[0]?.dueAt.toISOString()).toBe("2026-09-05T06:30:00.000Z");
    expect(missed[0]?.intervalMs).toBe(24 * 60 * 60 * 1000);
  });

  it("reports nothing when the job ran at its scheduled time", () => {
    const jobs = [job("morning-report", "30 6 * * *")];
    const missed = findMissedRuns(
      jobs,
      new Map([["morning-report", at("2026-09-05T06:30:02Z")]]),
      now,
    );
    expect(missed).toEqual([]);
  });

  it("does NOT catch up a job without any history", () => {
    // Boundary 1: on the first start of an installation nothing has been
    // missed. Without this rule the first start would run 131 jobs at once.
    const missed = findMissedRuns(
      [job("morning-report", "30 6 * * *")],
      new Map(),
      now,
    );
    expect(missed).toEqual([]);
  });

  it("does NOT catch up short-interval jobs", () => {
    // Boundary 2: `webhook-dispatch` (*/2) heals itself within two minutes.
    // Catching up on every rolling deploy would achieve nothing.
    const jobs = [
      job("webhook-dispatch", "*/2 * * * *"),
      job("queue", "*/15 * * * *"),
      job("hourly", "17 * * * *"),
    ];
    const lastRuns = new Map([
      ["webhook-dispatch", at("2026-09-05T07:00:00Z")],
      ["queue", at("2026-09-05T07:00:00Z")],
      ["hourly", at("2026-09-05T07:17:00Z")],
    ]);
    // Only the hourly job (interval = threshold) is caught up.
    expect(names(findMissedRuns(jobs, lastRuns, now))).toEqual(["hourly"]);
  });

  it("catches up a monthly job whose scheduled time has passed", () => {
    const jobs = [job("cci-monthly-aggregation", "0 2 1 * *")];
    const missed = findMissedRuns(
      jobs,
      new Map([["cci-monthly-aggregation", at("2026-08-01T02:00:00Z")]]),
      now,
    );
    expect(names(missed)).toEqual(["cci-monthly-aggregation"]);
    expect(missed[0]?.dueAt.toISOString()).toBe("2026-09-01T02:00:00.000Z");
  });

  it("skips a job with an unreadable expression instead of aborting", () => {
    const jobs = [job("broken", "not a cron"), job("fine", "30 6 * * *")];
    const lastRuns = new Map([
      ["broken", at("2026-09-01T00:00:00Z")],
      ["fine", at("2026-09-04T06:30:00Z")],
    ]);
    expect(names(findMissedRuns(jobs, lastRuns, now))).toEqual(["fine"]);
  });

  it("reports nothing against the real registry when everything just ran", () => {
    // Negative control: if the comparison direction were reversed, this
    // case would report all 131 jobs instead of none.
    const lastRuns = new Map(JOB_REGISTRY.map((j) => [j.name, now]));
    expect(findMissedRuns(JOB_REGISTRY, lastRuns, now)).toEqual([]);
  });
});

// [Wave 5c] The figures that `crons/job-run-retention.ts` and
// `src/index.ts` carry in their comments — recomputed rather than carried
// forward.
describe("job registry metrics", () => {
  function runsPerDay(): number {
    let perYear = 0;
    for (const j of JOB_REGISTRY) {
      const p = parseCron(j.schedule);
      const minutes = p.fields[0];
      const hours = p.fields[1];
      if (!minutes || !hours) continue;
      const minuteHourSlots = minutes.size * hours.size;
      // The day part (dom/month/dow) does not depend on minute and hour,
      // so one probe minute per day is enough.
      const probeMinute = [...minutes][0] ?? 0;
      const probeHour = [...hours][0] ?? 0;
      let days = 0;
      const cursor = new Date(Date.UTC(2026, 0, 1, probeHour, probeMinute));
      for (let i = 0; i < 366; i++) {
        if (cronMatches(p, cursor)) days++;
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      perYear += minuteHourSlots * days;
    }
    return Math.round(perYear / 366);
  }

  it("registers 143 jobs, not 129", () => {
    // [OP-281] mail-queue-health added afterwards: 131 -> 132.
    // [OP-283] mail-ledger-prune added afterwards: 132 -> 133.
    // [OP-368] module-background-processes added afterwards: 133 -> 134.
    // [OP-470] three admin-workflow jobs, [OP-472] the monitoring evaluator: 134 -> 138.
    // [OP-483] ccm-collector added afterwards: 138 -> 139.
    // [OP-487] attestation-reminder added afterwards: 139 -> 140.
    // [OP-521] sensitivity-analysis-runner added afterwards: 140 -> 141.
    // [OP-522] plugin-execution-log-retention added afterwards: 141 -> 142.
    // [OP-357] bi-report-executor added afterwards: 142 -> 143.
    expect(JOB_REGISTRY.length).toBe(143);
  });

  // [OP-282] `scheduled-notifications` moved from `*/5 * * * *` to
  // `* * * * *` (a tester waiting on a verification link cannot wait five
  // minutes) — that alone adds roughly 1.152 runs/day, so the bound moved
  // from ~4.000 to ~5.200. Re-measured, not just widened: this suite's own
  // rule is to compute against the registry rather than carry a stale
  // number forward.
  // [OP-521/OP-522] The sensitivity runner (every ten minutes, 144 runs a
  // day) and the plugin log retention (daily) moved the figure to 5,500.
  // [OP-357] bi-report-executor, every five minutes (288 a day): ~5,800.
  it("generates around 5,800 job_run rows a day, not 40,000", () => {
    const perDay = runsPerDay();
    expect(perDay).toBeGreaterThan(5100);
    expect(perDay).toBeLessThan(6100);
    // The old figure in the comment was off by a factor of ten.
    expect(perDay).toBeLessThan(40_000 / 5);
  });

  it("has exactly one job with an interval below five minutes", () => {
    const fast = JOB_REGISTRY.filter((j) => {
      const m = /^\*\/(\d+) /.exec(j.schedule);
      return m !== null && Number(m[1]) < 5;
    });
    expect(fast.map((j) => j.name)).toEqual(["webhook-dispatch"]);
  });

  it("pins the comments to these figures", () => {
    // Both files QUOTE the old figure in their correction, so a forbidden
    // pattern on "129" would hit the correction itself. What is checked
    // instead is that the MEASURED figure is there — and that it is the same
    // one `JOB_REGISTRY` yields today.
    const count = String(JOB_REGISTRY.length);

    const retention = readFileSync(
      resolve(REPO, "apps/worker/src/crons/job-run-retention.ts"),
      "utf8",
    );
    expect(
      retention,
      `job-run-retention.ts does not state the measured job count ${count}`,
    ).toContain(count);

    const index = readFileSync(
      resolve(REPO, "apps/worker/src/index.ts"),
      "utf8",
    );
    expect(
      index,
      `index.ts does not state the measured job count ${count}`,
    ).toContain(`${count} registered jobs`);
  });
});
