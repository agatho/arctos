// @vitest-environment jsdom
//
// [OP-519] The SoA page offered its writes to every role and read none of
// their responses: a refused or failed save closed the edit panel as if it
// had worked, and an exclusion could be saved without its reason.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next-intl", () => ({
  useTranslations:
    (ns?: string) => (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    },
  useLocale: () => "en",
}));

const session = vi.hoisted(() => ({ role: "viewer" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        id: "user-1",
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: session.role }],
      },
    },
  }),
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), toast) }));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));
vi.mock("@/components/isms/ai-explain-gap-dialog", () => ({
  AiExplainGapDialog: () => null,
}));

import SoaPage from "@/app/(dashboard)/isms/soa/page";

const ROW = {
  id: "soa-1",
  catalogEntryId: "ce-1",
  applicability: "applicable",
  implementation: "implemented",
  catalogCode: "A.8.13",
  catalogTitleEn: "Information backup",
};

let putStatus = 200;
const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PUT") {
      return putStatus === 200
        ? new Response(JSON.stringify({ data: ROW }), { status: 200 })
        : new Response(JSON.stringify({ error: "Forbidden" }), {
            status: putStatus,
          });
    }
    void input;
    return new Response(
      JSON.stringify({ data: [ROW], pagination: { totalPages: 1 } }),
      { status: 200 },
    );
  },
);

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <SoaPage />
    </QueryClientProvider>,
  );
}

const editHeading = "ismsAssessment.soa.editEntry";
const saveName = "ismsAssessment.actions.save";

beforeEach(() => {
  session.role = "viewer";
  putStatus = 200;
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  toast.success.mockClear();
  toast.error.mockClear();
});
afterEach(cleanup);

describe("SoA page writes", () => {
  it("offers no writes to a reader", async () => {
    renderPage();
    fireEvent.click(await screen.findByText("Information backup"));
    expect(screen.queryByText(editHeading)).toBeNull();
    expect(screen.queryByText("ismsAssessment.soa.generate")).toBeNull();
    expect(screen.queryByText("ismsAssessment.soa.populateAnnexA")).toBeNull();
  });

  it("keeps the panel open and reports a refused save", async () => {
    session.role = "control_owner";
    putStatus = 403;
    renderPage();
    fireEvent.click(await screen.findByText("Information backup"));
    expect(screen.getByText(editHeading)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: saveName }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByText(editHeading)).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("requires the reason of an exclusion before saving", async () => {
    session.role = "control_owner";
    renderPage();
    fireEvent.click(await screen.findByText("Information backup"));
    const [applicability] = screen.getAllByRole("combobox");
    fireEvent.change(applicability!, { target: { value: "not_applicable" } });
    const save = screen.getByRole("button", { name: saveName });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText("ismsAssessment.soa.justificationRequired"),
    ).toBeTruthy();

    fireEvent.change(
      screen.getByLabelText(/ismsAssessment.soa.justification/),
      {
        target: { value: "No backups in scope." },
      },
    );
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({
      applicability: "not_applicable",
      applicabilityJustification: "No backups in scope.",
    });
    await waitFor(() => expect(screen.queryByText(editHeading)).toBeNull());
  });
});
