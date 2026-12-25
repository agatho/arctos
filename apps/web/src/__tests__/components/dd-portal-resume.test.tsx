// @vitest-environment jsdom
// [OP-490] A supplier returning to a started questionnaire sees how far they
// got and continues at the first section with something open.
// [OP-491] A questionnaire sent back for clarification shows the reviewer's
// message, highlights the questions it names and continues at the first one.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PortalApiPayload } from "@/lib/portal/dd-portal-session";

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "tok" }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "de",
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key,
}));

const Q1 = "11111111-1111-4111-8111-111111111111";
const Q2 = "22222222-2222-4222-8222-222222222222";

function question(id: string, sortOrder: number) {
  return {
    id,
    questionType: "yes_no",
    questionDe: `Frage ${sortOrder}`,
    questionEn: `Question ${sortOrder}`,
    helpTextDe: null,
    helpTextEn: null,
    options: null,
    isRequired: true,
    isEvidenceRequired: false,
    conditionalOn: null,
    sortOrder,
  };
}

function payload(
  answered: string[],
  clarifications: unknown[] = [],
): PortalApiPayload {
  return {
    session: {
      id: "s-1",
      status: "in_progress",
      language: "de",
      progressPercent: 0,
      deadline: "2099-12-01T00:00:00.000Z",
    },
    vendor: { name: "Example Hosting" },
    organization: { name: "Example Org" },
    template: { name: "Security", estimatedMinutes: 20 },
    sections: [
      {
        id: "sec-a",
        titleDe: "Abschnitt A",
        titleEn: "Abschnitt A",
        descriptionDe: null,
        descriptionEn: null,
        sortOrder: 0,
        questions: [question(Q1, 1)],
      },
      {
        id: "sec-b",
        titleDe: "Abschnitt B",
        titleEn: "Abschnitt B",
        descriptionDe: null,
        descriptionEn: null,
        sortOrder: 1,
        questions: [question(Q2, 2)],
      },
    ],
    responses: answered.map((questionId) => ({
      questionId,
      answerText: null,
      answerChoice: null,
      answerNumber: null,
      answerDate: null,
      answerBoolean: false,
    })),
    evidence: [],
    clarifications,
  } as unknown as PortalApiPayload;
}

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

async function renderWith(answered: string[], clarifications: unknown[] = []) {
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => payload(answered, clarifications),
  });
  const { default: Page } = await import("@/app/(portal)/dd/[token]/page");
  render(<Page />);
}

describe("supplier portal landing", () => {
  beforeEach(() => fetchMock.mockReset());

  it("offers to start a questionnaire nothing has been answered in", async () => {
    await renderWith([]);
    expect(await screen.findByText("landing.start")).toBeTruthy();
    expect(screen.queryByText(/landing\.progress/)).toBeNull();
  });

  it("continues a started questionnaire at the first open section", async () => {
    await renderWith([Q1]);
    expect(
      await screen.findByText('landing.progress {"percent":50}'),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("landing.resume"));
    expect(
      await screen.findByRole("heading", { name: "Abschnitt B" }),
    ).toBeTruthy();
  });
});

describe("supplier portal after a clarification request (OP-491)", () => {
  beforeEach(() => fetchMock.mockReset());

  const REQUEST = {
    id: "c-1",
    message: "Please explain question 2.",
    questionIds: [Q2],
    requestedAt: "2026-10-20T10:00:00.000Z",
  };

  it("shows the message and continues at the flagged question", async () => {
    // Everything is answered, so without the request the supplier would
    // land on the summary page.
    await renderWith([Q1, Q2], [REQUEST]);
    expect(await screen.findByText("clarification.title")).toBeTruthy();
    expect(screen.getByText("Please explain question 2.")).toBeTruthy();
    // The landing page names the flagged question.
    expect(screen.getByText("Frage 2")).toBeTruthy();

    fireEvent.click(screen.getByText("landing.resume"));
    expect(
      await screen.findByRole("heading", { name: "Abschnitt B" }),
    ).toBeTruthy();
    const flagged = document.querySelector('[data-flagged="true"]');
    expect(flagged?.textContent).toContain("Frage 2");
    expect(flagged?.textContent).toContain("clarification.flagged");
  });

  it("shows no notice without an open request", async () => {
    await renderWith([Q1]);
    await screen.findByText("landing.resume");
    expect(screen.queryByText("clarification.title")).toBeNull();
  });
});
