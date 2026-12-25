// [OP-176] A query parameter that a route validates and then never reads is
// a promise the API does not keep: the caller asks for a filter and gets the
// unfiltered answer, with a 200.
//
// Two parts:
//  1. The parameters OP-176 removed stay removed, and the ones it repaired
//     keep the vocabulary of the column they filter.
//  2. A guard over every route that parses a `...QuerySchema` from
//     `@grc/shared`: each key of that schema must be taken from the parse
//     result. The guard follows the syntax tree (destructuring, property
//     access on the result and on `.data`), so a word in an SQL string or a
//     comment no longer counts as a read — that was the blind spot of the
//     first, textual version, which missed `status` in the auditor view. Its
//     remaining limits are listed in query-params-guard.ts. There is no
//     baseline: any unread key fails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import * as shared from "@grc/shared";
import {
  apiUsageQuerySchema,
  auditorDashboardQuerySchema,
  automationExecutionQuerySchema,
  automationRuleQuerySchema,
  automationTemplateQuerySchema,
  billingQuerySchema,
  cfoDashboardQuerySchema,
  cisoDashboardQuerySchema,
  correlationQuerySchema,
  departmentManagerDashboardQuerySchema,
  listRiskAppetiteThresholdsQuerySchema,
  queryBoolean,
  radarQuerySchema,
  usageQuerySchema,
} from "@grc/shared";
import { routeFiles, unreadQueryKeys } from "./query-params-guard";

const API = path.join(__dirname, "../../app/api");
const UUID = "33333333-3333-4333-8333-333333333333";

describe("OP-176: removed and repaired query parameters", () => {
  it("department-manager no longer offers `departmentId` and refuses it", () => {
    expect(Object.keys(departmentManagerDashboardQuerySchema.shape)).toEqual([
      "timeRange",
    ]);
    expect(
      departmentManagerDashboardQuerySchema.safeParse({ departmentId: UUID })
        .success,
    ).toBe(false);
    expect(departmentManagerDashboardQuerySchema.parse({})).toEqual({});
  });

  it("the CISO view no longer offers `timeRange` and refuses it", () => {
    expect(Object.keys(cisoDashboardQuerySchema.shape)).toEqual(["topN"]);
    expect(
      cisoDashboardQuerySchema.safeParse({ timeRange: "quarter" }).success,
    ).toBe(false);
  });

  it("the CFO view no longer offers `currency` (it was never converted)", () => {
    expect(Object.keys(cfoDashboardQuerySchema.shape)).toEqual(["timeRange"]);
    expect(cfoDashboardQuerySchema.safeParse({ currency: "USD" }).success).toBe(
      false,
    );
  });

  it("no schema in packages/shared and no route uses z.coerce.boolean()", () => {
    // `Boolean("false")` is true: coerced, `?isCompleted=false` selected the
    // completed rows. Query strings use `queryBoolean`, JSON bodies
    // `z.boolean()`. Comment lines do not count.
    const roots = [
      path.join(__dirname, "../../../../../packages/shared/src"),
      path.join(__dirname, "../../app/api"),
    ];
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name)) {
          fs.readFileSync(p, "utf8")
            .split("\n")
            .forEach((line, i) => {
              const code = line.replace(/\/\/.*$/, "");
              if (/^\s*\*/.test(code)) return;
              if (/z\s*\.\s*coerce\s*\.\s*boolean\s*\(/.test(code)) {
                offenders.push(`${p}:${i + 1}`);
              }
            });
        }
      }
    };
    for (const root of roots) walk(root);
    expect(fs.existsSync(roots[0]!)).toBe(true);
    expect(offenders).toEqual([]);
  });

  it("the appetite list no longer offers the evaluation `status`", () => {
    expect(listRiskAppetiteThresholdsQuerySchema.shape).not.toHaveProperty(
      "status",
    );
  });

  it("paginate()-routes no longer validate `page`/`limit` a second time", () => {
    for (const schema of [
      apiUsageQuerySchema,
      automationExecutionQuerySchema,
      automationRuleQuerySchema,
      automationTemplateQuerySchema,
      billingQuerySchema,
      usageQuerySchema,
    ]) {
      expect(schema.shape).not.toHaveProperty("page");
      expect(schema.shape).not.toHaveProperty("limit");
    }
  });

  it("auditor `status` takes `finding_status` values, not the old vocabulary", () => {
    expect(auditorDashboardQuerySchema.parse({ status: "closed" })).toEqual({
      timeRange: "quarter",
      status: ["closed"],
    });
    expect(
      auditorDashboardQuerySchema.parse({
        status: "identified, in_remediation",
      }).status,
    ).toEqual(["identified", "in_remediation"]);
    for (const legacy of ["open", "in_progress", ""]) {
      expect(
        auditorDashboardQuerySchema.safeParse({ status: legacy }).success,
      ).toBe(false);
    }
    expect(auditorDashboardQuerySchema.parse({}).status).toBeUndefined();
  });

  it("radar `entityTypes` is a comma list, as a query string can carry it", () => {
    expect(radarQuerySchema.parse({ entityTypes: "risk, kri" })).toMatchObject({
      entityTypes: ["risk", "kri"],
    });
    expect(radarQuerySchema.safeParse({ entityTypes: "asset" }).success).toBe(
      false,
    );
  });

  it("a boolean query parameter reads `false` as false", () => {
    expect(queryBoolean.parse("false")).toBe(false);
    expect(queryBoolean.parse("true")).toBe(true);
    expect(queryBoolean.safeParse("yes").success).toBe(false);
  });

  it("correlations keeps `depth` bounded to three hops", () => {
    const base = { entityType: "risk", entityId: UUID };
    expect(correlationQuerySchema.parse(base).depth).toBe(2);
    expect(
      correlationQuerySchema.safeParse({ ...base, depth: 4 }).success,
    ).toBe(false);
  });
});

