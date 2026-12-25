// @vitest-environment jsdom
// [OP-491] The reviewer's due-diligence results page, rendered in German with
// the real message catalogue: every question with its answer (not only the
// gaps), answers in readable form, section and question titles in the
// viewer's language, the server's rating, the comparison with the previous
// run, the clarification history, and the clarification request dialog.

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

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "v-1", sessionId: "s-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

// The source catalogue, not the built bundle: common.json holds the
// `ddResults`, `portal` and `a11y` namespaces this page uses.
const MESSAGES = JSON.parse(
  readFileSync(
    path.join(__dirname, "../../../messages/de/common.json"),
    "utf8",
  ),
) as Record<string, unknown>;

const LONG = `Wir verschlüsseln alle Daten. ${"Details zur Schlüsselverwaltung. ".repeat(20)}ENDE`;

function q(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    questionDe: `Frage ${id}`,
    questionEn: `Question ${id}`,
    questionType: "yes_no",
    options: [],
    answer: null,
    score: 10,
    maxScore: 10,
    hasEvidence: false,
    evidenceDue: false,
    missingEvidence: false,
    isGap: false,
    ...overrides,
  };
}

const RESULTS = {
  session: {
    id: "s-1",
    status: "submitted",
    submittedAt: "2026-10-20T10:00:00.000Z",
    progressPercent: 100,
    acceptedAt: null,
    acceptanceComment: null,
  },
  scoring: { totalScore: 25, totalMaxScore: 30, percent: 83 },
  assessment: {
    rating: "needs_improvement",
    gapCount: 1,
    missingEvidenceCount: 1,
    thresholds: { satisfactory: 80, needsImprovement: 50 },
  },
  sections: [
    {
      sectionId: "sec-1",
      titleDe: "Zugangskontrolle",
      titleEn: "Access control",
      sortOrder: 0,
      score: 20,
      maxScore: 20,
      percent: 100,
      questions: [
        q("mfa", {
          questionDe: "Ist MFA für alle Konten aktiv?",
          questionEn: "Is MFA enabled for all accounts?",
          answer: { answerBoolean: true },
        }),
        q("cert", {
          questionDe: "Welche Nachweise liegen vor?",
          questionEn: "Which attestations do you hold?",
          questionType: "multi_choice",
          options: [
            {
              value: "soc2",
              labelDe: "SOC-2-Bericht",
              labelEn: "SOC 2 report",
            },
          ],
          answer: { answerChoice: ["soc2"] },
          hasEvidence: true,
        }),
      ],
    },
    {
      sectionId: "sec-2",
      titleDe: "Kryptografie",
      titleEn: "Cryptography",
      sortOrder: 1,
      score: 5,
      maxScore: 10,
      percent: 50,
      questions: [
        q("crypto", {
          questionDe: "Beschreiben Sie Ihre Verschlüsselung.",
          questionEn: "Describe your encryption.",
          questionType: "text",
          answer: { answerText: LONG },
          score: 5,
          isGap: true,
          evidenceDue: true,
          missingEvidence: true,
        }),
      ],
    },
  ],
  evidence: [
    {
      id: "e-1",
      questionId: "cert",
      fileName: "soc2-2026.pdf",
      fileSize: 20480,
      virusScanStatus: "clean",
      uploadedAt: "2026-10-19T10:00:00.000Z",
    },
  ],
  previousComparison: {
    sessionId: "s-0",
    submittedAt: "2025-10-20T10:00:00.000Z",
    currentPercent: 83,
    previousPercent: 60,
    sections: [
      {
        sectionId: "sec-1",
        titleDe: "Zugangskontrolle",
        titleEn: "Access control",
        currentPercent: 100,
        previousPercent: 70,
        trend: "improved",
      },
    ],
  },
  clarifications: [
    {
      id: "c-1",
      message: "Bitte das aktuelle Zertifikat nachreichen.",
      questionIds: ["cert"],
      requestedAt: "2026-10-10T10:00:00.000Z",
      requestedByName: "Erika Muster",
      resolvedAt: "2026-10-20T10:00:00.000Z",
    },
  ],
};

const fetchMock = vi.fn();

