// [OP-483] The CCM collector: reading values from a JSON answer, the rule
// operators, the overall result, and the request (credential header, no
// redirects with a credential, errors instead of exceptions).

import { describe, expect, it, vi } from "vitest";
import {
  collectCcmConnector,
  evaluateCcmRule,
  evaluateCcmRules,
  readJsonPath,
} from "../src/lib/ccm-collect";
import { SsrfBlockedError } from "../src/lib/url-safety-server";
import { isCcmConnectorDue } from "../src/lib/ccm-dashboard";
import {
  createCcmConnectorSchema,
  updateCcmConnectorSchema,
} from "../src/schemas/ics-advanced";

const ANSWER = {
  summary: { critical: 0, high: "3" },
  mfa: { enforced: true },
  findings: [{ id: "a" }, { id: "b" }],
  tags: ["prod", "eu"],
  status: "healthy",
};

describe("readJsonPath", () => {
  it("follows objects, array indices and length", () => {
    expect(readJsonPath(ANSWER, "summary.critical")).toBe(0);
    expect(readJsonPath(ANSWER, "findings.1.id")).toBe("b");
    expect(readJsonPath(ANSWER, "findings.length")).toBe(2);
    expect(readJsonPath(ANSWER, "status.length")).toBe(7);
  });

  it("answers undefined for a path that is not there", () => {
    expect(readJsonPath(ANSWER, "summary.low")).toBeUndefined();
    expect(readJsonPath(ANSWER, "findings.x")).toBeUndefined();
    expect(readJsonPath(ANSWER, "status.code")).toBeUndefined();
    expect(readJsonPath(ANSWER, "constructor")).toBeUndefined();
  });
});

describe("evaluateCcmRule", () => {
  const rule = (field: string, operator: never, expectedValue: unknown) =>
    evaluateCcmRule(ANSWER, {
      field,
      operator,
      expectedValue,
    } as Parameters<typeof evaluateCcmRule>[1]);

  it("compares numbers, also numbers sent as text", () => {
    expect(rule("summary.critical", "lte" as never, 0).passed).toBe(true);
    expect(rule("summary.high", "lte" as never, 2).passed).toBe(false);
    expect(rule("summary.high", "gte" as never, "3").passed).toBe(true);
    expect(rule("findings.length", "gte" as never, 3).passed).toBe(false);
  });

  it("compares scalars by value with eq and ne", () => {
    expect(rule("mfa.enforced", "eq" as never, true).passed).toBe(true);
    expect(rule("mfa.enforced", "eq" as never, "true").passed).toBe(true);
    expect(rule("summary.high", "eq" as never, 3).passed).toBe(true);
    expect(rule("status", "ne" as never, "degraded").passed).toBe(true);
  });

  it("looks into lists and texts with contains", () => {
    expect(rule("tags", "contains" as never, "eu").passed).toBe(true);
    expect(rule("tags", "not_contains" as never, "us").passed).toBe(true);
    expect(rule("status", "contains" as never, "heal").passed).toBe(true);
    expect(rule("summary", "contains" as never, "x").reason).toMatch(
      /neither a list nor a text/,
    );
  });

  it("fails a missing field or a non-number instead of guessing", () => {
    const missing = rule("summary.low", "lte" as never, 0);
    expect(missing).toMatchObject({ passed: false, reason: "field not found" });
    expect(rule("status", "gte" as never, 1).reason).toBe("not a number");
  });
});

describe("evaluateCcmRules", () => {
  const rules = [
    { field: "summary.critical", operator: "lte" as const, expectedValue: 0 },
    { field: "mfa.enforced", operator: "eq" as const, expectedValue: true },
    { field: "summary.high", operator: "lte" as const, expectedValue: 1 },
  ];

  it("is pass when every rule holds, fail when none, degraded between", () => {
    expect(evaluateCcmRules(ANSWER, rules.slice(0, 2))).toMatchObject({
      evaluationResult: "pass",
      score: 100,
    });
    expect(evaluateCcmRules(ANSWER, rules.slice(2))).toMatchObject({
      evaluationResult: "fail",
      score: 0,
    });
    const partial = evaluateCcmRules(ANSWER, rules);
    expect(partial).toMatchObject({ evaluationResult: "degraded", score: 67 });
    expect(partial.detail).toMatch(/2 of 3 rules passed; failed: summary.high/);
  });
});

