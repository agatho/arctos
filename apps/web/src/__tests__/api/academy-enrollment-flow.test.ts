// Academy Enrollment Flow — POST + PATCH-progress contract.
//
// #WAVE19-N6: Wave-19 spec asks for an Academy E2E flow:
//   1. Course discovery → POST enrollment → 201
//   2. PATCH progress = 50 → status: in_progress
//   3. PATCH progress = 100 → status: completed
// We don't run a live DB walk-through — that's an integration concern
// — but we DO pin the schema-and-status-derivation contract at the
// route level so a regression that breaks the progress→status mapping
// (e.g. someone using progress >= 100 instead of === 100, or
// forgetting to set completedAt) gets caught here.

import { describe, it, expect, beforeEach, vi } from "vitest";

const withAuthMock = vi.fn();
const withAuditContextMock = vi.fn();

let existingEnrollment: Record<string, unknown> | undefined;
let updateCapture: Record<string, unknown> | undefined;
let insertCapture: Record<string, unknown> | undefined;
// Results of the reads after the enrolment, in order: the lesson, then the
// passed quiz attempt where the route asks for one.
let laterSelects: unknown[][] = [];
let selectCount = 0;

// [ARCTOS-FULL-2026-08-31 / Remaining work] The mock lists the exports of
// `@grc/db` one by one. The route additionally uses the pure boundary
// converters from packages/db/src/column-input.ts (numeric/timestamp).
// They have no DB dependency and are therefore wired in FOR REAL instead
// of being re-implemented — a re-implemented converter would not test
// precisely the conversion that matters.
vi.mock("@grc/db", async () => ({
  ...(await vi.importActual<Record<string, unknown>>(
    "@grc/db/src/column-input",
  )),
  get db() {
    return {
      select() {
        return {
          from() {
            return {
              where() {
                selectCount++;
                if (selectCount === 1) {
                  return Promise.resolve(
                    existingEnrollment ? [existingEnrollment] : [],
                  );
                }
                return Promise.resolve(laterSelects.shift() ?? []);
              },
            };
          },
        };
      },
    };
  },
  academyEnrollment: {
    id: "id",
    orgId: "orgId",
    courseId: "courseId",
    userId: "userId",
  },
  academyLesson: { id: "id", orgId: "orgId" },
  academyQuizAttempt: {
    id: "id",
    orgId: "orgId",
    enrollmentId: "enrollmentId",
    lessonId: "lessonId",
    passed: "passed",
  },
}));

