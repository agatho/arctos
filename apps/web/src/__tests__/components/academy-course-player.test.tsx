// @vitest-environment jsdom
//
// The course player is the only caller of the progress and quiz routes. It
// reports a lesson as worked through, hands in quiz answers, and shows what
// the server decided -- it never computes progress or a pass itself.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => false;
    return t;
  };
  return { useTranslations: make, useLocale: () => "en" };
});

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { id: "user-1" } } }),
}));

import { CoursePlayer } from "@/components/academy/course-player";

const TEXT = {
  id: "10000000-0000-4000-8000-000000000001",
  title: "Why it matters",
  lessonType: "text",
  durationMinutes: 10,
  sortOrder: 0,
  isActive: true,
  contentJson: { text: "Most incidents start with a person." },
  quizQuestionsJson: [],
};
const QUIZ = {
  id: "10000000-0000-4000-8000-000000000002",
  title: "Final test",
  lessonType: "quiz",
  durationMinutes: 10,
  sortOrder: 1,
  isActive: true,
  contentJson: {},
  quizQuestionsJson: [
    { question: "First step?", options: ["Reboot", "Call the service desk"] },
  ],
};
const RETIRED = { ...TEXT, id: "retired", title: "Retired", isActive: false };

interface Row {
  id: string;
  status: string;
  progressPct: number;
  completedLessons: string[];
}

const state = vi.hoisted(() => ({
  enrollment: null as Row | null,
  quizPasses: true,
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "PATCH") {
      const { lessonId } = JSON.parse(String(init.body));
      if (state.enrollment) {
        state.enrollment = {
          ...state.enrollment,
          status: "in_progress",
          progressPct: 50,
          completedLessons: [...state.enrollment.completedLessons, lessonId],
        };
      }
      return json({ data: state.enrollment });
    }
    if (init?.method === "POST") {
      const { lessonId } = JSON.parse(String(init.body));
      if (state.quizPasses && state.enrollment) {
        state.enrollment = {
          ...state.enrollment,
          status: "completed",
          progressPct: 100,
          completedLessons: [...state.enrollment.completedLessons, lessonId],
        };
      }
      return json(
        {
          data: {
            scorePct: state.quizPasses ? 100 : 0,
            passed: state.quizPasses,
          },
        },
        201,
      );
    }
    if (url.includes("/api/v1/academy/enrollments"))
      return json({ data: state.enrollment ? [state.enrollment] : [] });
    return json({ error: "unexpected" }, 500);
  },
);

const call = (method: string) =>
  fetchMock.mock.calls.find(([, init]) => init?.method === method);

function renderPlayer() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CoursePlayer
        courseId="course-1"
        passingScorePct={80}
        lessons={[TEXT, QUIZ, RETIRED]}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.enrollment = {
    id: "enrol-1",
    status: "assigned",
    progressPct: 0,
    completedLessons: [],
  };
  state.quizPasses = true;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CoursePlayer", () => {
  it("asks for the signed-in user's own enrolment and hides retired lessons", async () => {
    renderPlayer();
    await screen.findByText("academy.player.myProgress");
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "courseId=course-1&userId=user-1",
    );
    expect(screen.queryByText("Retired")).toBeNull();
  });

  it("reports a text lesson as worked through, without a percentage", async () => {
    renderPlayer();
    await screen.findByText("academy.player.myProgress");
    fireEvent.click(screen.getByText("Why it matters"));
    expect(
      screen.getByText("Most incidents start with a person."),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("academy.player.markDone"));

    await waitFor(() => expect(call("PATCH")).toBeTruthy());
    const [url, init] = call("PATCH")!;
    expect(String(url)).toBe("/api/v1/academy/enrollments/enrol-1/progress");
    expect(JSON.parse(String(init?.body))).toEqual({ lessonId: TEXT.id });
    await waitFor(() =>
      expect(screen.queryByText("academy.player.markDone")).toBeNull(),
    );
  });

  it("hands in the quiz answers and shows completion once the server says so", async () => {
    renderPlayer();
    await screen.findByText("academy.player.myProgress");
    fireEvent.click(screen.getByText("Final test"));
    const submit = screen.getByText("academy.player.submitQuiz");
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Call the service desk"));
    fireEvent.click(submit);

    await waitFor(() => expect(call("POST")).toBeTruthy());
    expect(JSON.parse(String(call("POST")![1]?.body))).toEqual({
      enrollmentId: "enrol-1",
      lessonId: QUIZ.id,
      answersJson: [{ questionIndex: 0, selectedIndex: 1 }],
    });
    await screen.findByText("academy.player.completed");
    expect(screen.getByText("academy.player.toCertificates")).toBeTruthy();
  });

  it("shows a failed attempt with the pass mark and lets the learner retry", async () => {
    state.quizPasses = false;
    renderPlayer();
    await screen.findByText("academy.player.myProgress");
    fireEvent.click(screen.getByText("Final test"));
    fireEvent.click(screen.getByLabelText("Reboot"));
    fireEvent.click(screen.getByText("academy.player.submitQuiz"));

    await screen.findByText(
      'academy.player.quizFailed({"score":0,"required":80})',
    );
    fireEvent.click(screen.getByText("academy.player.retry"));
    expect(screen.getByText("academy.player.submitQuiz")).toBeTruthy();
  });

  it("offers nothing to record without an enrolment", async () => {
    state.enrollment = null;
    renderPlayer();
    await screen.findByText("academy.player.notEnrolled");
    fireEvent.click(screen.getByText("Why it matters"));
    expect(screen.queryByText("academy.player.markDone")).toBeNull();
    fireEvent.click(screen.getByText("Final test"));
    expect(screen.queryByText("academy.player.submitQuiz")).toBeNull();
  });
});
