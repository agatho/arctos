// [OP-470] Schemas and decision logic of the platform administration
// workflows.

import { describe, it, expect } from "vitest";
import {
  approvalDecisionSchema,
  buildMessagingPayload,
  canTransitionReviewCycle,
  contentRequestDisplayStatus,
  contentResponseProblems,
  createApprovalWorkflowSchema,
  createContentRequestSchema,
  createDataLinkSchema,
  createDataQualityRuleSchema,
  createMessagingIntegrationSchema,
  createReminderRuleSchema,
  createReviewCycleSchema,
  dataLinkCheckOutcome,
  dataQualityRuleProblems,
  interpolateReminderTemplate,
  isEligibleApprover,
  isReviewEscalationDue,
  maskWebhookUrl,
  messagingWebhookUrlProblem,
  nextApprovalState,
  nextReviewState,
  openApprovalSteps,
  parseApprovalSteps,
  parseRequestedFields,
  parseReviewers,
  reminderRuleProblems,
  WORKFLOW_ENTITIES,
  WORKFLOW_ENTITY_TYPES,
  workflowFieldKind,
} from "../src/schemas";

const A = "550e8400-e29b-41d4-a716-446655440000";
const B = "550e8400-e29b-41d4-a716-446655440001";

describe("entity registry", () => {
  it("has a definition for every listed type, each with audit dates", () => {
    for (const type of WORKFLOW_ENTITY_TYPES) {
      const def = WORKFLOW_ENTITIES[type];
      expect(def.table).toMatch(/^[a-z_]+$/);
      expect(def.fields.updated_at).toBe("date");
      expect(def.fields[def.labelColumn]).toBe("text");
    }
  });

  it("knows only listed fields", () => {
    expect(workflowFieldKind("risk", "review_date")).toBe("date");
    expect(workflowFieldKind("risk", "password_hash")).toBeNull();
    // prototype keys are not fields
    expect(workflowFieldKind("risk", "constructor")).toBeNull();
  });
});

describe("approvals", () => {
  const steps = [
    { name: "Owner", approverIds: [A] },
    { name: "Board", role: "admin" as const, approverIds: [] },
  ];

  it("validates a workflow definition", () => {
    expect(
      createApprovalWorkflowSchema.safeParse({ name: "w", steps }).success,
    ).toBe(true);
    expect(
      createApprovalWorkflowSchema.safeParse({ name: "w", steps: [] }).success,
    ).toBe(false);
    expect(
      createApprovalWorkflowSchema.safeParse({
        name: "w",
        steps: [{ name: "x" }],
      }).success,
    ).toBe(false);
    expect(
      createApprovalWorkflowSchema.safeParse({
        name: "w",
        steps,
        entityType: "user",
      }).success,
    ).toBe(false);
  });

  it("drops malformed stored steps", () => {
    expect(parseApprovalSteps([...steps, { name: "" }, 3])).toHaveLength(2);
    expect(parseApprovalSteps(null)).toEqual([]);
  });

  it("decides eligibility by name or role", () => {
    const [owner, board] = parseApprovalSteps(steps);
    expect(isEligibleApprover(owner!, A, [])).toBe(true);
    expect(isEligibleApprover(owner!, B, ["admin"])).toBe(false);
    expect(isEligibleApprover(board!, B, ["admin"])).toBe(true);
  });

  it("opens one step at a time when sequential, all when parallel", () => {
    expect(openApprovalSteps("sequential", 3, 1, [0])).toEqual([1]);
    expect(openApprovalSteps("sequential", 3, 3, [0, 1, 2])).toEqual([]);
    expect(openApprovalSteps("parallel", 3, 1, [1])).toEqual([0, 2]);
  });

  it("advances, completes and rejects", () => {
    const base = { stepCount: 2, approvedSteps: [] as number[] };
    expect(
      nextApprovalState({
        ...base,
        workflowType: "sequential",
        currentStep: 0,
        stepNumber: 0,
        decision: "approved",
      }),
    ).toEqual({ status: "pending", currentStep: 1 });
    expect(
      nextApprovalState({
        ...base,
        workflowType: "sequential",
        currentStep: 1,
        stepNumber: 1,
        decision: "approved",
      }),
    ).toEqual({ status: "approved", currentStep: 2 });
    expect(
      nextApprovalState({
        ...base,
        workflowType: "parallel",
        currentStep: 0,
        approvedSteps: [1],
        stepNumber: 0,
        decision: "approved",
      }),
    ).toEqual({ status: "approved", currentStep: 2 });
    expect(
      nextApprovalState({
        ...base,
        workflowType: "parallel",
        currentStep: 0,
        stepNumber: 1,
        decision: "rejected",
      }).status,
    ).toBe("rejected");
  });

  it("needs a comment for a rejection", () => {
    expect(
      approvalDecisionSchema.safeParse({ decision: "rejected" }).success,
    ).toBe(false);
    expect(
      approvalDecisionSchema.safeParse({ decision: "rejected", comment: "no" })
        .success,
    ).toBe(true);
    expect(
      approvalDecisionSchema.safeParse({ decision: "approved" }).success,
    ).toBe(true);
  });
});

