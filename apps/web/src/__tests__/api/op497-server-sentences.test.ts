// [OP-497] Sentences and documents a route builds follow the reader's
// language: the synthetic audit findings, the programme audit pack, the
// breach notification pack, the RONI warning and the process maturity basis.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTranslator } from "next-intl";
import JSZip from "jszip";
import { makeRequest } from "./helpers/mock-context";
import { makeQueueDb } from "./helpers/queue-db";
import { outputFormatter, outputTranslator } from "@/lib/output-i18n";
import deProcessGrc from "../../../messages/de/process-grc.json";
import enProcessGrc from "../../../messages/en/process-grc.json";

const q = makeQueueDb();
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();

vi.mock("@grc/db", async () => {
  const actual = await vi.importActual<typeof import("@grc/db")>("@grc/db");
  return {
    ...actual,
    get db() {
      return q.db;
    },
  };
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  withAuditContext: async (_ctx: unknown, fn: (tx: unknown) => unknown) =>
    fn(q.db),
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const JOURNEY = "33333333-3333-4333-8333-333333333333";
const params = { params: Promise.resolve({ id: JOURNEY }) };

beforeEach(() => {
  q.reset();
  withAuthMock
    .mockReset()
    .mockResolvedValue({ orgId: ORG, userId: ME, roles: ["admin"] });
  requireModuleMock.mockReset().mockResolvedValue(null);
});

const journey = {
  id: JOURNEY,
  orgId: ORG,
  name: "ISO 27001 certification",
  templateCode: "iso27001",
  templateVersion: "1",
  msType: "isms",
  status: "active",
  progressPercent: "40",
  startedAt: "2026-01-15",
  targetCompletionDate: "2027-02-08",
  ownerId: null,
  sponsorId: null,
};

function queueSyntheticAudit() {
  q.queue(
    [journey],
    [
      {
        id: "s1",
        code: "S1",
        status: "completed",
        requiredEvidenceCount: 2,
        isMilestone: false,
        ownerId: ME,
      },
      {
        id: "s2",
        code: "S2",
        status: "pending",
        requiredEvidenceCount: 0,
        isMilestone: true,
        dueDate: "2020-03-01",
        ownerId: ME,
      },
    ],
    [],
    [],
  );
}

describe("synthetic audit findings", () => {
  async function run(lang: string) {
    queueSyntheticAudit();
    const { GET } =
      await import("@/app/api/v1/programmes/journeys/[id]/synthetic-audit/route");
    const res = await GET(
      makeRequest(
        `http://localhost/api/v1/programmes/journeys/${JOURNEY}/synthetic-audit?lang=${lang}`,
      ),
      params,
    );
    expect(res.status).toBe(200);
    return (await res.json()).data.findings as Array<{
      rule: string;
      params: Record<string, unknown>;
      title: string;
      description: string;
    }>;
  }

  it("words the findings in German for lang=de", async () => {
    const findings = await run("de");
    const missing = findings.find((f) => f.rule === "evidenceMissing")!;
    expect(missing.title).toBe(
      "S1: Belege fehlen trotz Status „abgeschlossen“",
    );
    expect(missing.params).toMatchObject({ have: 0, required: 2 });
    const overdue = findings.find((f) => f.rule === "milestoneOverdue")!;
    expect(overdue.description).toBe(
      "Der Meilenstein war am 01.03.2020 fällig, steht aber auf „Ausstehend“.",
    );
  });

  it("words the same findings in English for lang=en", async () => {
    const findings = await run("en");
    const overdue = findings.find((f) => f.rule === "milestoneOverdue")!;
    expect(overdue.title).toBe("S2: milestone overdue");
    expect(overdue.description).toBe(
      'The milestone was due on 03/01/2020 but is still "Pending".',
    );
  });
});

describe("programme audit pack", () => {
  async function run(lang: string) {
    q.queue(
      [journey],
      [{ id: ORG, name: "Example Holding" }],
      [
        {
          id: "p1",
          name: "Plan",
          pdcaPhase: "plan",
          status: "in_progress",
          plannedStartDate: "2026-01-15",
          plannedEndDate: "2026-06-30",
        },
      ],
      [],
      [],
    );
    const { GET } =
      await import("@/app/api/v1/programmes/journeys/[id]/audit-pack/route");
    const res = await GET(
      makeRequest(
        `http://localhost/api/v1/programmes/journeys/${JOURNEY}/audit-pack?lang=${lang}`,
      ),
      params,
    );
    expect(res.status).toBe(200);
    return res.text();
  }

  it("renders labels, status and dates in German", async () => {
    const html = await run("de");
    expect(html).toContain('<html lang="de">');
    expect(html).toContain("Audit-Pack — ISO 27001 certification");
    expect(html).toContain("<dt>Zieldatum</dt><dd>08.02.2027</dd>");
    expect(html).toContain("<strong>Aktiv</strong>");
    expect(html).toContain("15.01.2026 → 30.06.2026");
  });

  it("renders labels, status and dates in English", async () => {
    const html = await run("en");
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("Audit pack — ISO 27001 certification");
    expect(html).toContain("<dt>Target date</dt><dd>02/08/2027</dd>");
    expect(html).toContain("<strong>Active</strong>");
    expect(html).not.toContain("2027-02-08");
  });
});

describe("breach notification pack", () => {
  async function readme(lang: string) {
    q.queue(
      [
        {
          id: "b-1",
          title: "Misdirected mail",
          severity: "high",
          status: "closed",
          detectedAt: new Date("2026-01-02T03:04:05Z"),
          dpaNotifiedAt: null,
          dataCategoriesAffected: ["contact"],
        },
      ],
      [],
    );
    const { POST } =
      await import("@/app/api/v1/dpms/data-breach/[id]/notification-pack/route");
    const res = await POST(
      makeRequest(
        `http://localhost/api/v1/dpms/data-breach/b-1/notification-pack?lang=${lang}`,
        { method: "POST" },
      ),
      { params: Promise.resolve({ id: "b-1" }) },
    );
    expect(res.status).toBe(200);
    const zip = await JSZip.loadAsync(await res.arrayBuffer());
    return {
      readme: await zip.file("README.txt")!.async("string"),
      authority: await zip.file("authority-notification.txt")!.async("string"),
    };
  }

  it("writes the pack in German", async () => {
    const { readme: r, authority } = await readme("de");
    expect(r).toContain("Schweregrad: Hoch");
    expect(r).toContain("Status: Geschlossen");
    expect(r).toContain("Festgestellt am: 02.01.2026");
    expect(authority).toContain("(Art. 33 DSGVO)");
    expect(authority).toContain("(72 Stunden) informiert: Nein");
  });

  it("writes the pack in English", async () => {
    const { readme: r, authority } = await readme("en");
    expect(r).toContain("Severity: High");
    expect(r).toContain("Status: Closed");
    expect(r).toContain("Detected at: 01/02/2026");
    expect(r).not.toContain("2026-01-02T");
    expect(authority).toContain("NOTIFICATION OF A PERSONAL DATA BREACH");
    expect(authority).toContain("(72 hours): No");
  });
});

describe("RONI warning", () => {
  it("names the amount in the reader's format", () => {
    const text = (locale: "de" | "en") =>
      outputTranslator(locale, "serverOutput.sentences.budgetExecutive")(
        "roniWarning",
        {
          amount: outputFormatter(locale).currency(250000, "EUR", {
            maximumFractionDigits: 0,
          }),
        },
      );
    expect(text("de")).toMatch(/^RONI-Warnung: .*250\.000\s€/);
    expect(text("en")).toBe(
      "RONI warning: the total cost of non-investment is €250,000. Board-level attention is required.",
    );
  });
});

describe("process maturity basis", () => {
  it("renders the stored figures in each language", () => {
    const de = createTranslator({
      locale: "de",
      messages: { processGrc: deProcessGrc },
      namespace: "processGrc.maturityPage",
    });
    const en = createTranslator({
      locale: "en",
      messages: { processGrc: enProcessGrc },
      namespace: "processGrc.maturityPage",
    });
    expect(de("basis.control_effectiveness", { effective: 3, total: 4 })).toBe(
      "3 von 4 wirksam",
    );
    expect(en("basis.control_effectiveness", { effective: 3, total: 4 })).toBe(
      "3 of 4 effective",
    );
    expect(de("basis.audit_health", { count: 1 })).toBe(
      "1 offene Feststellung",
    );
    expect(en("basis.audit_health", { count: 0 })).toBe("No open findings");
  });
});
