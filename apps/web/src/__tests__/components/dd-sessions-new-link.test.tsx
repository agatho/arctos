// @vitest-environment jsdom
//
// [OP-507] An open supplier questionnaire gets a new portal link from the
// vendor page: confirm, the route rotates the token, and the dialog shows the
// link once with what happened to its mail. Before, a lost link left only
// "revoke and invite again", which discards the answers.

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
  useLocale: () => "de",
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: "risk_manager" }],
      },
    },
  }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import { DdSessionsPanel } from "@/components/tprm/dd-sessions-panel";

const SESSION = {
  id: "s-1",
  dueDiligenceId: "dd-1",
  templateName: "Cloud review",
  templateVersion: 1,
  status: "in_progress",
  progressPercent: 100,
  totalScore: 45,
  maxPossibleScore: 45,
  supplierEmail: "security@supplier.test",
  supplierName: "Security team",
  invitedAt: "2026-10-29T08:00:00.000Z",
  tokenExpiresAt: "2099-11-18T22:59:59.000Z",
  submittedAt: null,
  acceptedAt: null,
};

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/reissue-link") && init?.method === "POST") {
      return new Response(
        JSON.stringify({
          data: { id: "s-1" },
          portalUrl: "https://grc.example.test/dd/new-token",
          mailStatus: "reserved_domain",
        }),
        { status: 201 },
      );
    }
    if (url.includes("/dd-sessions")) {
      return new Response(JSON.stringify({ data: [SESSION] }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(cleanup);

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <DdSessionsPanel vendorId="v-1" contacts={[]} legacyRecords={[]} />
    </QueryClientProvider>,
  );
}

describe("new portal link", () => {
  it("asks first, then shows the new link and that no mail was sent", async () => {
    renderPanel();
    fireEvent.click(await screen.findByText("tprm.dd.newLink"));
    expect(screen.getByText("tprm.dd.confirmNewLink")).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).endsWith("/reissue-link")),
    ).toBe(false);

    const confirm = screen
      .getAllByText("tprm.dd.newLink")
      .find((el) => el.closest("span"));
    fireEvent.click(confirm!);

    await waitFor(() =>
      expect(screen.getByText("tprm.dd.newLinkTitle")).toBeTruthy(),
    );
    expect(
      (screen.getByLabelText("tprm.dd.portalLink") as HTMLInputElement).value,
    ).toBe("https://grc.example.test/dd/new-token");
    expect(
      screen.getByText(
        'tprm.dd.linkMailNotSent({"to":"security@supplier.test"})',
      ),
    ).toBeTruthy();
    const call = fetchMock.mock.calls.find(([u]) =>
      String(u).endsWith("/reissue-link"),
    );
    expect(String(call![0])).toBe("/api/v1/dd-sessions/s-1/reissue-link");
  });
});