describe("review cycles", () => {
  it("refuses duplicate reviewers", () => {
    const base = { name: "c", entityType: "document", entityId: A };
    expect(
      createReviewCycleSchema.safeParse({ ...base, reviewerIds: [A, B] })
        .success,
    ).toBe(true);
    expect(
      createReviewCycleSchema.safeParse({ ...base, reviewerIds: [A, A] })
        .success,
    ).toBe(false);
  });

  it("orders stored reviewers", () => {
    expect(
      parseReviewers([{ userId: B, order: 1 }, { userId: A, order: 0 }, "x"]),
    ).toEqual([A, B]);
  });

  it("hands over, completes and rejects", () => {
    expect(nextReviewState(2, 0, "approved")).toEqual({
      status: "in_review",
      currentIndex: 1,
    });
    expect(nextReviewState(2, 1, "approved")).toEqual({
      status: "approved",
      currentIndex: 2,
    });
    expect(nextReviewState(2, 0, "rejected").status).toBe("rejected");
  });

  it("allows only listed transitions", () => {
    expect(canTransitionReviewCycle("pending", "in_review")).toBe(true);
    expect(canTransitionReviewCycle("approved", "cancelled")).toBe(false);
    expect(canTransitionReviewCycle("bogus", "cancelled")).toBe(false);
  });

  it("escalates after the period or past the due date", () => {
    const since = new Date("2026-10-01T00:00:00Z");
    expect(
      isReviewEscalationDue({
        since,
        escalationDays: 5,
        dueDate: null,
        now: new Date("2026-10-05T00:00:00Z"),
      }),
    ).toBe(false);
    expect(
      isReviewEscalationDue({
        since,
        escalationDays: 5,
        dueDate: null,
        now: new Date("2026-10-06T00:00:00Z"),
      }),
    ).toBe(true);
    expect(
      isReviewEscalationDue({
        since,
        escalationDays: 30,
        dueDate: "2026-10-02",
        now: new Date("2026-10-03T08:00:00Z"),
      }),
    ).toBe(true);
  });
});

describe("content requests", () => {
  it("derives the displayed status", () => {
    expect(
      contentRequestDisplayStatus("pending", "2026-01-01", "2026-02-01"),
    ).toBe("overdue");
    expect(contentRequestDisplayStatus("in_progress", null, "2026-02-01")).toBe(
      "open",
    );
    expect(
      contentRequestDisplayStatus("completed", "2026-01-01", "2026-02-01"),
    ).toBe("answered");
    expect(contentRequestDisplayStatus("declined", null, "2026-02-01")).toBe(
      "declined",
    );
  });

  it("checks an answer against the requested fields", () => {
    const fields = parseRequestedFields([
      { key: "a", label: "A", required: true },
      { key: "b", label: "B", required: false },
    ]);
    expect(contentResponseProblems(fields, { a: "1" })).toEqual([]);
    expect(contentResponseProblems(fields, { b: "x" })).toEqual([
      "Required field missing: a",
    ]);
    expect(contentResponseProblems(fields, { a: "1", c: "?" })).toEqual([
      "Unknown field: c",
    ]);
  });

  it("needs entity type and id together", () => {
    const base = { title: "t", requestedFrom: A };
    expect(createContentRequestSchema.safeParse(base).success).toBe(true);
    expect(
      createContentRequestSchema.safeParse({ ...base, entityType: "risk" })
        .success,
    ).toBe(false);
    expect(
      createContentRequestSchema.safeParse({
        ...base,
        entityType: "risk",
        entityId: B,
      }).success,
    ).toBe(true);
  });
});

