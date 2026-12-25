// @vitest-environment jsdom
// [OP-495] The ICS evidence pages, rendered with the German messages:
//   /controls/evidence       — rows link to the detail page, the object type
//                              is translated, files offer a download
//   /controls/evidence/[id]  — the detail page (it did not exist: every row
//                              of the list led to a 404)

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

const pushMock = vi.fn();
const EVIDENCE_ID = "44444444-4444-4444-8444-444444444444";
const CONTROL_ID = "33333333-3333-4333-8333-333333333333";
const TEST_ID = "55555555-5555-4555-8555-555555555555";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: EVIDENCE_ID }),
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
  usePathname: () => "/controls/evidence",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

// `controls` lives at the root of common.json, which the app merges at the
// root of the message tree.
const DE = JSON.parse(
  readFileSync(
    path.join(__dirname, "../../../messages/de/common.json"),
    "utf8",
  ),
) as Record<string, unknown>;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

function respond(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function renderPage(Page: () => ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NextIntlClientProvider locale="de" messages={DE} timeZone="Europe/Berlin">
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const FILE_EVIDENCE = {
  id: EVIDENCE_ID,
  orgId: "o-1",
  entityType: "control_test",
  entityId: TEST_ID,
  category: "document",
  kind: "file",
  fileName: "zugriffsprotokoll.pdf",
  filePath: null,
  fileSize: 2048,
  mimeType: "application/pdf",
  sha256: "a".repeat(64),
  scanStatus: "clean",
  description: "Quartalsweise Prüfung",
  uploadedBy: "u-1",
  uploaderName: "Kontrollverantwortliche",
  createdAt: "2026-10-01T10:00:00Z",
  entity: {
    type: "control_test",
    id: TEST_ID,
    title: "Zugriffsrezertifizierung",
    href: `/controls/${CONTROL_ID}?tab=tests#test-${TEST_ID}`,
  },
};

const REFERENCE_EVIDENCE = {
  ...FILE_EVIDENCE,
  id: "66666666-6666-4666-8666-666666666666",
  entityType: "control",
  entityId: CONTROL_ID,
  kind: "reference",
  fileName: "Altnachweis",
  filePath: "/evidence/2025/access-log.csv",
  fileSize: null,
  sha256: null,
  scanStatus: null,
  entity: {
    type: "control",
    id: CONTROL_ID,
    title: "Zugriffsrezertifizierung",
    href: `/controls/${CONTROL_ID}`,
  },
};

beforeEach(() => {
  fetchMock.mockReset();
  pushMock.mockReset();
});
afterEach(cleanup);

describe("evidence detail page (DE)", () => {
  async function renderDetail() {
    const { default: Page } =
      await import("@/app/(dashboard)/controls/evidence/[id]/page");
    renderPage(Page);
  }

  it("shows an uploaded file with its object, a download and no delete for the caller", async () => {
    fetchMock.mockResolvedValue(
      respond({
        data: {
          ...FILE_EVIDENCE,
          permissions: { canDownload: true, canDelete: false },
        },
      }),
    );
    await renderDetail();

    expect(
      await screen.findByRole("heading", { name: "zugriffsprotokoll.pdf" }),
    ).toBeTruthy();
    const download = screen.getByRole("link", { name: /Herunterladen/ });
    expect(download.getAttribute("href")).toBe(
      `/api/v1/evidence/${EVIDENCE_ID}/download`,
    );
    expect(screen.getByText("Kontrolltest:", { exact: false })).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Zugriffsrezertifizierung" })
        .getAttribute("href"),
    ).toBe(`/controls/${CONTROL_ID}?tab=tests#test-${TEST_ID}`);
    expect(screen.getAllByText("Dokument").length).toBeGreaterThan(0);
    expect(screen.getByText("Virenprüfung ohne Befund")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Löschen/ })).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/evidence/${EVIDENCE_ID}`);
  });

  it("shows a reference without a download and deletes after confirmation", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? respond({ data: { id: REFERENCE_EVIDENCE.id, deleted: true } })
        : respond({
            data: {
              ...REFERENCE_EVIDENCE,
              permissions: { canDownload: false, canDelete: true },
            },
          }),
    );
    await renderDetail();

    expect(
      await screen.findByText("Nur Verweis – keine Datei gespeichert"),
    ).toBeTruthy();
    expect(screen.getByText("/evidence/2025/access-log.csv")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Herunterladen/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Löschen/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Nachweis löschen?")).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Endgültig löschen" }),
    );

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith("/controls/evidence"),
    );
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/evidence/${EVIDENCE_ID}`, {
      method: "DELETE",
    });
  });

  it("says so when the evidence does not exist", async () => {
    fetchMock.mockResolvedValue(respond({ error: "Not found" }, 404));
    await renderDetail();
    expect(
      await screen.findByText(
        "Dieser Nachweis existiert nicht oder wurde gelöscht.",
      ),
    ).toBeTruthy();
  });
});

describe("evidence list page (DE)", () => {
  it("links every row to its detail page and translates the object type", async () => {
    fetchMock.mockResolvedValue(
      respond({ data: [FILE_EVIDENCE, REFERENCE_EVIDENCE] }),
    );
    const { default: Page } =
      await import("@/app/(dashboard)/controls/evidence/page");
    renderPage(Page);

    const fileLink = await screen.findByRole("link", {
      name: "zugriffsprotokoll.pdf",
    });
    expect(fileLink.getAttribute("href")).toBe(
      `/controls/evidence/${EVIDENCE_ID}`,
    );
    expect(
      screen.getByRole("link", { name: "Altnachweis" }).getAttribute("href"),
    ).toBe(`/controls/evidence/${REFERENCE_EVIDENCE.id}`);

    expect(
      screen.getByText(/Kontrolltest: Zugriffsrezertifizierung/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Kontrolle: Zugriffsrezertifizierung/),
    ).toBeTruthy();
    expect(screen.queryByText(/control_test/)).toBeNull();

    // Only the uploaded file offers a download; the reference says so.
    const downloads = screen.getAllByRole("link", { name: /Herunterladen/ });
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.getAttribute("href")).toBe(
      `/api/v1/evidence/${EVIDENCE_ID}/download`,
    );
    expect(screen.getByText("Nur Verweis")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Nachweis hinzufügen/ }),
    ).toBeTruthy();
  });
});
