// @vitest-environment jsdom
//
// [OP-533] Programme templates and the programmes created from them carry
// English in `name` / `title` / `description` and German in the `...De`
// fields. Every surface shows the reader's language: German with the German
// text, falling back to English; English with the English text. A text a
// user wrote has no German variant and shows as written in both.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const intl = vi.hoisted(() => ({ locale: "de" }));
vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => intl.locale };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

import { PhaseKanban } from "@/components/programme/phase-kanban";
import { NextActionsWidget } from "@/components/programme/next-actions-widget";
import NewProgrammePage from "@/app/(dashboard)/programmes/new/page";
import {
  programmeDescription,
  programmeName,
  programmeSubtaskTitle,
} from "@/lib/programme/programme-text";

const phases = [
  {
    id: "ph-1",
    code: "plan",
    name: "PLAN — Context, policy, risk methodology",
    nameDe: "PLAN — Kontext, Politik, Risiko-Methodik",
    status: "in_progress",
    progressPercent: "50",
    pdcaPhase: "plan",
  },
];
const steps = [
  {
    id: "st-1",
    code: "Y1-M4-01",
    name: "Risk treatment plan",
    nameDe: "Risikobehandlungsplan",
    phaseId: "ph-1",
    status: "pending",
    ownerId: null,
    dueDate: null,
    isMilestone: false,
    isoClause: "6.1.3",
  },
  {
    // A step the user renamed: no German variant.
    id: "st-2",
    code: "Y1-M4-02",
    name: "Our own wording",
    nameDe: null,
    phaseId: "ph-1",
    status: "pending",
    ownerId: null,
    dueDate: null,
    isMilestone: false,
    isoClause: null,
  },
];

const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.includes("/next-actions")) {
    return new Response(
      JSON.stringify({
        data: [
          {
            stepId: "st-1",
            code: "Y1-M4-01",
            name: "Risk treatment plan",
            nameDe: "Risikobehandlungsplan",
            reason: "next_in_sequence",
            priority: 50,
            dueInDays: null,
          },
        ],
      }),
      { status: 200 },
    );
  }
  if (url.endsWith("/api/v1/programmes/templates")) {
    return new Response(
      JSON.stringify({
        data: [
          {
            id: "tpl-1",
            code: "iso27001-2022",
            msType: "isms",
            name: "ISO/IEC 27001:2022 — ISMS implementation",
            nameDe: "ISO/IEC 27001:2022 — ISMS-Einführung",
            description: "Guided implementation process.",
            descriptionDe: "Geführter Einführungsprozess.",
            version: "1.1",
            estimatedDurationDays: 365,
            frameworkCodes: [],
          },
        ],
      }),
      { status: 200 },
    );
  }
  return new Response("{}", { status: 404 });
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

describe("programme text helpers", () => {
  it("picks the reader's language and falls back to the other", () => {
    const row = {
      name: "Risk treatment plan",
      nameDe: "Risikobehandlungsplan",
    };
    expect(programmeName("de", row)).toBe("Risikobehandlungsplan");
    expect(programmeName("en", row)).toBe("Risk treatment plan");
    expect(programmeName("de", { name: "Own text", nameDe: null })).toBe(
      "Own text",
    );
    expect(programmeName("de", { name: "Own text", nameDe: "" })).toBe(
      "Own text",
    );
    expect(
      programmeSubtaskTitle("de", { title: "Draft", titleDe: "Entwurf" }),
    ).toBe("Entwurf");
    expect(
      programmeDescription("en", {
        description: null,
        descriptionDe: "Nur Deutsch",
      }),
    ).toBe("Nur Deutsch");
    expect(programmeDescription("en", {})).toBeUndefined();
  });
});

describe("phase board", () => {
  it("shows German phase and step names to a German reader", () => {
    intl.locale = "de";
    render(<PhaseKanban journeyId="j-1" phases={phases} steps={steps} />);
    expect(
      screen.getByText("PLAN — Kontext, Politik, Risiko-Methodik"),
    ).toBeTruthy();
    expect(screen.getByText("Risikobehandlungsplan")).toBeTruthy();
    expect(screen.queryByText("Risk treatment plan")).toBeNull();
    // the user's own text, as written
    expect(screen.getByText("Our own wording")).toBeTruthy();
  });

  it("shows English names to an English reader", () => {
    intl.locale = "en";
    render(<PhaseKanban journeyId="j-1" phases={phases} steps={steps} />);
    expect(
      screen.getByText("PLAN — Context, policy, risk methodology"),
    ).toBeTruthy();
    expect(screen.getByText("Risk treatment plan")).toBeTruthy();
    expect(screen.queryByText("Risikobehandlungsplan")).toBeNull();
    expect(screen.getByText("Our own wording")).toBeTruthy();
  });
});

describe("next actions widget", () => {
  it("names the step in the reader's language", async () => {
    intl.locale = "de";
    render(<NextActionsWidget journeyId="j-1" limit={5} />);
    await waitFor(() =>
      expect(screen.getByText("Risikobehandlungsplan")).toBeTruthy(),
    );
    cleanup();
    intl.locale = "en";
    render(<NextActionsWidget journeyId="j-1" limit={5} />);
    await waitFor(() =>
      expect(screen.getByText("Risk treatment plan")).toBeTruthy(),
    );
  });
});

describe("new programme page", () => {
  it("lists the templates in the reader's language", async () => {
    intl.locale = "de";
    render(<NewProgrammePage />);
    await waitFor(() =>
      expect(
        screen.getByText("ISO/IEC 27001:2022 — ISMS-Einführung"),
      ).toBeTruthy(),
    );
    expect(screen.getByText("Geführter Einführungsprozess.")).toBeTruthy();
    cleanup();
    intl.locale = "en";
    render(<NewProgrammePage />);
    await waitFor(() =>
      expect(
        screen.getByText("ISO/IEC 27001:2022 — ISMS implementation"),
      ).toBeTruthy(),
    );
    expect(screen.getByText("Guided implementation process.")).toBeTruthy();
  });
});