describe("data links", () => {
  const base = {
    sourceType: "risk",
    sourceId: A,
    sourceField: "financial_impact_expected",
    targetType: "contract",
    targetId: B,
    targetField: "total_value",
  };

  it("accepts registry fields only, and same-kind fields for a mirror", () => {
    expect(
      createDataLinkSchema.safeParse({ ...base, linkType: "mirror" }).success,
    ).toBe(true);
    expect(
      createDataLinkSchema.safeParse({ ...base, sourceField: "secret" })
        .success,
    ).toBe(false);
    expect(
      createDataLinkSchema.safeParse({
        ...base,
        targetField: "title",
        linkType: "mirror",
      }).success,
    ).toBe(false);
    expect(
      createDataLinkSchema.safeParse({ ...base, targetField: "title" }).success,
    ).toBe(true);
  });

  it("reports a vanished record and diverging mirror values", () => {
    expect(
      dataLinkCheckOutcome({
        linkType: "reference",
        sourceFound: false,
        targetFound: true,
        sourceValue: null,
        targetValue: 1,
      }).status,
    ).toBe("error");
    expect(
      dataLinkCheckOutcome({
        linkType: "mirror",
        sourceFound: true,
        targetFound: true,
        sourceValue: "1",
        targetValue: "2",
      }).status,
    ).toBe("error");
    expect(
      dataLinkCheckOutcome({
        linkType: "mirror",
        sourceFound: true,
        targetFound: true,
        sourceValue: 5,
        targetValue: "5",
      }),
    ).toEqual({ status: "ok", message: null });
  });

  // [OP-478] finding.remediation_due_date is a date, task.due_date a
  // timestamptz; both are "date" fields and must mirror as the same day.
  it("compares mirrored dates as calendar days and numbers by value", () => {
    const mirror = (a: unknown, b: unknown, kind: "date" | "number") =>
      dataLinkCheckOutcome({
        linkType: "mirror",
        sourceFound: true,
        targetFound: true,
        sourceValue: a,
        targetValue: b,
        kind,
      }).status;
    expect(mirror("2026-12-31", new Date("2026-12-31T00:00:00Z"), "date")).toBe(
      "ok",
    );
    expect(mirror("2026-12-31", "2026-12-31 00:00:00+00", "date")).toBe("ok");
    expect(mirror("2026-12-31", new Date("2027-01-01T00:00:00Z"), "date")).toBe(
      "error",
    );
    expect(mirror("10.00", 10, "number")).toBe("ok");
    expect(mirror("10.50", 10, "number")).toBe("error");
  });
});

describe("data-quality rules", () => {
  it("fits the rule type to the field kind", () => {
    expect(
      dataQualityRuleProblems({
        entityType: "risk",
        fieldName: "title",
        ruleType: "range",
        configuration: { min: 1 },
      }),
    ).toHaveLength(1);
    expect(
      dataQualityRuleProblems({
        entityType: "risk",
        fieldName: "risk_score_residual",
        ruleType: "range",
        configuration: { min: 1, max: 25 },
      }),
    ).toEqual([]);
    expect(
      dataQualityRuleProblems({
        entityType: "risk",
        fieldName: "risk_score_residual",
        ruleType: "range",
        configuration: {},
      }),
    ).toHaveLength(1);
  });

  it("refuses a broken pattern", () => {
    const r = createDataQualityRuleSchema.safeParse({
      name: "x",
      entityType: "vendor",
      fieldName: "tax_id",
      ruleType: "pattern",
      configuration: { pattern: "([" },
    });
    expect(r.success).toBe(false);
  });

  it("refuses unknown configuration keys", () => {
    const r = createDataQualityRuleSchema.safeParse({
      name: "x",
      entityType: "risk",
      fieldName: "owner_id",
      ruleType: "required",
      configuration: { sql: "1=1" },
    });
    expect(r.success).toBe(false);
  });
});

