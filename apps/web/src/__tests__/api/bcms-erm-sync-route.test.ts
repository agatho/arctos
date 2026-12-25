// [OP-497] POST /api/v1/bcms/erm-sync — the ERM risk derived from a crisis
// scenario carries a numeric impact and a title in the organisation's
// default language.
//
// The route wrote the `crisis_severity` enum text (`level_3_crisis`) into the
// integer column `risk.inherent_impact`, and a fixed German title.
import { describe, it, expect, vi, beforeEach } from "vitest";

const withAuthMock = vi.fn();
const organisationLocaleMock = vi.fn();
let candidates: Array<Record<string, unknown>> = [];
const inserts: Array<{ text: string; values: unknown[] }> = [];

function isStringChunk(c: unknown): c is { value: string[] } {
  return (
    typeof c === "object" &&
    c !== null &&
    Array.isArray((c as { value?: unknown }).value)
  );
}

function flatten(query: { queryChunks?: unknown[] }): {
  text: string;
  values: unknown[];
} {
  let text = "";
  const values: unknown[] = [];
  for (const c of query.queryChunks ?? []) {
    if (isStringChunk(c)) text += c.value.join("");
    else {
      text += "?";
      // A bound value is either the raw value or a drizzle `Param` wrapper.
      const wrapped =
        typeof c === "object" && c !== null && "encoder" in c && "value" in c;
      values.push(wrapped ? (c as { value: unknown }).value : c);
    }
  }
  return { text, values };
}

vi.mock("@grc/db", () => {
  const toRows = (r: unknown) =>
    Array.isArray(r) ? r : ((r as { rows?: unknown[] })?.rows ?? []);
  return {
    toRows,
    firstRow: (r: unknown) => toRows(r)[0],
  };
});

vi.mock("@grc/auth", () => ({ requireModule: async () => null }));

vi.mock("@/lib/api-wrapper", () => ({
  withErrorHandler: (fn: unknown) => fn,
}));

vi.mock("@/lib/output-locale", () => ({
  organisationLocale: (orgId: string) => organisationLocaleMock(orgId),
}));

vi.mock("@/lib/api", () => ({
  withAuth: (...roles: string[]) => withAuthMock(...roles),
  withAuditContext: async (_ctx: unknown, fn: (tx: unknown) => unknown) =>
    fn({
      execute: async (query: { queryChunks?: unknown[] }) => {
        const q = flatten(query);
        if (q.text.includes("FROM erm_sync_config")) {
          return [{ score_threshold: 12 }];
        }
        if (q.text.includes("FROM crisis_scenario")) return candidates;
        if (q.text.includes("INSERT INTO risk")) {
          inserts.push(q);
          return [{ id: `risk-${inserts.length}` }];
        }
        return [];
      },
    }),
}));

import { POST } from "@/app/api/v1/bcms/erm-sync/route";

const CTX = { orgId: "org-1", userId: "user-1" };

function scenario(id: string, severity: string) {
  return {
    id,
    name: `Scenario ${id}`,
    risk_score: 16,
    likelihood: 4,
    severity_level: severity,
  };
}

async function sync() {
  const res = await (POST as (req: Request) => Promise<Response>)(
    new Request("http://localhost/api/v1/bcms/erm-sync", { method: "POST" }),
  );
  return {
    status: res.status,
    body: (await res.json()) as {
      data: { syncedCount: number; items: Array<{ title: string }> };
    },
  };
}

/** The values of the INSERT in placeholder order. */
function insertValues(i: number) {
  const v = inserts[i]!.values;
  // org_id, title, description, likelihood, impact, created_by
  return {
    title: v[1],
    description: v[2],
    likelihood: v[3],
    impact: v[4],
    createdBy: v[5],
  };
}

beforeEach(() => {
  withAuthMock.mockReset();
  withAuthMock.mockResolvedValue(CTX);
  organisationLocaleMock.mockReset();
  organisationLocaleMock.mockResolvedValue("de");
  candidates = [];
  inserts.length = 0;
});

