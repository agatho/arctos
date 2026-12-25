// @vitest-environment jsdom
//
// [OP-531] The change request list: "Create request" opens a dialog that
// posts to POST /api/v1/eam/change-requests (admin) and opens the new
// request; a failed list load shows an error instead of an empty list.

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
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => "de" };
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

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/eam/change-requests",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let listStatus = 200;
let postStatus = 201;

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST") {
      return postStatus === 201
        ? json({ data: { id: "acr-9" } }, 201)
        : json({ title: "Validation failed", status: postStatus }, postStatus);
    }
    if (url.endsWith("/api/v1/eam/change-requests")) {
      return listStatus === 200
        ? json({ data: [] })
        : json({ title: "failed", status: listStatus }, listStatus);
    }
    if (url.startsWith("/api/v1/eam/elements")) {
      return json({
        data: [
          { id: "11111111-1111-4111-8111-111111111111", name: "Order system" },
          { id: "22222222-2222-4222-8222-222222222222", name: "Warehouse" },
        ],
      });
    }
    return json({ data: [] });
  },
);

async function renderList() {
  const { default: Page } =
    await import("@/app/(dashboard)/eam/change-requests/page");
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
  session.role = "admin";
  listStatus = 200;
  postStatus = 201;
});
afterEach(cleanup);

const CREATE = "eam.changeRequests.createRequest";

describe("change request list", () => {
  it("shows an error when the list cannot be loaded", async () => {
    listStatus = 500;
    await renderList();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("eam.changeRequests.empty")).toBeNull();
  });

  it("shows the empty state after a successful empty load", async () => {
    await renderList();
    expect(await screen.findByText("eam.changeRequests.empty")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("creates a request and opens it", async () => {
    await renderList();
    fireEvent.click(await screen.findByText(CREATE));
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.createForm.titleField"),
      { target: { value: "Retire the order system" } },
    );
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.detail.description"),
      { target: { value: "Replace it with the new platform" } },
    );
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.detail.changeType"),
      { target: { value: "remove_element" } },
    );
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.createForm.risk"),
      { target: { value: "high" } },
    );
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.detail.costEstimate"),
      { target: { value: "12000" } },
    );
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.detail.deadline"),
      { target: { value: "2027-03-31" } },
    );
    fireEvent.click(await screen.findByLabelText("Order system"));
    fireEvent.click(screen.getByText("eam.changeRequests.createForm.submit"));

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/eam/change-requests/acr-9"),
    );
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(String(post?.[0])).toBe("/api/v1/eam/change-requests");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      title: "Retire the order system",
      description: "Replace it with the new platform",
      changeType: "remove_element",
      riskAssessment: "high",
      affectedElementIds: ["11111111-1111-4111-8111-111111111111"],
      costEstimate: 12000,
      implementationDeadline: "2027-03-31",
    });
  });

  it("keeps the dialog open and reports a refused post", async () => {
    postStatus = 422;
    await renderList();
    fireEvent.click(await screen.findByText(CREATE));
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.createForm.titleField"),
      { target: { value: "Retire" } },
    );
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.detail.description"),
      { target: { value: "Replace" } },
    );
    fireEvent.change(
      screen.getByLabelText("eam.changeRequests.detail.changeType"),
      { target: { value: "migration" } },
    );
    fireEvent.click(screen.getByText("eam.changeRequests.createForm.submit"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("does not submit without the required fields", async () => {
    await renderList();
    fireEvent.click(await screen.findByText(CREATE));
    const submit = screen
      .getByText("eam.changeRequests.createForm.submit")
      .closest("button")!;
    expect(submit.disabled).toBe(true);
  });

  it.each(["risk_manager", "auditor", "viewer"])(
    "is not offered to the %s",
    async (role) => {
      session.role = role;
      await renderList();
      await screen.findByText("eam.changeRequests.empty");
      expect(screen.queryByText(CREATE)).toBeNull();
    },
  );
});
