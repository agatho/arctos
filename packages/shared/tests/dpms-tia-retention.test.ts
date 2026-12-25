import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import {
  validateTiaQuality,
  assessTransferRisk,
  ADEQUACY_COUNTRIES,
  type TiaSnapshot,
} from "../src/state-machines/dpms-tia";
import {
  decideRetention,
  validateConsentType,
  isConsentStillValid,
  type RetentionScheduleRule,
  type ConsentTypeMeta,
} from "../src/state-machines/dpms-retention";

const longAssessment = "x".repeat(250);

const validTiaSnapshot: TiaSnapshot = {
  title: "TIA AWS-EU-US Transfer",
  transferCountry: "US",
  legalBasis: "sccs",
  schremsIiAssessment: longAssessment,
  riskRating: "medium",
  supportingDocuments: "SCC-2021/914 Module 2 signed 2026-03",
  responsibleId: "dpo-uuid",
  assessmentDate: "2026-03-15",
  nextReviewDate: "2027-03-15",
};

describe("validateTiaQuality", () => {
  it("passes with full snapshot", () => {
    const blockers = validateTiaQuality(validTiaSnapshot);
    expect(blockers.filter((b) => b.severity === "error")).toHaveLength(0);
  });
  it("blocks schrems_ii_assessment too short", () => {
    const blockers = validateTiaQuality({
      ...validTiaSnapshot,
      schremsIiAssessment: "short",
    });
    expect(
      blockers.some((b) => b.code === "schrems_ii_assessment_too_short"),
    ).toBe(true);
  });
  it("warns missing responsible", () => {
    const blockers = validateTiaQuality({
      ...validTiaSnapshot,
      responsibleId: null,
    });
    const warn = blockers.find((b) => b.code === "missing_responsible");
    expect(warn?.severity).toBe("warning");
  });
});

describe("assessTransferRisk", () => {
  it("adequacy for CH", () => {
    const r = assessTransferRisk("CH");
    expect(r.hasAdequacy).toBe(true);
    expect(r.recommendedMechanism).toBe("adequacy");
  });
  it("adequacy for US (DPF)", () => {
    const r = assessTransferRisk("US");
    expect(r.hasAdequacy).toBe(true);
  });
  it("no adequacy for CN", () => {
    const r = assessTransferRisk("CN");
    expect(r.hasAdequacy).toBe(false);
    expect(r.requiresFallback).toBe(true);
    expect(r.recommendedMechanism).toBe("sccs");
  });
  it("case-insensitive", () => {
    expect(assessTransferRisk("ch").hasAdequacy).toBe(true);
    expect(assessTransferRisk(" gb ").hasAdequacy).toBe(true);
  });
});

describe("decideRetention", () => {
  const schedule: RetentionScheduleRule = {
    id: "s1",
    entityType: "customer_record",
    retentionPeriodDays: 365,
    basis: "legal_obligation",
    legalReference: "§147 HGB",
    triggerEvent: "contract_end",
    deletionStrategy: "anonymize",
  };

  it("not due yet (contract ended yesterday)", () => {
    const triggerEventAt = new Date();
    triggerEventAt.setDate(triggerEventAt.getDate() - 1);
    const d = decideRetention({ schedule, recordId: "r1", triggerEventAt });
    expect(d.shouldDelete).toBe(false);
  });

  it("overdue 10 days", () => {
    const triggerEventAt = new Date();
    triggerEventAt.setDate(triggerEventAt.getDate() - 375);
    const d = decideRetention({ schedule, recordId: "r1", triggerEventAt });
    expect(d.shouldDelete).toBe(true);
    expect(d.daysOverdue).toBeGreaterThanOrEqual(9);
  });

  it("blocked by litigation-hold", () => {
    const triggerEventAt = new Date();
    triggerEventAt.setDate(triggerEventAt.getDate() - 400);
    const d = decideRetention({
      schedule,
      recordId: "r1",
      triggerEventAt,
      activeExceptions: [
        { id: "hold1", reason: "Rechtsstreit XYZ", validUntil: null },
      ],
    });
    expect(d.shouldDelete).toBe(false);
    expect(d.blockedByException?.id).toBe("hold1");
  });

  it("expired exception doesnt block", () => {
    const triggerEventAt = new Date();
    triggerEventAt.setDate(triggerEventAt.getDate() - 400);
    const past = new Date();
    past.setDate(past.getDate() - 1);
    const d = decideRetention({
      schedule,
      recordId: "r1",
      triggerEventAt,
      activeExceptions: [
        { id: "hold1", reason: "Abgelaufen", validUntil: past },
      ],
    });
    expect(d.shouldDelete).toBe(true);
  });
});

describe("validateConsentType", () => {
  it("valid consent type", () => {
    const meta: ConsentTypeMeta = {
      name: "Newsletter",
      requiredForService: false,
      granularity: "single",
      defaultDurationDays: 365,
      canBeWithdrawnEasily: true,
    };
    const r = validateConsentType(meta);
    expect(r.valid).toBe(true);
  });

  it("flags required_for_service + bundled coupling", () => {
    const r = validateConsentType({
      name: "Alles",
      requiredForService: true,
      granularity: "bundled",
      defaultDurationDays: 365,
      canBeWithdrawnEasily: true,
    });
    expect(r.valid).toBe(false);
    expect(r.issues.some((i) => i.includes("prohibition of tying"))).toBe(true);
  });

  it("flags easy-withdraw false", () => {
    const r = validateConsentType({
      name: "Test",
      requiredForService: false,
      granularity: "single",
      defaultDurationDays: 365,
      canBeWithdrawnEasily: false,
    });
    expect(r.valid).toBe(false);
  });

  it("warns about > 2 years duration", () => {
    const r = validateConsentType({
      name: "Test",
      requiredForService: false,
      granularity: "single",
      defaultDurationDays: 1000,
      canBeWithdrawnEasily: true,
    });
    expect(r.valid).toBe(false);
  });
});

