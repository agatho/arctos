// @vitest-environment jsdom
//
// [OP-520] The change request list linked to /eam/change-requests/:id, which
// did not exist. The detail page offers submit, vote and decide by status,
// to admin only (the role all three routes admit). [OP-522] It reads the
// record and its votes from GET /api/v1/eam/change-requests/:id.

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

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "acr-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/eam/change-requests/acr-1",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const baseAcr = {
  id: "acr-1",
  orgId: "org-1",
  title: "Retire the legacy order system",
  description: "Replace the order system with the new platform",
  justification: "End of vendor support",
  changeType: "remove_element",
  affectedElementIds: ["el-1", "el-2"],
  riskAssessment: "high",
  costEstimate: "12000.00",
  status: "draft",
  implementationDeadline: "2027-03-31",
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const VOTES = [
  {
    id: "v-1",
    userId: "u-1",
    voterName: "Dana Board",
    vote: "approve",
    comment: "Low migration risk",
    votedAt: "2026-10-03T09:00:00.000Z",
  },
  {
    id: "v-2",
    userId: "u-2",
    voterName: null,
    vote: "defer",
    comment: null,
    votedAt: "2026-10-04T09:00:00.000Z",
  },
];

let acr: Record<string, unknown> = baseAcr;
let votes: unknown[] = [];
let listStatus = 200;
let postStatus = 200;

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!init?.method || init.method === "GET") {
      if (url.endsWith("/api/v1/eam/change-requests/acr-1")) {
        if (listStatus !== 200) return json({ error: "failed" }, listStatus);
        return acr.id === "acr-1"
          ? json({ data: { ...acr, votes } })
          : json({ error: "Change request not found" }, 404);
      }
      return json({ data: [] });
    }
    return postStatus === 200
      ? json({ data: {} })
      : json({ error: "Cannot submit from status" }, postStatus);
  },
);

const postCall = (suffix: string) =>
  fetchMock.mock.calls.find(
    ([u, init]) => String(u).endsWith(suffix) && init?.method === "POST",
  );

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "admin";
  acr = baseAcr;
  votes = [];
  listStatus = 200;
  postStatus = 200;
});
afterEach(cleanup);

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/eam/change-requests/[id]/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

