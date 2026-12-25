// @vitest-environment jsdom
//
// [OP-514] The document detail page offers the release workflow: edit,
// submit for review, approve, publish, archive. Each action appears only for
// the roles its route admits, and a refusal (four-eyes principle) is shown
// in the reader's language instead of the server's text.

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

let currentRole = "process_owner";
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        id: "user-1",
        currentOrgId: "org-1",
        roles: [
          { orgId: "org-1", role: currentRole },
          // A role in another organisation must not unlock anything.
          { orgId: "org-2", role: "admin" },
        ],
      },
    },
  }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import {
  DocumentWorkflowActions,
  type WorkflowDocument,
} from "@/components/documents/document-workflow";

function makeDoc(status: WorkflowDocument["status"]): WorkflowDocument {
  return {
    id: "doc-1",
    orgId: "org-1",
    title: "Access control policy",
    content: "Text",
    category: "policy",
    status,
    currentVersion: 1,
    requiresAcknowledgment: false,
    tags: [],
    createdAt: "2026-10-01T08:00:00.000Z",
    updatedAt: "2026-10-01T08:00:00.000Z",
  };
}

let statusResponse: () => Response = () =>
  new Response(JSON.stringify({ data: { id: "doc-1" } }), { status: 200 });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/status") && init?.method === "PUT") {
      return statusResponse();
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  currentRole = "process_owner";
  statusResponse = () =>
    new Response(JSON.stringify({ data: { id: "doc-1" } }), { status: 200 });
});
afterEach(cleanup);

function renderActions(
  status: WorkflowDocument["status"],
  onChanged = vi.fn(),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <DocumentWorkflowActions doc={makeDoc(status)} onChanged={onChanged} />
    </QueryClientProvider>,
  );
  return onChanged;
}

function statusCalls() {
  return fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/status"));
}

describe("document workflow actions", () => {
  it("submits a draft for review with the target status", async () => {
    const onChanged = renderActions("draft");
    expect(screen.getByText("documents.workflow.edit")).toBeTruthy();

    fireEvent.click(screen.getByText("documents.workflow.actions.in_review"));
    // Asks first: nothing has been sent yet.
    expect(statusCalls()).toHaveLength(0);
    fireEvent.click(screen.getByText("documents.workflow.confirm"));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = statusCalls()[0]!;
    expect(String(url)).toBe("/api/v1/documents/doc-1/status");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ status: "in_review" });
  });

  it("offers only the transitions the current status allows", () => {
    renderActions("in_review");
    expect(
      screen.getByText("documents.workflow.actions.approved"),
    ).toBeTruthy();
    expect(
      screen.getByText("documents.workflow.actions.backToDraft"),
    ).toBeTruthy();
    expect(
      screen.queryByText("documents.workflow.actions.published"),
    ).toBeNull();
    expect(
      screen.queryByText("documents.workflow.actions.in_review"),
    ).toBeNull();
  });

  it("shows a viewer no edit or status action", () => {
    currentRole = "viewer";
    renderActions("draft");
    expect(screen.queryByText("documents.workflow.edit")).toBeNull();
    expect(
      screen.queryByText("documents.workflow.actions.in_review"),
    ).toBeNull();
  });

  it("lets a control owner edit but not change the status", () => {
    currentRole = "control_owner";
    renderActions("draft");
    expect(screen.getByText("documents.workflow.edit")).toBeTruthy();
    expect(
      screen.queryByText("documents.workflow.actions.in_review"),
    ).toBeNull();
  });

  it("shows the translated four-eyes refusal, not the server text", async () => {
    statusResponse = () =>
      new Response(
        JSON.stringify({
          error:
            "Four-eyes principle: the author or last content editor of a document must not approve it.",
          code: "four_eyes_approve",
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      );
    const onChanged = renderActions("in_review");

    fireEvent.click(screen.getByText("documents.workflow.actions.approved"));
    fireEvent.click(screen.getByText("documents.workflow.confirm"));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "documents.errors.fourEyesApprove",
      ),
    );
    expect(JSON.parse(String(statusCalls()[0]![1]?.body))).toEqual({
      status: "approved",
    });
    expect(screen.queryByText(/must not approve it/)).toBeNull();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
