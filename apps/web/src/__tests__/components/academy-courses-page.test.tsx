// @vitest-environment jsdom
//
// [OP-520] /academy/courses had no page although the academy dashboard links
// to it. The course list renders GET /academy/courses, links each course to
// its detail page, shows an error state on a failed load, and offers
// "New course" (POST, admin only) to admins alone.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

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

const session = vi.hoisted(() => ({ role: "admin" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: session.role }],
      },
    },
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/academy/courses",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const COURSE = {
  id: "c0000000-0000-4000-8000-000000000001",
  courseType: "phishing",
  title: "Recognising phishing mail",
  description: "Spot and report suspicious messages",
  durationMinutes: 25,
  passingScorePct: 75,
  isMandatory: true,
  isActive: true,
  language: "en",
};

const state = vi.hoisted(() => ({ listStatus: 200 }));

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") return json({ data: COURSE }, 201);
    if (state.listStatus !== 200)
      return json({ error: "boom" }, state.listStatus);
    return json(
      {
        data: [COURSE],
        pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
      },
      200,
    );
  },
);

const postBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/academy/courses/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const change = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "admin";
  state.listStatus = 200;
});
afterEach(cleanup);

describe("academy course list", () => {
  it("renders the courses and links each to its detail page", async () => {
    await renderPage();
    const title = await screen.findByText("Recognising phishing mail");
    expect(title.closest("a")?.getAttribute("href")).toBe(
      `/academy/courses/${COURSE.id}`,
    );
    expect(screen.getByText("academy.mandatory")).toBeTruthy();
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "/api/v1/academy/courses?page=1&limit=50",
    );
  });

  it("passes the course-type filter to the API", async () => {
    await renderPage();
    await screen.findByText("Recognising phishing mail");
    change(/^academy\.courses\.typeFilter$/, "gdpr");
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes("courseType=gdpr"),
        ),
      ).toBe(true),
    );
  });

  it("shows an error state, not an empty list, when the load fails", async () => {
    state.listStatus = 500;
    await renderPage();
    expect(
      (await screen.findAllByText("academy.courses.loadFailed")).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("academy.courses.empty")).toBeNull();
  });

  it("creates a course with the fields of the schema", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("academy.courses.create"));

    change(/^academy\.courseForm\.courseTitle$/, " Clean desk policy ");
    change(/^academy\.courseForm\.courseType/, "info_security");
    change(/^academy\.courseForm\.description$/, "Why paper matters");
    change(/^academy\.courseForm\.durationMinutes$/, "15");
    change(/^academy\.courseForm\.passingScorePct$/, "90");
    change(/^academy\.courseForm\.validityDays$/, "365");
    change(/^academy\.courseForm\.language/, "en");
    fireEvent.click(
      screen.getByLabelText(/^academy\.courseForm\.isMandatory$/),
    );
    fireEvent.click(screen.getByText("academy.courseForm.create"));

    await waitFor(() =>
      expect(postBody()).toEqual({
        title: "Clean desk policy",
        courseType: "info_security",
        description: "Why paper matters",
        durationMinutes: 15,
        passingScorePct: 90,
        isMandatory: true,
        validityDays: 365,
        language: "en",
      }),
    );
  });

  it("keeps create disabled until title and type are set", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("academy.courses.create"));
    change(/^academy\.courseForm\.courseTitle$/, "Untyped course");
    const create = screen
      .getByText("academy.courseForm.create")
      .closest("button") as HTMLButtonElement;
    expect(create.disabled).toBe(true);
  });

  it("does not offer course creation to a role the route does not admit", async () => {
    session.role = "risk_manager";
    await renderPage();
    await screen.findByText("Recognising phishing mail");
    expect(screen.queryByText("academy.courses.create")).toBeNull();
  });
});