describe("EAM change request detail page", () => {
  it("loads the single record, not the list", async () => {
    await renderPage();
    await screen.findByText("Retire the legacy order system");
    expect(
      fetchMock.mock.calls.some(([u]) =>
        String(u).endsWith("/api/v1/eam/change-requests"),
      ),
    ).toBe(false);
    expect(screen.getByText("eam.changeRequests.detail.noVotes")).toBeTruthy();
  });

  it("lists the votes with voter, vote, comment and date", async () => {
    session.role = "viewer";
    acr = { ...baseAcr, status: "under_review" };
    votes = VOTES;
    await renderPage();
    expect(await screen.findByText("Dana Board")).toBeTruthy();
    expect(screen.getByText("Low migration risk")).toBeTruthy();
    expect(
      screen.getByText("eam.changeRequests.detail.voteValues.approve"),
    ).toBeTruthy();
    expect(
      screen.getByText("eam.changeRequests.detail.unknownVoter"),
    ).toBeTruthy();
  });

  it("shows the request", async () => {
    await renderPage();
    expect(
      await screen.findByText("Retire the legacy order system"),
    ).toBeTruthy();
    expect(screen.getByText("enums.status.draft")).toBeTruthy();
    expect(screen.getByText("enums.riskLevel.high")).toBeTruthy();
    expect(
      screen.getByText("eam.values.changeType.remove_element"),
    ).toBeTruthy();
    expect(screen.getByText("End of vendor support")).toBeTruthy();
  });

  it("shows an error state when the list cannot be loaded", async () => {
    listStatus = 500;
    await renderPage();
    expect(
      await screen.findByText("eam.changeRequests.detail.loadFailed"),
    ).toBeTruthy();
  });

  it("says so when the request does not exist", async () => {
    acr = { ...baseAcr, id: "acr-unrelated" };
    await renderPage();
    expect(
      await screen.findByText("eam.changeRequests.detail.notFound"),
    ).toBeTruthy();
  });

  it("submits a draft without a body and offers no vote or decision", async () => {
    await renderPage();
    await screen.findByText("Retire the legacy order system");
    expect(
      screen.queryByRole("button", {
        name: "eam.changeRequests.detail.castVote",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "eam.changeRequests.detail.recordDecision",
      }),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "eam.changeRequests.submit" }),
    );
    await waitFor(() =>
      expect(postCall("/api/v1/eam/change-requests/acr-1/submit")).toBeTruthy(),
    );
    expect(
      postCall("/api/v1/eam/change-requests/acr-1/submit")?.[1]?.body,
    ).toBeUndefined();
  });

  it("shows a translated error when submitting fails", async () => {
    postStatus = 409;
    await renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "eam.changeRequests.submit" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("Cannot submit");
  });

  it("casts a vote on a submitted request", async () => {
    acr = { ...baseAcr, status: "submitted" };
    await renderPage();
    await screen.findByText("Retire the legacy order system");
    expect(
      screen.queryByRole("button", { name: "eam.changeRequests.submit" }),
    ).toBeNull();
    const cast = screen.getByRole("button", {
      name: "eam.changeRequests.detail.castVote",
    }) as HTMLButtonElement;
    expect(cast.disabled).toBe(true);
    fireEvent.change(
      screen.getByLabelText(/eam\.changeRequests\.detail\.voteLabel/),
      { target: { value: "approve" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^eam\.changeRequests\.detail\.voteComment$/),
      { target: { value: " Looks sound " } },
    );
    fireEvent.click(cast);
    await waitFor(() =>
      expect(
        JSON.parse(
          String(postCall("/api/v1/eam/change-requests/acr-1/vote")?.[1]?.body),
        ),
      ).toEqual({ vote: "approve", comment: "Looks sound" }),
    );
    expect(
      await screen.findByText("eam.changeRequests.detail.voteRecorded"),
    ).toBeTruthy();
  });

  it("records a decision with rationale and conditions", async () => {
    acr = { ...baseAcr, status: "under_review" };
    await renderPage();
    await screen.findByText("Retire the legacy order system");
    const record = screen.getByRole("button", {
      name: "eam.changeRequests.detail.recordDecision",
    }) as HTMLButtonElement;
    fireEvent.change(
      screen.getByLabelText(/eam\.changeRequests\.detail\.decisionLabel/),
      { target: { value: "approved" } },
    );
    expect(record.disabled).toBe(true);
    fireEvent.change(
      screen.getByLabelText(/^eam\.changeRequests\.detail\.rationale$/),
      { target: { value: "Supported by the board" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^eam\.changeRequests\.detail\.conditionsInput$/),
      { target: { value: "Migrate the archive first" } },
    );
    fireEvent.click(record);
    await waitFor(() =>
      expect(
        JSON.parse(
          String(
            postCall("/api/v1/eam/change-requests/acr-1/decide")?.[1]?.body,
          ),
        ),
      ).toEqual({
        status: "approved",
        rationale: "Supported by the board",
        conditions: "Migrate the archive first",
      }),
    );
  });

  it("offers no action on a decided request", async () => {
    acr = { ...baseAcr, status: "approved", decisionRationale: "Agreed" };
    await renderPage();
    expect(await screen.findByText("Agreed")).toBeTruthy();
    expect(screen.queryAllByRole("button").length).toBe(0);
  });

  it("offers no action to a role the routes do not admit", async () => {
    session.role = "viewer";
    acr = { ...baseAcr, status: "submitted" };
    await renderPage();
    await screen.findByText("Retire the legacy order system");
    expect(screen.queryAllByRole("button").length).toBe(0);
  });
});