describe("collectCcmConnector", () => {
  const rules = [
    { field: "summary.critical", operator: "lte" as const, expectedValue: 0 },
  ];
  const json = (status: number, body: unknown) =>
    vi.fn(
      async () =>
        new Response(typeof body === "string" ? body : JSON.stringify(body), {
          status,
        }),
    );

  it("sends the credential in the configured header, without redirects", async () => {
    const fetchImpl = json(200, ANSWER);
    const outcome = await collectCcmConnector(
      {
        config: { url: "https://api.example.com/x", authHeaderName: "X-Token" },
        credential: "secret-1",
        rules,
      },
      fetchImpl as never,
    );
    expect(outcome).toMatchObject({
      evaluationResult: "pass",
      httpStatus: 200,
    });
    const [url, options] = fetchImpl.mock.calls[0] as unknown as [
      string,
      {
        headers: Record<string, string>;
        maxRedirects: number;
        requireHttps: boolean;
      },
    ];
    expect(url).toBe("https://api.example.com/x");
    expect(options.headers["X-Token"]).toBe("secret-1");
    expect(options.maxRedirects).toBe(0);
    expect(options.requireHttps).toBe(true);
  });

  it("uses Authorization by default and follows redirects without a credential", async () => {
    const withCredential = json(200, ANSWER);
    await collectCcmConnector(
      {
        config: { url: "https://a.example.com" },
        credential: "Bearer t",
        rules,
      },
      withCredential as never,
    );
    const sent = (
      withCredential.mock.calls[0] as unknown as [
        string,
        { headers: Record<string, string> },
      ]
    )[1];
    expect(sent.headers.Authorization).toBe("Bearer t");

    const anonymous = json(200, ANSWER);
    await collectCcmConnector(
      { config: { url: "https://a.example.com" }, credential: null, rules },
      anonymous as never,
    );
    const opts = (
      anonymous.mock.calls[0] as unknown as [
        string,
        { headers: Record<string, string>; maxRedirects: number },
      ]
    )[1];
    expect(opts.headers.Authorization).toBeUndefined();
    expect(opts.maxRedirects).toBe(3);
  });

  it("records an unusable answer as an error result, never throws", async () => {
    const base = {
      config: { url: "https://a.example.com" },
      credential: null,
      rules,
    };
    expect(
      await collectCcmConnector(base, json(503, { x: 1 }) as never),
    ).toMatchObject({
      evaluationResult: "error",
      score: null,
      detail: "status 503",
      errorCode: "http_status",
    });
    expect(
      await collectCcmConnector(base, json(200, "<html>") as never),
    ).toMatchObject({
      evaluationResult: "error",
      detail: "answer is not JSON",
      errorCode: "not_json",
    });
    const refused = vi.fn(async () => {
      throw new SsrfBlockedError("private address");
    });
    expect(await collectCcmConnector(base, refused as never)).toMatchObject({
      evaluationResult: "error",
      detail: expect.stringMatching(/SSRF/),
      errorCode: "blocked",
    });
    const down = vi.fn(async () => {
      throw new Error("timeout");
    });
    expect(await collectCcmConnector(base, down as never)).toMatchObject({
      evaluationResult: "error",
      detail: "no answer: timeout",
      errorCode: "no_answer",
    });
  });
});

describe("CCM connector schemas", () => {
  const valid = {
    name: "Repository protection",
    config: { url: "https://api.example.com/protection" },
    targetControlIds: ["11111111-1111-4111-8111-111111111111"],
    evaluationRules: [
      { field: "enforced", operator: "eq", expectedValue: true },
    ],
  };

  it("accepts an HTTPS JSON connector and defaults type and schedule", () => {
    const parsed = createCcmConnectorSchema.parse(valid);
    expect(parsed.connectorType).toBe("custom_api");
    expect(parsed.schedule).toBe("daily");
  });

  it("refuses types without a client, plain http and the unread threshold", () => {
    expect(
      createCcmConnectorSchema.safeParse({
        ...valid,
        connectorType: "azure_ad",
      }).success,
    ).toBe(false);
    expect(
      createCcmConnectorSchema.safeParse({
        ...valid,
        config: { url: "http://api.example.com" },
      }).success,
    ).toBe(false);
    expect(
      createCcmConnectorSchema.safeParse({
        ...valid,
        evaluationRules: [
          { field: "a", operator: "gte", expectedValue: 1, threshold: 2 },
        ],
      }).success,
    ).toBe(false);
  });

  it("needs at least one change on update", () => {
    expect(updateCcmConnectorSchema.safeParse({}).success).toBe(false);
    expect(
      updateCcmConnectorSchema.safeParse({ isActive: false }).success,
    ).toBe(true);
  });
});

const HOUR = 3_600_000;
const NOW = new Date("2026-10-28T12:00:00Z");

describe("isCcmConnectorDue", () => {
  it("is due before the first run and once the interval has passed", () => {
    expect(isCcmConnectorDue({ schedule: "daily", lastRunAt: null }, NOW)).toBe(
      true,
    );
    expect(
      isCcmConnectorDue(
        { schedule: "hourly", lastRunAt: new Date(NOW.getTime() - HOUR) },
        NOW,
      ),
    ).toBe(true);
    expect(
      isCcmConnectorDue(
        { schedule: "daily", lastRunAt: new Date(NOW.getTime() - 6 * HOUR) },
        NOW,
      ),
    ).toBe(false);
    expect(
      isCcmConnectorDue(
        {
          schedule: "weekly",
          lastRunAt: new Date(NOW.getTime() - 6 * 24 * HOUR),
        },
        NOW,
      ),
    ).toBe(false);
  });

  it("allows one cron period of slack, so a late run does not skip a slot", () => {
    // Last run 50 minutes ago on an hourly schedule: the next tick is due.
    expect(
      isCcmConnectorDue(
        {
          schedule: "hourly",
          lastRunAt: new Date(NOW.getTime() - 50 * 60_000),
        },
        NOW,
      ),
    ).toBe(true);
    expect(
      isCcmConnectorDue(
        {
          schedule: "hourly",
          lastRunAt: new Date(NOW.getTime() - 30 * 60_000),
        },
        NOW,
      ),
    ).toBe(false);
  });
});