describe("POST /api/v1/bcms/erm-sync (OP-497)", () => {
  it("writes the numeric ERM impact of each crisis severity level", async () => {
    candidates = [
      scenario("a", "level_1_incident"),
      scenario("b", "level_2_emergency"),
      scenario("c", "level_3_crisis"),
      scenario("d", "level_4_catastrophe"),
    ];
    const { status, body } = await sync();
    expect(status).toBe(200);
    expect(body.data.syncedCount).toBe(4);
    const impacts = inserts.map((_, i) => insertValues(i).impact);
    expect(impacts).toEqual([2, 3, 4, 5]);
    for (const impact of impacts) expect(typeof impact).toBe("number");
    expect(insertValues(0).likelihood).toBe(4);
  });

  it("titles the risk in German for a German organisation", async () => {
    candidates = [scenario("a", "level_3_crisis")];
    const { body } = await sync();
    expect(organisationLocaleMock).toHaveBeenCalledWith("org-1");
    expect(insertValues(0).title).toBe("BC-Risiko: Scenario a");
    expect(String(insertValues(0).description)).toContain(
      "Automatisch aus dem BCMS-Krisenszenario",
    );
    expect(body.data.items[0]!.title).toBe("BC-Risiko: Scenario a");
  });

  it("titles the risk in English for an English organisation", async () => {
    organisationLocaleMock.mockResolvedValue("en");
    candidates = [scenario("a", "level_1_incident")];
    const { body } = await sync();
    expect(insertValues(0).title).toBe("BC risk: Scenario a");
    expect(String(insertValues(0).description)).toContain(
      "Synchronised automatically from the BCMS crisis scenario",
    );
    expect(body.data.items[0]!.title).toBe("BC risk: Scenario a");
  });

  // [OP-538] The INSERT named `inherent_score`, which risk does not have:
  // Postgres rejected every sync (42703). The score is computed by
  // compute_risk_scores() from likelihood x impact.
  it("names only columns risk has and leaves the score to the trigger", async () => {
    candidates = [scenario("a", "level_3_crisis")];
    const { status } = await sync();
    expect(status).toBe(200);
    const text = inserts[0]!.text;
    expect(text).not.toMatch(/inherent_score/);
    expect(text).not.toMatch(/risk_score_inherent/);
    const columns = text
      .slice(text.indexOf("(") + 1, text.indexOf(")"))
      .split(",")
      .map((c) => c.trim());
    expect(columns).toEqual([
      "id",
      "org_id",
      "title",
      "description",
      "risk_source",
      "risk_category",
      "status",
      "inherent_likelihood",
      "inherent_impact",
      "created_by",
      "created_at",
      "updated_at",
    ]);
    expect(insertValues(0).createdBy).toBe("user-1");
  });

  it("takes the likelihood from the scenario, else from its risk score", async () => {
    candidates = [
      // Own likelihood wins.
      { ...scenario("a", "level_2_emergency"), likelihood: 2, risk_score: 6 },
      // No likelihood: 15 / impact 5 (catastrophe) = 3.
      {
        ...scenario("b", "level_4_catastrophe"),
        likelihood: null,
        risk_score: 15,
      },
      // Neither: the middle of the scale.
      {
        ...scenario("c", "level_1_incident"),
        likelihood: null,
        risk_score: null,
      },
    ];
    await sync();
    expect(inserts.map((_, i) => insertValues(i).likelihood)).toEqual([
      2, 3, 3,
    ]);
    expect(inserts.map((_, i) => insertValues(i).impact)).toEqual([3, 5, 2]);
  });

  it("syncs nothing when no scenario reaches the threshold", async () => {
    const { body } = await sync();
    expect(body.data.syncedCount).toBe(0);
    expect(inserts).toEqual([]);
  });
});
