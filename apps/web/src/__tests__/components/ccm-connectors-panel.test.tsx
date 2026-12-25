// @vitest-environment jsdom
//
// [OP-486] The CCM connector panel: the credential fields must not invite
// the browser's password manager, a run is worded from the outcome's
// error code and rule results (not from the server's English record), and
// creating a connector refreshes the dashboard around the panel.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import React from "react";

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
        roles: [{ orgId: "org-1", role: "admin" }],
      },
    },
  }),
}));

const toastMessage = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    message: toastMessage,
  }),
}));

import { CcmConnectorsPanel } from "@/components/ics/ccm-connectors-panel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const CONNECTOR = {
  id: "c-1",
  orgId: "org-1",
  name: "Platform health",
  connectorType: "custom_api",
  config: { url: "https://status.example.com/health" },
  hasCredential: false,
  targetControlIds: ["ctl-1"],
  schedule: "daily",
  evaluationRules: [{ field: "status", operator: "eq", expectedValue: "ok" }],
  isActive: true,
  lastRunAt: null,
  lastRunStatus: null,
  createdAt: "2026-10-29T00:00:00.000Z",
};

let runOutcome: Record<string, unknown>;

function mockFetch() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/run")) {
      return new Response(JSON.stringify({ data: runOutcome }), {
        status: 200,
      });
    }
    if (
      url.startsWith("/api/v1/ics/ccm/connectors") &&
      init?.method === "POST"
    ) {
      return new Response(JSON.stringify({ data: CONNECTOR }), { status: 201 });
    }
    if (url.startsWith("/api/v1/ics/ccm/connectors")) {
      return new Response(JSON.stringify({ data: [CONNECTOR] }), {
        status: 200,
      });
    }
    if (url.startsWith("/api/v1/controls")) {
      return new Response(
        JSON.stringify({ data: [{ id: "ctl-1", title: "Logging" }] }),
        { status: 200 },
      );
    }
    return new Response("{}", { status: 404 });
  });
}

function renderPanel(onCollected = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <CcmConnectorsPanel onCollected={onCollected} />
    </QueryClientProvider>,
  );
  return onCollected;
}

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch());
  toastMessage.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CcmConnectorsPanel (OP-486)", () => {
  it("keeps the password manager out of the credential fields", async () => {
    renderPanel();
    fireEvent.click(await screen.findByText("icsAdvanced.addConnector"));
    const header = await screen.findByPlaceholderText("Authorization");
    expect(header.getAttribute("autocomplete")).toBe("off");
    const secret = document.querySelector(
      'input[type="password"]',
    ) as HTMLInputElement;
    expect(secret.getAttribute("autocomplete")).toBe("new-password");
    expect(secret.value).toBe("");
  });

  it("words a run from the rule results", async () => {
    runOutcome = {
      evaluationResult: "pass",
      errorCode: null,
      httpStatus: 200,
      detail: "2 of 2 rules passed",
      rules: [{ passed: true }, { passed: true }],
    };
    renderPanel();
    fireEvent.click(await screen.findByText("icsAdvanced.manualRun"));
    await waitFor(() => expect(toastMessage).toHaveBeenCalled());
    expect(toastMessage.mock.calls[0]![1]).toEqual({
      description:
        'icsAdvanced.ccmConnector.rulesPassed({"passed":2,"total":2})',
    });
  });

  it("words a failed collection from its error code", async () => {
    runOutcome = {
      evaluationResult: "error",
      errorCode: "http_status",
      httpStatus: 503,
      detail: "status 503",
      rules: [],
    };
    renderPanel();
    fireEvent.click(await screen.findByText("icsAdvanced.manualRun"));
    await waitFor(() => expect(toastMessage).toHaveBeenCalled());
    expect(toastMessage.mock.calls[0]![1]).toEqual({
      description:
        'icsAdvanced.ccmConnector.runErrors.http_status({"status":"503"})',
    });
  });
});