function respond(url: string, init?: RequestInit) {
  if (url.endsWith("/results")) {
    return { ok: true, status: 200, json: async () => ({ data: RESULTS }) };
  }
  if (url.endsWith("/request-clarification") && init?.method === "POST") {
    return {
      ok: true,
      status: 201,
      json: async () => ({ mailStatus: "queued", portalUrl: "https://x/dd/t" }),
    };
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({
      data: { vendorName: "Beispiel Hosting", templateName: "Sicherheit" },
    }),
  };
}

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/tprm/vendors/[id]/dd/[sessionId]/results/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <NextIntlClientProvider locale="de" messages={MESSAGES} timeZone="UTC">
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  await screen.findByText("Ist MFA für alle Konten aktiv?");
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
    respond(url, init),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("DD results page (de)", () => {
  it("shows every question with a readable answer, not only the gaps", async () => {
    await renderPage();
    // Full-score questions are listed as well as the gap.
    expect(screen.getByText("Ist MFA für alle Konten aktiv?")).toBeTruthy();
    // Also named by the evidence panel and the clarification history.
    expect(
      screen.getAllByText("Welche Nachweise liegen vor?").length,
    ).toBeGreaterThan(0);
    expect(
      screen
        .getAllByRole("row")
        .some((r) => r.textContent?.includes("Welche Nachweise liegen vor?")),
    ).toBe(true);
    expect(
      screen.getByText("Beschreiben Sie Ihre Verschlüsselung."),
    ).toBeTruthy();
    // German section titles, not the English variant.
    expect(screen.getAllByText("Zugangskontrolle").length).toBeGreaterThan(0);
    expect(screen.queryByText("Access control")).toBeNull();
    // Boolean via the catalogue, choice via its German label.
    expect(screen.getByText("Ja")).toBeTruthy();
    expect(screen.getByText("SOC-2-Bericht")).toBeTruthy();
    // The gap is marked, and the missing evidence named.
    expect(screen.getByText("Lücke identifiziert")).toBeTruthy();
    expect(screen.getByText("Nachweis fehlt")).toBeTruthy();
    // One table per section, each with a German header.
    expect(screen.getAllByRole("columnheader", { name: "Frage" })).toHaveLength(
      2,
    );
  });

  it("collapses a long answer and shows it in full on request", async () => {
    await renderPage();
    expect(screen.queryByText(/ENDE$/)).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Vollständig anzeigen" }),
    );
    expect(screen.getByText(/ENDE$/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Weniger anzeigen" }),
    ).toBeTruthy();
  });

  it("renders the server's rating, the scan status, the comparison and the history", async () => {
    await renderPage();
    expect(screen.getByText("Bewertung des Fragebogens")).toBeTruthy();
    expect(screen.getByText("Verbesserungsbedarf")).toBeTruthy();
    expect(screen.getByText("1 geforderter Nachweis fehlt")).toBeTruthy();
    expect(screen.queryByText(/Stufen-Empfehlung/)).toBeNull();
    expect(screen.getByText("Virenfrei")).toBeTruthy();
    expect(screen.getByText("Vergleich mit vorheriger Bewertung")).toBeTruthy();
    expect(screen.getByText("70%")).toBeTruthy();
    expect(screen.getByText("Klärungsanfragen")).toBeTruthy();
    expect(
      screen.getByText("Bitte das aktuelle Zertifikat nachreichen."),
    ).toBeTruthy();
    expect(screen.getByText(/Angefragt von Erika Muster/)).toBeTruthy();
    expect(screen.getByText(/Beantwortet am/)).toBeTruthy();
    // No English leftovers of the old page.
    for (const text of [
      "Gaps Identified",
      "Question",
      "No results available",
      "clean",
    ]) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it("requests a clarification with a message and the flagged questions", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Klärung anfordern" }));
    const dialog = await screen.findByRole("dialog");
    const send = within(dialog).getByRole("button", {
      name: "Klärung anfordern",
    });

    fireEvent.click(send);
    expect(
      within(dialog).getByText("Bitte geben Sie eine Nachricht ein."),
    ).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([u]) =>
        String(u).endsWith("/request-clarification"),
      ),
    ).toBe(false);

    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "Bitte Verschlüsselung erläutern." },
    });
    fireEvent.click(
      within(dialog).getByRole("checkbox", {
        name: "Beschreiben Sie Ihre Verschlüsselung.",
      }),
    );
    fireEvent.click(send);

    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith(
        "Der Fragebogen wurde zur Klärung an den Lieferanten zurückgegeben.",
      ),
    );
    const call = fetchMock.mock.calls.find(([u]) =>
      String(u).endsWith("/request-clarification"),
    )!;
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({
      message: "Bitte Verschlüsselung erläutern.",
      questionIds: ["crypto"],
    });
  });
});