describe("OP-176 guard: query-schema keys are read after parse", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "op176-guard-"));
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const demo = {
    demoQuerySchema: z.object({
      a: z.string(),
      b: z.string(),
      status: z.string(),
    }),
  };
  const probe = (name: string, body: string): string[] => {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "route.ts");
    fs.writeFileSync(
      file,
      `import { demoQuerySchema } from "@grc/shared";\n` +
        `export function GET(req: Request) {\n` +
        `  const url = new URL(req.url);\n${body}\n}\n`,
    );
    return unreadQueryKeys(tmp, demo, [file]).map((u) => u.split(".").pop()!);
  };

  it("finds the routes it is meant to check", () => {
    // A guard that silently checks nothing is worse than none.
    const checked = routeFiles(API).filter((f) => {
      const text = fs.readFileSync(f, "utf8");
      return /QuerySchema\b/.test(text) && text.includes("searchParams");
    });
    expect(checked.length).toBeGreaterThan(50);
  });

  it("counter-proof: comments and SQL text do not count as reads", () => {
    expect(
      probe(
        "destructure",
        `  const { a } = demoQuerySchema.parse(Object.fromEntries(url.searchParams));\n` +
          `  // b and status are only mentioned here\n` +
          `  return sql\`SELECT status, b FROM t WHERE x = \${a}\`;`,
      ),
    ).toEqual(["b", "status"]);
  });

  it("counter-proof: safeParse with `.data` accesses", () => {
    expect(
      probe(
        "safe",
        `  const q = demoQuerySchema.safeParse(Object.fromEntries(url.searchParams));\n` +
          `  if (!q.success) return null;\n` +
          `  const { b } = q.data;\n  return q.data.a + b;`,
      ),
    ).toEqual(["status"]);
  });

  it("counter-proof: a discarded parse reads nothing", () => {
    expect(
      probe(
        "discarded",
        `  demoQuerySchema.parse(Object.fromEntries(url.searchParams));`,
      ),
    ).toEqual(["a", "b", "status"]);
  });

  it("a result handed on whole counts as read (no guessing)", () => {
    expect(
      probe(
        "whole",
        `  const q = demoQuerySchema.parse(Object.fromEntries(url.searchParams));\n` +
          `  return helper(q);`,
      ),
    ).toEqual([]);
  });

  it("no route validates a query parameter and then drops it", () => {
    expect(unreadQueryKeys(API, shared as Record<string, unknown>)).toEqual([]);
  });
});
