// @vitest-environment jsdom
//
// [OP-519] "Report breach" led to /dpms/breaches/new, which no page serves.
// It now opens a dialog that posts to POST /dpms/breaches and opens the new
// breach; the button is shown only to the roles the route admits.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => "de" };
});

const session = vi.hoisted(() => ({ role: "dpo" }));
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

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

let postStatus = 201;
const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response(
          JSON.stringify(
            postStatus === 201 ? { data: { id: "breach-9" } } : { error: "x" },
          ),
          { status: postStatus },
        )
      : new Response(JSON.stringify({ data: [] }), { status: 200 }),
);

async function renderList() {
  const { default: Page } =
    await import("@/app/(dashboard)/dpms/breaches/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  push.mockClear();
  session.role = "dpo";
  postStatus = 201;
});
afterEach(cleanup);

describe("report a data breach", () => {
  it("posts the breach and opens it", async () => {
    await renderList();
    fireEvent.click(screen.getByText("dpms.breaches.create"));
    fireEvent.change(screen.getByLabelText("dpms.breaches.titleField"), {
      target: { value: "Misdirected payroll e-mail" },
    });
    fireEvent.change(screen.getByLabelText("dpms.breaches.severity"), {
      target: { value: "high" },
    });
    fireEvent.change(screen.getByLabelText("dpms.breaches.estimatedRecords"), {
      target: { value: "42" },
    });
    fireEvent.click(screen.getByText("dpms.breaches.createForm.submit"));

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/dpms/breaches/breach-9"),
    );
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(String(post?.[0])).toBe("/api/v1/dpms/breaches");
    const body = JSON.parse(String(post?.[1]?.body));
    expect(body).toMatchObject({
      title: "Misdirected payroll e-mail",
      severity: "high",
      estimatedRecordsAffected: 42,
      isDpaNotificationRequired: true,
      isIndividualNotificationRequired: false,
    });
    expect(Number.isNaN(Date.parse(body.detectedAt))).toBe(false);
  });

  it("keeps the dialog open and reports a refused post", async () => {
    postStatus = 422;
    await renderList();
    fireEvent.click(screen.getByText("dpms.breaches.create"));
    fireEvent.change(screen.getByLabelText("dpms.breaches.titleField"), {
      target: { value: "Lost laptop" },
    });
    fireEvent.click(screen.getByText("dpms.breaches.createForm.submit"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("is not offered to roles the route does not admit", async () => {
    session.role = "risk_manager";
    await renderList();
    expect(screen.queryByText("dpms.breaches.create")).toBeNull();
  });
});