describe("isConsentStillValid", () => {
  it("valid when not withdrawn or expired", () => {
    expect(
      isConsentStillValid({
        grantedAt: new Date(),
        withdrawnAt: null,
        expiresAt: null,
      }),
    ).toBe(true);
  });
  it("invalid after withdrawal", () => {
    const past = new Date();
    past.setDate(past.getDate() - 1);
    expect(
      isConsentStillValid({
        grantedAt: new Date(),
        withdrawnAt: past,
        expiresAt: null,
      }),
    ).toBe(false);
  });
  it("invalid after expiration", () => {
    const past = new Date();
    past.setDate(past.getDate() - 1);
    expect(
      isConsentStillValid({
        grantedAt: new Date(),
        withdrawnAt: null,
        expiresAt: past,
      }),
    ).toBe(false);
  });
});

// ── [N-2 · Wave 6a] `ADEQUACY_COUNTRIES` was in the import list of this
// suite and was touched by no assertion. Adding the missing check brought out
// the finding documented in `src/types/eam-advanced.ts`: there was a second,
// shadowed list with the non-ISO code "UK".
describe("ADEQUACY_COUNTRIES — ISO 3166-1 alpha-2, and only once", () => {
  it("lists the United Kingdom as GB, not as UK", () => {
    expect(ADEQUACY_COUNTRIES.has("GB")).toBe(true);
    // "UK" is not an ISO 3166-1 alpha-2 code. If it were here, no country
    // code from the database would match it.
    expect(ADEQUACY_COUNTRIES.has("UK")).toBe(false);
  });

  it("consists exclusively of two-letter upper-case codes", () => {
    for (const code of ADEQUACY_COUNTRIES) {
      expect(code).toMatch(/^[A-Z]{2}$/);
    }
  });

  it("agrees with the decision of assessTransferRisk", () => {
    // The list and the function must not drift apart — that was exactly the
    // finding on the second copy.
    for (const code of ADEQUACY_COUNTRIES) {
      expect(assessTransferRisk(code).hasAdequacy).toBe(true);
    }
    expect(assessTransferRisk("RU").hasAdequacy).toBe(false);
  });
});

describe("country lists — exactly one declaration per name in the package", () => {
  // The actual finding was not the content but the COUNT: the same name was
  // exported twice, the star export from `types.ts` was shadowed by the
  // named export in `index.ts`, and the shadowed copy was the wrong one. An
  // assertion on the content would never have seen that — it was reading the
  // right list, after all. This one counts.
  //
  // [Wave 8c] Until now the assertion only counted `ADEQUACY_COUNTRIES`.
  // `EU_EEA_COUNTRIES` was in the same state (an array in
  // `types/eam-advanced.ts`, without users) and stayed invisible — until in
  // this wave, while fixing OP-201, a second declaration came into being and
  // restored the shadowing. So the defect was not that nobody looked, but
  // that the assertion had hard-wired ONE name. It now counts both, and new
  // lists are entered here, not written anew.
  const COUNTRY_LISTS: Array<[name: string, home: string]> = [
    ["ADEQUACY_COUNTRIES", "src/state-machines/dpms-tia.ts"],
    ["EU_EEA_COUNTRIES", "src/state-machines/dpms-tia.ts"],
  ];

  function allSourceFiles(dir: string, acc: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) allSourceFiles(p, acc);
      else if (p.endsWith(".ts") || p.endsWith(".tsx")) acc.push(p);
    }
    return acc;
  }

  const sources = allSourceFiles(join(__dirname, "../src")).map((f) => ({
    path: f.replace(/.*\/src\//, "src/"),
    content: readFileSync(f, "utf8"),
  }));

  it.each(COUNTRY_LISTS)(
    "%s is declared exactly once in packages/shared/src",
    (name, home) => {
      const hits = sources
        .filter((q) =>
          new RegExp(`^\\s*export const ${name}\\b`, "m").test(q.content),
        )
        .map((q) => q.path);
      expect(hits).toEqual([home]);
    },
  );

  it.each(COUNTRY_LISTS)(
    "%s is re-exported from the barrel by name, not only via a star export",
    (name, home) => {
      // The shadowing arises exactly where BOTH hold: a named export in
      // `index.ts` and a star export of the same file. As long as there is
      // only one declaration, the named export is the unambiguous path — and
      // this assertion pins down that it points at the home file.
      const barrel = readFileSync(join(__dirname, "../src/index.ts"), "utf8");
      const blocks = [
        ...barrel.matchAll(/export \{([\s\S]*?)\} from "([^"]+)";/g),
      ];
      const hits = blocks
        .filter(([, names]) =>
          new RegExp(`(^|[\\s,])${name}\\s*,`, "m").test(names ?? ""),
        )
        .map(([, , source]) => `src/${(source ?? "").replace(/^\.\//, "")}.ts`);
      expect(hits).toEqual([home]);
    },
  );
});
