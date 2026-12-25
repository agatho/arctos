// @vitest-environment jsdom
// [OP-357] The share-link panel on the BI report designer, rendered with the
// German messages: the list with copyable addresses and states, creating a
// link with expiry and password, setting and removing a password,
// deactivating — and nothing to change for a role the routes refuse.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";

const role = vi.hoisted(() => ({ canManage: true }));
vi.mock("@/hooks/use-has-org-role", () => ({
  useHasOrgRole: () => role.canManage,
}));

import { ShareLinksPanel } from "@/components/bi-reports/share-links-panel";

const DE = {
  biReporting: JSON.parse(
    readFileSync(
      path.join(__dirname, "../../../messages/de/bi-reporting.json"),
      "utf8",
    ),
  ) as Record<string, unknown>,
};

const REPORT = "33333333-3333-4333-8333-333333333333";
const LINKS = [
  {
    id: "s1",
    shareUrl: "https://grc.example.com/portal/bi-share/aaa",
    hasPassword: true,
    isActive: true,
    expiresAt: "2099-12-31T22:59:59.000Z",
    viewCount: 3,
  },
  {
    id: "s2",
    shareUrl: "https://grc.example.com/portal/bi-share/bbb",
    hasPassword: false,
    isActive: false,
    expiresAt: null,
    viewCount: 1,
  },
];

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const writeText = vi.fn();

function respond(body: unknown, status = 200) {
  return { ok: status < 300, status, json: async () => body };
}

function renderDe(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NextIntlClientProvider locale="de" messages={DE} timeZone="Europe/Berlin">
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

function calls(method: string) {
  return fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === method)
    .map(([url, init]) => ({
      url: String(url),
      body: JSON.parse(String((init as RequestInit).body)),
    }));
}

describe("ShareLinksPanel (OP-357)", () => {
  beforeEach(() => {
    role.canManage = true;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method ? respond({ data: {} }) : respond({ data: LINKS }),
    );
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });
  afterEach(cleanup);

  it("lists the links with address, state, password and views", async () => {
    renderDe(<ShareLinksPanel reportId={REPORT} />);
    const items = await screen.findAllByTestId("bi-share-link");
    expect(items).toHaveLength(2);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `/api/v1/bi-reports/shares?reportId=${REPORT}`,
    );
    const first = within(items[0]!);
    expect(
      (first.getByLabelText("Adresse des Freigabelinks") as HTMLInputElement)
        .value,
    ).toBe(LINKS[0]!.shareUrl);
    expect(first.getByText("Aktiv")).toBeTruthy();
    expect(first.getByText("Mit Passwort")).toBeTruthy();
    expect(first.getByText("Gültig bis 31.12.2099")).toBeTruthy();
    expect(first.getByText("3 Aufrufe")).toBeTruthy();
    const second = within(items[1]!);
    expect(second.getByText("Deaktiviert")).toBeTruthy();
    expect(second.getByText("Ohne Passwort")).toBeTruthy();
    expect(second.getByText("Unbefristet")).toBeTruthy();
    expect(second.getByText("1 Aufruf")).toBeTruthy();
  });

  it("copies a link's address", async () => {
    renderDe(<ShareLinksPanel reportId={REPORT} />);
    const items = await screen.findAllByTestId("bi-share-link");
    fireEvent.click(within(items[0]!).getByLabelText("Link kopieren"));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(LINKS[0]!.shareUrl),
    );
  });

  it("creates a link with expiry and password", async () => {
    renderDe(<ShareLinksPanel reportId={REPORT} />);
    await screen.findAllByTestId("bi-share-link");
    fireEvent.change(screen.getByLabelText("Gültig bis"), {
      target: { value: "2027-01-31" },
    });
    fireEvent.change(screen.getByLabelText("Passwort (optional)"), {
      target: { value: "board-2027" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Freigabelink erstellen" }),
    );
    await waitFor(() => expect(calls("POST")).toHaveLength(1));
    const [post] = calls("POST");
    expect(post!.url).toBe("/api/v1/bi-reports/shares");
    expect(post!.body).toMatchObject({
      reportId: REPORT,
      password: "board-2027",
    });
    expect(new Date(post!.body.expiresAt).toISOString()).toBe(
      new Date("2027-01-31T23:59:59").toISOString(),
    );
  });

  it("deactivates, reactivates, sets and removes a password", async () => {
    renderDe(<ShareLinksPanel reportId={REPORT} />);
    const items = await screen.findAllByTestId("bi-share-link");
    const first = within(items[0]!);
    fireEvent.click(first.getByRole("button", { name: "Deaktivieren" }));
    await waitFor(() => expect(calls("PATCH")).toHaveLength(1));
    fireEvent.click(
      within(items[1]!).getByRole("button", { name: "Wieder aktivieren" }),
    );
    await waitFor(() => expect(calls("PATCH")).toHaveLength(2));
    fireEvent.click(first.getByRole("button", { name: "Passwort entfernen" }));
    await waitFor(() => expect(calls("PATCH")).toHaveLength(3));
    fireEvent.click(first.getByRole("button", { name: "Passwort festlegen" }));
    fireEvent.change(first.getByLabelText("Neues Passwort"), {
      target: { value: "new-secret" },
    });
    fireEvent.click(first.getByRole("button", { name: "Passwort speichern" }));
    await waitFor(() => expect(calls("PATCH")).toHaveLength(4));
    expect(calls("PATCH")).toEqual([
      { url: "/api/v1/bi-reports/shares/s1", body: { isActive: false } },
      { url: "/api/v1/bi-reports/shares/s2", body: { isActive: true } },
      { url: "/api/v1/bi-reports/shares/s1", body: { password: null } },
      { url: "/api/v1/bi-reports/shares/s1", body: { password: "new-secret" } },
    ]);
  });

  it("shows a failure without the server's text", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method
        ? respond({ error: "Forbidden" }, 403)
        : respond({ data: LINKS }),
    );
    renderDe(<ShareLinksPanel reportId={REPORT} />);
    const items = await screen.findAllByTestId("bi-share-link");
    fireEvent.click(
      within(items[0]!).getByRole("button", { name: "Deaktivieren" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Die Aktion ist fehlgeschlagen. Bitte versuchen Sie es erneut.",
    );
  });

  it("offers nothing to change to a role the routes refuse", async () => {
    role.canManage = false;
    renderDe(<ShareLinksPanel reportId={REPORT} />);
    await screen.findAllByTestId("bi-share-link");
    expect(
      screen.queryByRole("button", { name: "Freigabelink erstellen" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Deaktivieren" })).toBeNull();
    expect(screen.getAllByLabelText("Link kopieren")).toHaveLength(2);
  });
});