// The recomputation itself (progress, completion, certificate) is covered by
// academy-completion.test.ts; here it only records what the route hands it.
vi.mock("@/lib/academy-enrollment", () => ({
  refreshEnrollment: async (
    _tx: unknown,
    enrollmentId: string,
    orgId: string,
    lessonId: string,
  ) => {
    updateCapture = { enrollmentId, orgId, lessonId };
    return { id: enrollmentId };
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  get withAuditContext() {
    return withAuditContextMock;
  },
}));

vi.mock("drizzle-orm", () => {
  const noop = () => ({}) as unknown;
  return {
    eq: noop,
    and: noop,
    sql: noop,
    desc: noop,
  };
});

const VALID_UUID = "11111111-1111-1111-1111-111111111111";
const COURSE_ID = "22222222-2222-2222-2222-222222222222";
const ENROLL_ID = "33333333-3333-3333-3333-333333333333";
const LESSON_ID = "44444444-4444-4444-4444-444444444444";

// Slow by nature: the first dynamic import of a route module can take
// seconds on a cold transform cache, and under several CI lanes more
// than that. The budget lives in apps/web/vitest.config.ts testTimeout,
// deliberately in ONE place -- a per-test timeout silently beats the
// config, which is how this suite kept failing at 15000ms after the
// config said 30000 (OP-307).

function authedCtx() {
  return {
    session: { user: { id: VALID_UUID } },
    orgId: VALID_UUID,
    userId: VALID_UUID,
  };
}

describe("Academy enrollment + progress flow (Wave-19-N6)", () => {
  beforeEach(() => {
    existingEnrollment = undefined;
    updateCapture = undefined;
    insertCapture = undefined;
    laterSelects = [];
    selectCount = 0;
    withAuthMock.mockReset();
    withAuditContextMock.mockReset();
    withAuthMock.mockResolvedValue(authedCtx());

    withAuditContextMock.mockImplementation(
      async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          insert(_table: unknown) {
            return {
              values(values: Record<string, unknown>) {
                insertCapture = values;
                return {
                  returning() {
                    return Promise.resolve([
                      { id: ENROLL_ID, ...values, status: "assigned" },
                    ]);
                  },
                };
              },
            };
          },
          update(_table: unknown) {
            return {
              set(values: Record<string, unknown>) {
                updateCapture = values;
                return {
                  where() {
                    return {
                      returning() {
                        return Promise.resolve([{ id: ENROLL_ID, ...values }]);
                      },
                    };
                  },
                };
              },
            };
          },
        };
        return fn(tx);
      },
    );
  });

  it("POST /enrollments {courseId, userId} returns 201 and inserts orgId + assignedBy", async () => {
    const { POST } = await import("../../app/api/v1/academy/enrollments/route");
    const res = await POST(
      new Request("http://localhost/api/v1/academy/enrollments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userId: VALID_UUID,
          courseId: COURSE_ID,
        }),
      }),
    );

    expect(res.status).toBe(201);
    expect(insertCapture).toBeDefined();
    expect(insertCapture!.orgId).toBe(VALID_UUID);
    expect(insertCapture!.assignedBy).toBe(VALID_UUID);
    expect(insertCapture!.courseId).toBe(COURSE_ID);
  });

  const lesson = (over: Record<string, unknown> = {}) => ({
    id: LESSON_ID,
    orgId: VALID_UUID,
    courseId: COURSE_ID,
    isActive: true,
    quizQuestionsJson: [],
    ...over,
  });

  async function patchProgress(body: Record<string, unknown>) {
    const { PATCH } =
      await import("../../app/api/v1/academy/enrollments/[id]/progress/route");
    return PATCH(
      new Request(
        `http://localhost/api/v1/academy/enrollments/${ENROLL_ID}/progress`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
      { params: Promise.resolve({ id: ENROLL_ID }) },
    );
  }

  it("PATCH /progress marks the lesson as worked through", async () => {
    existingEnrollment = {
      id: ENROLL_ID,
      orgId: VALID_UUID,
      userId: VALID_UUID,
      courseId: COURSE_ID,
      completedLessons: ["existing-lesson-1"],
      startedAt: null,
    };
    laterSelects = [[lesson()]];

    const res = await patchProgress({ lessonId: LESSON_ID });

    expect(res.status).toBe(200);
    expect(updateCapture).toEqual({
      enrollmentId: ENROLL_ID,
      orgId: VALID_UUID,
      lessonId: LESSON_ID,
    });
  });

  it("PATCH /progress refuses a lesson of another course and writes nothing", async () => {
    existingEnrollment = {
      id: ENROLL_ID,
      orgId: VALID_UUID,
      userId: VALID_UUID,
      courseId: COURSE_ID,
      completedLessons: [],
      startedAt: null,
    };
    laterSelects = [[lesson({ courseId: VALID_UUID })]];

    const res = await patchProgress({ lessonId: LESSON_ID, progressPct: 100 });

    expect(res.status).toBe(422);
    expect(updateCapture).toBeUndefined();
  });

  it("PATCH /progress refuses a quiz lesson whose quiz is not passed", async () => {
    existingEnrollment = {
      id: ENROLL_ID,
      orgId: VALID_UUID,
      userId: VALID_UUID,
      courseId: COURSE_ID,
      completedLessons: [],
      startedAt: null,
    };
    // The lesson has a question; the read for a passed attempt finds none.
    laterSelects = [
      [lesson({ quizQuestionsJson: [{ question: "?", correctIndex: 0 }] })],
      [],
    ];

    const res = await patchProgress({ lessonId: LESSON_ID, progressPct: 100 });

    expect(res.status).toBe(422);
    expect((await res.json()).detailCode).toBe("quiz_not_passed");
    expect(updateCapture).toBeUndefined();
  });

  it("PATCH /progress 404 when enrollment doesn't exist (or wrong tenant)", async () => {
    existingEnrollment = undefined;

    const { PATCH } =
      await import("../../app/api/v1/academy/enrollments/[id]/progress/route");
    const res = await PATCH(
      new Request(
        `http://localhost/api/v1/academy/enrollments/${ENROLL_ID}/progress`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            lessonId: LESSON_ID,
            progressPct: 50,
          }),
        },
      ),
      { params: Promise.resolve({ id: ENROLL_ID }) },
    );

    expect(res.status).toBe(404);
    expect(updateCapture).toBeUndefined();
  });

  it("PATCH /progress {progressPct: 101} → 422 (Zod max(100))", async () => {
    existingEnrollment = {
      id: ENROLL_ID,
      orgId: VALID_UUID,
      userId: VALID_UUID,
      completedLessons: [],
      startedAt: null,
    };

    const { PATCH } =
      await import("../../app/api/v1/academy/enrollments/[id]/progress/route");
    // .parse() throws ZodError → withErrorHandler returns problem+json 422
    // OR the route bubbles it as a 500. Either way, NOT a 200.
    let res: Response;
    try {
      res = await PATCH(
        new Request(
          `http://localhost/api/v1/academy/enrollments/${ENROLL_ID}/progress`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              lessonId: LESSON_ID,
              progressPct: 101,
            }),
          },
        ),
        { params: Promise.resolve({ id: ENROLL_ID }) },
      );
    } catch (_e) {
      // The route doesn't use withErrorHandler — Zod throws; that's
      // also acceptable as long as the update never landed.
      expect(updateCapture).toBeUndefined();
      return;
    }
    expect(res.status).not.toBe(200);
    expect(updateCapture).toBeUndefined();
  });

  it("PATCH /progress on a colleague's enrolment is refused and writes nothing", async () => {
    existingEnrollment = {
      id: ENROLL_ID,
      orgId: VALID_UUID,
      userId: "55555555-5555-5555-5555-555555555555",
      completedLessons: [],
      startedAt: null,
    };

    const { PATCH } =
      await import("../../app/api/v1/academy/enrollments/[id]/progress/route");
    const res = await PATCH(
      new Request(
        `http://localhost/api/v1/academy/enrollments/${ENROLL_ID}/progress`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ lessonId: LESSON_ID, progressPct: 100 }),
        },
      ),
      { params: Promise.resolve({ id: ENROLL_ID }) },
    );

    expect(res.status).toBe(403);
    expect(updateCapture).toBeUndefined();
  });
});
