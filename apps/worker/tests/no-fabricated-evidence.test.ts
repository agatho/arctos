// [ARCTOS-FULL-2026-08-31 / WP9 · S14-02, S10-06, S10-15]
//
// The acceptance criterion for the hardest block of this work package:
// *no job persists a result it did not actually measure.*
//
// The defect was not a bug in one place — it was a pattern repeated across
// thirteen files, always the same shape: write a passing result, mark
// the entity complete, return success, and note the truth in a source
// comment the auditor never sees:
//
//   connector-schedule-runner   status: "pass", durationMs: Math.random()…
//   connector-health-monitor    const isHealthy = true;
//   marketplace-security-scanner  "For now: auto-pass"; const passed = true;
//   simulation-runner           meanValue: String(Math.random() * 1000000)
//   import-job-processor        counts pack items as "processed"
//   evidence-review-processor    pending → running → completed, nothing between
//   predictive-risk-trainer     active → training → active, lastTrainedAt = now
//   executive-kpi-snapshot      auditSlaCompliance: 0  // Placeholder
//   module-aware-cron           12 × `return { processed: 0 }` // TODO
//   cloud-connectors/executions passRate: "100.00", passCount = totalTests
//   connectors/[id]/test-run    status: "pass", result: { simulated: true }
//   connectors/[id]/health      healthy iff our own status column says active
//   identity-connectors/sync    complianceRate: "95.00", totalUsers: 100
//
// [Wave 5c] The header said "fourteen code paths" and listed thirteen
// lines below it. Both figures re-measured on 2026-09-05:
//
//   Files in this list (= CASES.length)                           13
//   of which addressable paths                                    24
//     — twelve files with one path each                           12
//     — module-aware-cron.ts with twelve module processes         12
//
// "Fourteen" was neither one nor the other. The list is a FILE list —
// that is why it now says "thirteen files", and the test below recomputes
// CASES.length instead of carrying the number in the prose.
//
// Not to be confused with the 19 paths in 12 files from Wave 5b
// (`docs/feature-catalog.md`): that is a different question — what TODAY
// honestly reports itself as "not implemented" — and therefore a different
// set. `executive-kpi-snapshot.ts`, for example, is here because it once
// fabricated, and not there because it measures by now. Conversely, 5b
// counts only eight of the twelve processes in `module-aware-cron.ts`, the
// ones that still refuse today; the other four are delegated.
//
// A test that asserts specific behaviour per path would need thirteen
// fixtures. What actually has to hold is simpler and checkable at the
// source level: none of these files may contain a persisted, fabricated
// verdict any more. That is what this suite enforces — and it fails
// loudly if someone reintroduces the pattern.