describe("messaging", () => {
  it("accepts a Slack hook and refuses other hosts for Slack", () => {
    expect(
      messagingWebhookUrlProblem(
        "slack",
        "https://hooks.slack.com/services/T/B/x",
      ),
    ).toBeNull();
    expect(
      messagingWebhookUrlProblem("slack", "https://example.com/x"),
    ).not.toBeNull();
    expect(
      messagingWebhookUrlProblem("webhook", "http://127.0.0.1/x"),
    ).not.toBeNull();
  });

  it("validates the create body", () => {
    expect(
      createMessagingIntegrationSchema.safeParse({
        provider: "teams",
        name: "t",
        webhookUrl: "https://example.webhook.office.com/webhookb2/x",
        eventTypes: ["review_cycle.escalated"],
      }).success,
    ).toBe(true);
    expect(
      createMessagingIntegrationSchema.safeParse({
        provider: "teams",
        name: "t",
        webhookUrl: "https://example.webhook.office.com/x",
        eventTypes: ["everything"],
      }).success,
    ).toBe(false);
  });

  it("masks all but scheme, host and the last four characters", () => {
    expect(
      maskWebhookUrl("https://hooks.slack.com/services/T/B/secretABCD"),
    ).toBe("https://hooks.slack.com/…ABCD");
    expect(maskWebhookUrl("not a url")).toBe("…");
  });

  it("builds the provider payloads", () => {
    const msg = { title: "T", text: "body", event: "reminder.triggered" };
    expect(JSON.parse(buildMessagingPayload("slack", msg))).toEqual({
      text: "*T*\nbody",
    });
    expect(JSON.parse(buildMessagingPayload("teams", msg))).toMatchObject({
      "@type": "MessageCard",
      title: "T",
    });
    expect(JSON.parse(buildMessagingPayload("webhook", msg))).toMatchObject({
      event: "reminder.triggered",
      title: "T",
    });
  });
});

describe("reminder rules", () => {
  it("needs a date field and an owner for owner channels", () => {
    expect(
      reminderRuleProblems({
        entityType: "risk",
        conditionType: "days_before_due",
        conditionField: "review_date",
        channel: "email",
      }),
    ).toEqual([]);
    expect(
      reminderRuleProblems({
        entityType: "risk",
        conditionType: "days_before_due",
        conditionField: "title",
        channel: "in_app",
      }),
    ).toHaveLength(1);
    expect(
      reminderRuleProblems({
        entityType: "asset",
        conditionType: "days_overdue",
        conditionField: "latest_audit_date",
        channel: "in_app",
      }),
    ).toHaveLength(1);
    expect(
      reminderRuleProblems({
        entityType: "asset",
        conditionType: "days_overdue",
        conditionField: "latest_audit_date",
        channel: "teams",
      }),
    ).toEqual([]);
  });

  it("validates the create body", () => {
    expect(
      createReminderRuleSchema.safeParse({
        name: "r",
        entityType: "task",
        conditionType: "days_overdue",
        conditionField: "due_date",
        conditionValue: 400,
      }).success,
    ).toBe(false);
  });

  it("fills the template placeholders", () => {
    expect(
      interpolateReminderTemplate(
        "{ruleName}: {entityName} on {date} ({days}) {other}",
        {
          ruleName: "R",
          entityName: "E",
          date: "2026-10-01",
          days: "3",
        },
      ),
    ).toBe("R: E on 2026-10-01 (3) {other}");
  });
});