import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/** The paths S14-02, S10-06 and S10-15 named, with what must be gone. */
const CASES: Array<{ file: string; forbidden: RegExp[]; why: string }> = [
  {
    file: "apps/worker/src/crons/connector-schedule-runner.ts",
    forbidden: [/status:\s*"pass"/, /Math\.random\(\)/],
    why: "fabricated connector_test_result rows with a random duration",
  },
  {
    file: "apps/worker/src/crons/connector-health-monitor.ts",
    forbidden: [/const\s+isHealthy\s*=\s*true/, /status:\s*healthStatus/],
    why: "connector_health_check written as healthy without contacting the provider",
  },
  {
    file: "apps/worker/src/crons/marketplace-security-scanner.ts",
    forbidden: [/const\s+passed\s*=\s*true/, /scanStatus:\s*passed\s*\?/],
    why: "every marketplace plugin auto-passed its security review",
  },
  {
    file: "apps/worker/src/crons/simulation-runner.ts",
    // [OP-405] Results are written again, computed by
    // @grc/shared/monte-carlo (seeded): what stays forbidden is a figure
    // that comes from Math.random() in the runner itself.
    forbidden: [/Math\.random\(\)/, /meanValue:\s*String\(Math/],
    why: "Monte-Carlo/VaR figures in EUR generated from Math.random()",
  },
  {
    file: "apps/worker/src/crons/import-job-processor.ts",
    forbidden: [
      /status:\s*failedCount === job\.totalItems \? "failed" : "completed"/,
    ],
    why: "import marked completed with a fabricated processed count",
  },
  {
    file: "apps/worker/src/crons/evidence-review-processor.ts",
    // [OP-416] The rule-based review completes jobs for real, in the same
    // update that records how many artifacts it reviewed. Still forbidden:
    // a completion that records no reviewed artifacts.
    forbidden: [/\.set\(\{(?:(?!reviewedArtifacts)[^}])*status:\s*"completed"/],
    why: "evidence review went pending → running → completed with nothing between",
  },
  {
    file: "apps/worker/src/crons/predictive-risk-trainer.ts",
    // [OP-409] The KRI trend model is trained for real now and its update
    // sets lastTrainedAt together with the fitted modelState. What stays
    // forbidden is advancing lastTrainedAt in an update that stores no model.
    forbidden: [/\.set\(\{(?:(?!modelState)[^}])*lastTrainedAt/],
    why: "model reported a training run it never had",
  },
  {
    file: "apps/worker/src/crons/executive-kpi-snapshot.ts",
    forbidden: [
      /auditSlaCompliance:\s*0/,
      /dsrSlaCompliance:\s*0/,
      /esgCompleteness:\s*0/,
    ],
    why: "unmeasured executive KPIs persisted as 0, which reads as catastrophic",
  },
  {
    file: "apps/worker/src/lib/module-aware-cron.ts",
    forbidden: [/\/\/\s*TODO/, /return\s*\{\s*processed:\s*0\s*\}/],
    why: "12 module background processes answered success with processed: 0",
  },
  {
    file: "apps/web/src/app/api/v1/cloud-connectors/executions/route.ts",
    forbidden: [
      /passRate:\s*"100\.00"/,
      /Math\.random\(\)/,
      /lastPassRate:\s*"100\.00"/,
    ],
    why: "a complete, passed cloud test execution written without any provider call",
  },
  {
    file: "apps/web/src/app/api/v1/connectors/[id]/test-run/route.ts",
    forbidden: [/status:\s*"pass"/, /simulated:\s*true/, /Math\.random\(\)/],
    why: "one passing connector_test_result per test definition, unmeasured",
  },
  {
    file: "apps/web/src/app/api/v1/connectors/[id]/health/route.ts",
    forbidden: [/connector\.status === "active" \? "healthy"/],
    why: "connectivity derived from a status column in our own database",
  },
  {
    file: "apps/web/src/app/api/v1/identity-connectors/sync/route.ts",
    forbidden: [
      /complianceRate:\s*"95\.00"/,
      /totalUsers:\s*100/,
      /status:\s*"pass"/,
    ],
    why: "identity compliance figures were four constants in the source file",
  },
];

describe("no fabricated evidence (S14-02, S10-06, S10-15)", () => {
  for (const c of CASES) {
    it(`${c.file} no longer fabricates: ${c.why}`, () => {
      const full = join(REPO, c.file);
      expect(existsSync(full), `${c.file} missing`).toBe(true);
      const src = readFileSync(full, "utf8");
      // Comments explaining the removed code are expected and fine; only
      // executable lines are checked.
      const code = src
        .split("\n")
        .filter((l) => {
          const t = l.trim();
          return !(
            t.startsWith("//") ||
            t.startsWith("*") ||
            t.startsWith("/*")
          );
        })
        .join("\n");
      for (const pattern of c.forbidden) {
        expect(pattern.test(code), `${c.file}: ${pattern} still present`).toBe(
          false,
        );
      }
    });
  }

  it("refuses rather than persisting, via a named error type", async () => {
    const { NotImplementedEvidenceError } =
      await import("../src/lib/job-runtime");
    const err = new NotImplementedEvidenceError("probe", "detail");
    expect(err.message).toMatch(/No evidence produced/);
    expect(err.message).toMatch(/Refusing to persist an unmeasured result/);
    expect(err.capability).toBe("probe");
  });

  // [OP-417] connectors/[id]/health measures reachability now and records
  // what it measured; the three paths below still have nothing to measure.
  it("answers 501 instead of writing a result, on the three web paths", () => {
    for (const file of [
      "apps/web/src/app/api/v1/cloud-connectors/executions/route.ts",
      "apps/web/src/app/api/v1/connectors/[id]/test-run/route.ts",
      "apps/web/src/app/api/v1/identity-connectors/sync/route.ts",
    ]) {
      const src = readFileSync(join(REPO, file), "utf8");
      expect(src, file).toMatch(/status:\s*501/);
      expect(src, file).toMatch(/Not implemented/);
    }
  });

  it("keeps the module background processes honest", async () => {
    const { registerModuleCrons } =
      await import("../src/lib/module-aware-cron");
    const registry = registerModuleCrons();
    // [OP-368] The eight that used to FAIL are implemented now; none of the
    // twelve may fall back to a refusal or a successful no-op again.
    const src = readFileSync(
      join(REPO, "apps/worker/src/lib/module-aware-cron.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/notImplemented\(|NotImplementedEvidenceError/);
    for (const name of [
      "kri-threshold-check",
      "control-test-reminders",
      "isms-review-cycle",
      "bcms-test-scheduler",
      "dpia-review-reminders",
      "consent-expiry-check",
      "audit-plan-reminders",
      "finding-follow-up",
    ]) {
      expect(typeof registry[name], name).toBe("function");
    }
    // The four with a real implementation must be wired to it.
    for (const name of [
      "risk-review-reminders",
      "vendor-reassessment-reminders",
      "esg-data-collection",
      "case-escalation-check",
    ]) {
      expect(typeof registry[name], name).toBe("function");
    }
  });

  // [Wave 5c] The figures in the header of this file, recomputed rather
  // than carried forward. "Fourteen code paths" above a list with thirteen
  // entries went unnoticed for years, because nothing checked them.
  it("recomputes the figures in the header comment", async () => {
    expect(CASES.length, "files in the findings list").toBe(13);

    const { registerModuleCrons } =
      await import("../src/lib/module-aware-cron");
    const moduleProcesses = Object.keys(registerModuleCrons()).length;
    expect(moduleProcesses, "module processes in module-aware-cron.ts").toBe(
      12,
    );

    // Addressable paths: twelve files with one each, plus the module
    // processes from the thirteenth.
    expect(CASES.length - 1 + moduleProcesses).toBe(24);

    // Normalize CRLF -> LF: git commits this file with LF endings, but a
    // Windows checkout with `core.autocrlf=true` rewrites it to CRLF on
    // disk, which would shift the `\n` in the literal below past the text
    // it's meant to find. The check is about the committed content, not
    // about which OS last checked it out.
    const header = readFileSync(
      join(REPO, "apps/worker/tests/no-fabricated-evidence.test.ts"),
      "utf8",
    )
      .replace(/\r\n/g, "\n")
      .slice(0, 4000);
    expect(
      header,
      "the header comment again states a figure that is not CASES.length",
    ).toContain("pattern repeated across\n// thirteen files");
  });
});
