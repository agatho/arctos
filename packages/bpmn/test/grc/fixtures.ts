/**
 * Invented but plausible GRC data for real corpus diagrams.
 *
 * The diagrams come from `test/corpus/` — i.e. from the ARCTOS existing
 * material (seed SQL, PRDs, E2E tests) or from deliberately built hard
 * cases. The GRC data for them is invented, but chosen the way it would look
 * in a real tenant: a procurement process with an ineffective control, a
 * bank application with a service provider in a third country, a tour
 * planning whose dispatch system fails.
 *
 * All times refer to `AS_OF` — no test depends on `Date.now()`.
 */

import type {
  GrcElementData,
  GrcOverlayData,
  GrcRoleRef,
} from "../../src/grc/contract";

/** Reference point in time for all deadlines in the fixtures. */
export const AS_OF = "2026-03-01T09:00:00.000Z";

/** [ARCTOS-FULL-2026-08-31 · OP-008] Exported: the F15 tests need the same
 * time arithmetic as the fixtures, so that no test depends on
 * `Date.now()`. */
export function iso(daysFromAsOf: number): string {
  return new Date(Date.parse(AS_OF) + daysFromAsOf * 86_400_000).toISOString();
}

export const ROLES = {
  purchasing: { id: "role-einkauf", name: "Einkauf", short: "EK" },
  accounting: { id: "role-buchhaltung", name: "Buchhaltung", short: "BH" },
  management: { id: "role-leitung", name: "Bereichsleitung", short: "BL" },
  sales: { id: "role-vertrieb", name: "Vertrieb", short: "VT" },
  caseHandling: {
    id: "role-sachbearbeitung",
    name: "Sachbearbeitung",
    short: "SB",
  },
  creditDecision: {
    id: "role-genehmigung",
    name: "Kreditentscheidung",
    short: "KE",
  },
  dispatch: { id: "role-dispo", name: "Disposition", short: "DI" },
  internalAudit: { id: "role-revision", name: "Interne Revision", short: "IR" },
} satisfies Record<string, GrcRoleRef>;

function base(elements: Record<string, GrcElementData>): GrcOverlayData {
  return {
    computedAt: AS_OF,
    ttlSeconds: 300,
    elements,
    diagram: { asOf: AS_OF },
  };
}

/* ------------------------------------------------------------------ *
 * repo-prd-sales-with-gateway — "Risk & control" view
 * ------------------------------------------------------------------ */

/**
 * Sales process with a classic finding: the step "Create quote" carries a
 * high residual risk (price approval) whose only control was tested as
 * ineffective. Exactly the case for which one opens the diagram.
 */
export function salesRiskControlData(): GrcOverlayData {
  return {
    ...base({
      Task_qualify: {
        lineOfDefense: "first",
        risks: [
          {
            id: "risk-1",
            title: "Unvollständige Bedarfsaufnahme",
            residualScore: 8,
            inherentScore: 12,
            controlIds: ["ctrl-1"],
            owner: "Vertriebsleitung",
          },
        ],
        controls: [
          {
            id: "ctrl-1",
            title: "Vier-Augen-Prüfung der Anfrage",
            effectiveness: "effective",
            isKey: false,
            lastTestedAt: iso(-40),
            lastTestResult: "passed",
            lastEvidenceAt: iso(-40),
            evidenceDueAt: iso(325),
            ownerRole: ROLES.sales,
          },
        ],
        raci: { responsible: ROLES.sales, accountable: ROLES.management },
        comments: { openThreads: 2, totalThreads: 5, lastAuthor: "M. Krause" },
      },
      Gateway_1: {
        risks: [
          {
            id: "risk-2",
            title: "Fehlklassifikation qualifizierter Anfragen",
            residualScore: 6,
            controlIds: [],
          },
        ],
      },
      Task_offer: {
        lineOfDefense: "first",
        risks: [
          {
            id: "risk-3",
            title: "Angebot unter Deckungsbeitragsgrenze",
            residualScore: 16,
            inherentScore: 20,
            controlIds: ["ctrl-2"],
            owner: "Kaufmännische Leitung",
            treatment: "reduce",
          },
          {
            id: "risk-4",
            title: "Zusage nicht lieferbarer Termine",
            residualScore: 9,
            controlIds: ["ctrl-3"],
          },
        ],
        controls: [
          {
            id: "ctrl-2",
            title: "Preisfreigabe ab 50.000 €",
            effectiveness: "ineffective",
            isKey: true,
            lastTestedAt: iso(-410),
            lastTestResult: "failed",
            lastEvidenceAt: iso(-410),
            evidenceDueAt: iso(-45),
            ownerRole: ROLES.management,
          },
          {
            id: "ctrl-3",
            title: "Verfügbarkeitsprüfung im ERP",
            effectiveness: "effective",
            lastTestedAt: iso(-95),
            lastTestResult: "passed",
            lastEvidenceAt: iso(-95),
            evidenceDueAt: iso(270),
            ownerRole: ROLES.sales,
          },
        ],
        findings: [
          {
            id: "find-1",
            title: "Preisfreigabe wird umgangen",
            severity: "critical",
            status: "open",
            dueAt: iso(-12),
          },
          {
            id: "find-2",
            title: "Angebotsvorlage veraltet",
            severity: "low",
            status: "open",
            dueAt: iso(9),
          },
        ],
        raci: {
          responsible: ROLES.sales,
          accountable: ROLES.management,
          consulted: [ROLES.accounting],
        },
        comments: { openThreads: 1, totalThreads: 1, blocking: 1 },
        // [ARCTOS-FULL-2026-08-31 · OP-004] One ongoing and one closed
        // incident at the same step — the case that shows whether the layer
        // keeps the two apart.
        incidents: [
          {
            id: "inc-1",
            title: "Angebotsdatei an falschen Empfänger versandt",
            severity: "high",
            status: "contained",
            isOpen: true,
            detectedAt: iso(-6),
            isDataBreach: true,
          },
          {
            id: "inc-2",
            title: "Preisliste im Kundenportal einsehbar",
            severity: "medium",
            status: "closed",
            isOpen: false,
            detectedAt: iso(-200),
            isDataBreach: false,
          },
        ],
        // [ARCTOS-FULL-2026-08-31 · OP-005] Three measures: one overdue, one
        // due soon, one without any deadline at all. The third is the case a
        // due-date list never shows.
        workItems: [
          {
            id: "wi-1",
            title: "Freigabegrenze im ERP erzwingen",
            dueAt: iso(-12),
            status: "in_treatment",
            typeKey: "control",
            responsible: "M. Krause",
          },
          {
            id: "wi-2",
            title: "Angebotsvorlage überarbeiten",
            dueAt: iso(9),
            status: "active",
            typeKey: "audit",
          },
          {
            id: "wi-3",
            title: "Schulung Preisfreigabe",
            status: "active",
            typeKey: "risk",
          },
        ],
      },
      Task_reject: {
        lineOfDefense: "second",
        raci: { responsible: ROLES.sales },
        findings: [
          {
            id: "find-3",
            title: "Absagegründe nicht dokumentiert",
            severity: "medium",
            status: "open",
          },
        ],
      },
    }),
  };
}

/* ------------------------------------------------------------------ *
 * repo-prd-procurement — "Compliance & evidence" view
 * ------------------------------------------------------------------ */

/**
 * Procurement process before an ISO 27001 audit: two steps with fresh
 * evidence, one overdue, one with none at all — and a requirement that is
 * covered nowhere.
 */
export function procurementComplianceData(): GrcOverlayData {
  const data = base({
    Task_pr: {
      controls: [
        {
          id: "c-pr-1",
          title: "Bedarfsfreigabe durch Kostenstellenverantwortliche",
          effectiveness: "effective",
          lastTestedAt: iso(-20),
          lastTestResult: "passed",
          lastEvidenceAt: iso(-20),
          evidenceDueAt: iso(345),
          ownerRole: ROLES.management,
        },
      ],
      frameworks: [
        {
          id: "fm-1",
          frameworkId: "iso27001",
          frameworkName: "ISO/IEC 27001:2022",
          requirementRef: "A.5.19",
          requirementTitle: "Informationssicherheit in Lieferantenbeziehungen",
          coverage: "covered",
        },
      ],
      raci: { responsible: ROLES.purchasing, accountable: ROLES.management },
    },
    Task_approve_pr: {
      controls: [
        {
          id: "c-ap-1",
          title: "Freigabe nach Wertgrenze",
          effectiveness: "effective",
          isKey: true,
          lastTestedAt: iso(-330),
          lastTestResult: "partial",
          lastEvidenceAt: iso(-330),
          evidenceDueAt: iso(21),
          ownerRole: ROLES.management,
        },
      ],
      frameworks: [
        {
          id: "fm-2",
          frameworkId: "iso27001",
          frameworkName: "ISO/IEC 27001:2022",
          requirementRef: "A.5.20",
          requirementTitle: "Sicherheitsanforderungen in Lieferantenverträgen",
          coverage: "partial",
        },
      ],
      findings: [
        {
          id: "find-p1",
          title: "Wertgrenzen seit 2024 nicht angepasst",
          severity: "medium",
          status: "open",
          dueAt: iso(30),
        },
      ],
      raci: { responsible: ROLES.management },
    },
    Task_rfq: {
      controls: [
        {
          id: "c-rfq-1",
          title: "Drei-Angebote-Regel",
          effectiveness: "partial",
          lastTestedAt: iso(-500),
          lastTestResult: "failed",
          lastEvidenceAt: iso(-500),
          evidenceDueAt: iso(-135),
          ownerRole: ROLES.purchasing,
        },
      ],
      frameworks: [
        {
          id: "fm-3",
          frameworkId: "iso27001",
          frameworkName: "ISO/IEC 27001:2022",
          requirementRef: "A.5.21",
          requirementTitle: "Sicherheit in der IKT-Lieferkette",
          coverage: "gap",
        },
      ],
      comments: { openThreads: 3, totalThreads: 4 },
      raci: { responsible: ROLES.purchasing },
    },
    Task_po: {
      controls: [
        {
          id: "c-po-1",
          title: "Bestellfreigabe im ERP",
          effectiveness: "untested",
          isKey: true,
          ownerRole: ROLES.purchasing,
        },
      ],
      frameworks: [
        {
          id: "fm-4",
          frameworkId: "iso27001",
          frameworkName: "ISO/IEC 27001:2022",
          requirementRef: "A.5.20",
          requirementTitle: "Sicherheitsanforderungen in Lieferantenverträgen",
          coverage: "covered",
        },
      ],
      findings: [
        {
          id: "find-p2",
          title: "Bestellung ohne Rahmenvertrag",
          severity: "high",
          status: "open",
          dueAt: iso(-3),
        },
      ],
      raci: { responsible: ROLES.purchasing, accountable: ROLES.purchasing },
    },
  });

  return {
    ...data,
    diagram: {
      ...data.diagram,
      processName: "Beschaffung",
      framework: {
        frameworkId: "iso27001",
        frameworkName: "ISO/IEC 27001:2022",
        requirementRefs: ["A.5"],
      },
    },
  };
}

/**
 * The same procurement process, but with a segregation-of-duties rule:
 * "Place order" and "Approve PR" must not be in one hand — and here they
 * are, because both are assigned to purchasing.
 */
export function procurementSodData(): GrcOverlayData {
  const data = procurementComplianceData();
  return {
    ...data,
    elements: {
      ...data.elements,
      Task_approve_pr: {
        ...data.elements["Task_approve_pr"],
        raci: { responsible: ROLES.purchasing, accountable: ROLES.purchasing },
      },
    },
    diagram: {
      ...data.diagram,
      sodRules: [
        {
          id: "sod-1",
          roleAId: ROLES.purchasing.id,
          roleBId: ROLES.purchasing.id,
          severity: "critical",
          rationale:
            "Genehmigung und Bestellung dürfen nicht von derselben Rolle verantwortet werden.",
          frameworkRef: "IDW PS 261 / SOX 404",
        },
      ],
    },
  };
}

/* ------------------------------------------------------------------ *
 * synth-collaboration-pools-lanes — "Data protection" and "Organisation" views
 * ------------------------------------------------------------------ */

/**
 * [ARCTOS-FULL-2026-08-31 · OP-006] Cost distribution per lane (F11).
 *
 * Three activities in two lanes; one of them **without** a cost figure.
 * Exactly the case in which a share bar without a coverage figure would
 * become a claim: the review carries €2,000, the decision €8,000, and
 * "Submit application" nothing at all — so 20 % / 80 % applies to the KNOWN
 * costs, not to the costs.
 */
export function laneCostData(): GrcOverlayData {
  return base({
    Task_Bank_Pruefen: {
      simulation: {
        durationMinutes: 25,
        costPerExecution: 4,
        executions: 500,
        currency: "€",
      },
    },
    Task_Bank_Entscheiden: {
      simulation: {
        durationMinutes: 60,
        costPerExecution: 40,
        executions: 200,
        currency: "€",
      },
    },
    // Without a cost figure — deliberately.
    Task_Kunde_Antrag: {
      raci: { responsible: ROLES.sales },
    },
  });
}

/**
 * A bank's loan application with outsourced credit check: the lane
 * "Credit decision" is operated by a service provider based in the USA. The
 * application — with credit data — thereby crosses a trust boundary.
 */
export function bankPrivacyData(): GrcOverlayData {
  const data = base({
    Task_Bank_Pruefen: {
      ropa: {
        isProcessingActivity: true,
        purpose: "Prüfung der Kreditwürdigkeit",
        legalBasis: "Art. 6 Abs. 1 lit. b DSGVO (Vertragsanbahnung)",
        dataCategories: [
          { id: "dc-1", title: "Antragsdaten" },
          { id: "dc-2", title: "Bonitätsdaten" },
        ],
        retentionMonths: 120,
        retentionBasis: "§ 147 AO",
        requiresDpia: false,
      },
      comments: { openThreads: 1, totalThreads: 2 },
    },
    Task_Bank_Entscheiden: {
      ropa: {
        isProcessingActivity: true,
        purpose: "Kreditentscheidung einschließlich Scoring",
        legalBasis: "Art. 6 Abs. 1 lit. b DSGVO",
        dataCategories: [
          { id: "dc-2", title: "Bonitätsdaten" },
          {
            id: "dc-3",
            title: "Gesundheitsdaten (Restschuldversicherung)",
            isSpecialCategory: true,
          },
        ],
        retentionMonths: 6,
        retentionBasis: "Löschkonzept Ziffer 4.2",
        requiresDpia: true,
        transferThirdCountry: true,
        transferCountry: "US",
        transferSafeguard: undefined,
      },
    },
    Task_Kunde_Antrag: {
      ropa: {
        isProcessingActivity: true,
        purpose: "Antragstellung",
        dataCategories: [{ id: "dc-1", title: "Antragsdaten" }],
        retentionMonths: 24,
      },
    },
  });

  return {
    ...data,
    edges: {
      MessageFlow_1: { carriesPersonalData: true },
      MessageFlow_2: { carriesPersonalData: true },
      Flow_B2: { carriesPersonalData: true },
    },
    lanes: {
      Lane_Sachbearbeitung: {
        name: "Sachbearbeitung",
        kind: "lane",
        role: ROLES.caseHandling,
        orgUnit: { id: "ou-1", title: "Kreditbearbeitung Inland" },
        trainingRatio: 0.92,
        // [ARCTOS-FULL-2026-08-31 · OP-010] The breakdown: the carrier role
        // is at 92 % (23 of 25), the role that only works in the lane at 3 of
        // 8. Exactly the case in which the lane rate looks good and the real
        // gap lies elsewhere.
        qualification: [
          {
            role: ROLES.caseHandling,
            memberCount: 25,
            trainedCount: 23,
            acknowledgedCount: 25,
            isLaneRole: true,
          },
          {
            role: ROLES.accounting,
            memberCount: 8,
            trainedCount: 3,
            acknowledgedCount: 8,
            isLaneRole: false,
          },
        ],
      },
      Lane_Genehmigung: {
        name: "Kreditentscheidung",
        kind: "lane",
        role: ROLES.creditDecision,
        vendor: { id: "v-1", name: "ScoreWorks Inc.", riskClass: "hoch" },
        isExternal: true,
        thirdCountry: "US",
        trainingRatio: 0.61,
      },
      Participant_Bank: { name: "Bank", kind: "pool" },
      Participant_Kunde: { name: "Kunde", kind: "pool", isExternal: true },
    },
    diagram: { ...data.diagram, processName: "Kreditantrag" },
  };
}

/**
 * The same bank process under the segregation-of-duties question: according
 * to the RACI, review and decision both lie with the case handlers, although
 * the decision lies in a lane of its own — lane and responsibility
 * contradict each other, and that is exactly the finding.
 */
export function bankSodData(): GrcOverlayData {
  const data = bankPrivacyData();
  return {
    ...data,
    elements: {
      ...data.elements,
      Task_Bank_Pruefen: {
        ...data.elements["Task_Bank_Pruefen"],
        lineOfDefense: "first",
        raci: {
          responsible: ROLES.caseHandling,
          accountable: ROLES.caseHandling,
        },
        controls: [
          {
            id: "c-bank-1",
            title: "Plausibilitätsprüfung der Antragsdaten",
            effectiveness: "effective",
            ownerRole: ROLES.caseHandling,
            lastEvidenceAt: iso(-30),
          },
        ],
      },
      Task_Bank_Entscheiden: {
        ...data.elements["Task_Bank_Entscheiden"],
        raci: {
          responsible: ROLES.caseHandling,
          accountable: ROLES.caseHandling,
        },
      },
    },
    diagram: {
      ...data.diagram,
      sodRules: [
        {
          id: "sod-bank",
          roleAId: ROLES.caseHandling.id,
          roleBId: ROLES.caseHandling.id,
          severity: "high",
          rationale:
            "Antragsprüfung und Kreditentscheidung dürfen nicht in einer Hand liegen.",
          frameworkRef: "MaRisk BTO 1.1",
        },
      ],
    },
  };
}

/* ------------------------------------------------------------------ *
 * repo-seed-order-callactivity — roll-up via the call activity
 * ------------------------------------------------------------------ */

/**
 * Order processing that calls tour planning as a separate process. The
 * called process carries the actual risk — in the caller's diagram that is
 * visible nowhere today.
 */
export function orderRollupData(): GrcOverlayData {
  return base({
    Task_OA_Annahme: {
      risks: [
        {
          id: "r-oa-1",
          title: "Auftragsdaten unvollständig erfasst",
          residualScore: 6,
          controlIds: ["c-oa-1"],
        },
      ],
      controls: [
        {
          id: "c-oa-1",
          title: "Pflichtfeldprüfung im Auftragsformular",
          effectiveness: "effective",
          lastEvidenceAt: iso(-15),
          evidenceDueAt: iso(350),
          ownerRole: ROLES.sales,
        },
      ],
      raci: { responsible: ROLES.sales },
      comments: { openThreads: 1, totalThreads: 3 },
    },
    CallActivity_OA_Touren: {
      calledProcess: {
        processId: "proc-1405",
        name: "Tourenplanung",
        rollup: {
          riskCount: 3,
          maxResidualScore: 20,
          residualScoreSum: 34,
          coverageRatio: 0.35,
          openFindings: 2,
        },
      },
      raci: { responsible: ROLES.dispatch, accountable: ROLES.management },
    },
    Task_OA_Auslieferung: {
      risks: [
        {
          id: "r-oa-2",
          title: "Auslieferung ohne Empfangsbestätigung",
          residualScore: 12,
          controlIds: [],
        },
      ],
      findings: [
        {
          id: "f-oa-1",
          title: "Empfangsbestätigungen fehlen stichprobenweise",
          severity: "high",
          status: "open",
          dueAt: iso(5),
        },
      ],
      lineOfDefense: "first",
    },
  });
}

/* ------------------------------------------------------------------ *
 * repo-seed-tour-planning — outage simulation
 * ------------------------------------------------------------------ */

/**
 * Tour planning whose dispatch system fails: "Optimise route" depends on it
 * directly, "Dispatch vehicles" has a fallback procedure that lasts four
 * hours.
 */
export function tourOutageData(): GrcOverlayData {
  const data = base({
    Task_TP_Route: {
      assets: [
        {
          id: "asset-dispo",
          title: "DispoSuite",
          criticality: "very_high",
          cia: "H/H/H",
          openVulnerabilities: 2,
        },
      ],
      bia: {
        criticality: "very_high",
        mtpdMinutes: 240,
        rtoMinutes: 120,
        rpoMinutes: 15,
      },
      risks: [
        {
          id: "r-tp-1",
          title: "Routen nicht planbar bei Systemausfall",
          residualScore: 20,
          controlIds: [],
        },
      ],
      raci: { responsible: ROLES.dispatch },
    },
    Task_TP_Dispo: {
      assets: [
        { id: "asset-erp", title: "ERP", criticality: "high", cia: "H/M/M" },
      ],
      bia: {
        criticality: "high",
        mtpdMinutes: 480,
        rtoMinutes: 240,
        rpoMinutes: 60,
        workaround: "Manuelle Disposition über Telefonliste",
        workaroundMaxDurationMinutes: 240,
      },
      raci: { responsible: ROLES.dispatch, accountable: ROLES.management },
      comments: { openThreads: 2, totalThreads: 2 },
    },
    End_1405: {
      bia: { criticality: "medium", mtpdMinutes: 720 },
    },
  });

  return {
    ...data,
    diagram: {
      ...data.diagram,
      processName: "Tourenplanung",
      outage: {
        assetId: "asset-dispo",
        assetName: "DispoSuite",
        elapsedMinutes: 135,
      },
    },
  };
}

/* ------------------------------------------------------------------ *
 * synth-collaboration-pools-lanes — risk concentration per lane
 * ------------------------------------------------------------------ */

/**
 * Risks on the two bank activities. They lie in different lanes of the same
 * pool — that makes it possible to show the risk concentration per lane and
 * per pool (§3.4/A1: "A lane shows the risk concentration of its
 * activities").
 */
export function laneRiskConcentrationData(): GrcOverlayData {
  const data = base({
    Task_Bank_Pruefen: {
      risks: [
        {
          id: "r-n-2",
          title: "Antragsdaten nicht plausibilisiert",
          residualScore: 7,
          controlIds: ["c-n-2"],
        },
      ],
      controls: [
        {
          id: "c-n-2",
          title: "Plausibilitätsprüfung",
          effectiveness: "effective",
          lastEvidenceAt: iso(-10),
          evidenceDueAt: iso(355),
          ownerRole: ROLES.caseHandling,
        },
      ],
      comments: { openThreads: 1, totalThreads: 1 },
    },
    Task_Bank_Entscheiden: {
      risks: [
        {
          id: "r-n-1",
          title: "Kreditentscheidung ohne Vier-Augen-Prinzip",
          residualScore: 18,
          controlIds: ["c-n-1"],
        },
      ],
      controls: [
        {
          id: "c-n-1",
          title: "Zweitvotum ab 100.000 €",
          effectiveness: "ineffective",
          isKey: true,
          lastEvidenceAt: iso(-200),
          evidenceDueAt: iso(-20),
          ownerRole: ROLES.creditDecision,
        },
      ],
      raci: { responsible: ROLES.creditDecision },
    },
  });
  return {
    ...data,
    lanes: {
      Lane_Sachbearbeitung: {
        name: "Sachbearbeitung",
        kind: "lane",
        role: ROLES.caseHandling,
      },
      Lane_Genehmigung: {
        name: "Kreditentscheidung",
        kind: "lane",
        role: ROLES.creditDecision,
      },
    },
  };
}

/* ------------------------------------------------------------------ *
 * synth-large-flat-process — conformance and slot budget
 * ------------------------------------------------------------------ */

/**
 * 60 activities, six object kinds at once: the stress case for the slot
 * budget from §3.3.2 and at the same time the conformance heatmap with a
 * stated coverage rate.
 */
export function largeProcessData(): GrcOverlayData {
  const elements: Record<string, GrcElementData> = {};
  const edges: Record<
    string,
    { frequency?: number; observation?: "observed" | "unobserved" }
  > = {};

  for (let i = 0; i < 60; i += 1) {
    const id = `L_T${String(i)}`;
    const mapped = i % 11 !== 7;
    elements[id] = {
      ...(i % 3 === 0
        ? {
            risks: [
              {
                id: `r-l-${String(i)}`,
                title: `Verarbeitungsfehler in Schritt ${String(i + 1)}`,
                residualScore: i % 7 === 0 ? 16 : 6 + (i % 5),
                controlIds: i % 6 === 0 ? [] : [`c-l-${String(i)}`],
              },
            ],
            controls:
              i % 6 === 0
                ? []
                : [
                    {
                      id: `c-l-${String(i)}`,
                      title: `Prüfschritt ${String(i + 1)}`,
                      effectiveness: i % 9 === 0 ? "partial" : "effective",
                      lastEvidenceAt: iso(-30 - (i % 90)),
                      evidenceDueAt: iso(120 - (i % 200)),
                      ownerRole: ROLES.accounting,
                    },
                  ],
          }
        : {}),
      ...(i % 5 === 0
        ? {
            findings: [
              {
                id: `f-l-${String(i)}`,
                title: `Abweichung an Schritt ${String(i + 1)}`,
                severity: i % 10 === 0 ? "high" : "medium",
                status: "open",
                dueAt: iso(i % 10 === 0 ? -5 : 20),
              },
            ],
          }
        : {}),
      ...(i % 4 === 0 ? { comments: { openThreads: 1, totalThreads: 2 } } : {}),
      ...(i % 2 === 0
        ? {
            simulation: {
              durationMinutes: 5 + (i % 40),
              costPerExecution: 4 + (i % 25),
              executions: 800 + i * 13,
            },
          }
        : {}),
      conformance: {
        matchKind: mapped ? (i % 4 === 1 ? "normalized" : "exact") : "unmapped",
        observedCases: mapped ? 1200 - i * 7 : undefined,
        meanDurationMinutes: mapped ? 10 + ((i * 17) % 300) : undefined,
        isBottleneck: i === 23 || i === 41,
        reworkLoops: i === 12 ? 3 : undefined,
      },
      ...(i % 8 === 0
        ? {
            ropa: {
              isProcessingActivity: true,
              dataCategories: [{ id: "dc-l", title: "Kundendaten" }],
              retentionMonths: i % 16 === 0 ? 6 : 36,
            },
          }
        : {}),
      raci: {
        responsible: i % 2 === 0 ? ROLES.accounting : ROLES.purchasing,
      },
    };
  }

  for (let i = 0; i < 61; i += 1) {
    edges[`L_F${String(i)}`] = {
      frequency: i === 30 ? 0 : 1200 - i * 9,
      observation: i === 30 ? "unobserved" : "observed",
    };
  }

  return {
    computedAt: AS_OF,
    elements,
    edges,
    diagram: {
      asOf: AS_OF,
      processName: "Großer Prozess",
      conformance: {
        coverageRatio: 0.87,
        unmappedActivities: ["Schritt 8", "Schritt 19", "Schritt 30"],
        totalTraces: 12_400,
        conformantTraces: 10_100,
        deviations: [
          {
            fromElementId: "L_T3",
            toElementId: "L_T9",
            frequency: 1488,
            share: 0.12,
          },
        ],
      },
    },
  };
}

/** The same large process, but without a stated coverage rate (§3.8). */
export function largeProcessWithoutCoverage(): GrcOverlayData {
  const data = largeProcessData();
  const conformance = data.diagram?.conformance;
  return {
    ...data,
    diagram: {
      ...data.diagram,
      conformance: {
        ...conformance,
        coverageRatio: undefined,
      },
    },
  };
}

/* ------------------------------------------------------------------ *
 * repo-seed-goods-receipt — retention/deletion
 * ------------------------------------------------------------------ */

export function goodsReceiptRetentionData(): GrcOverlayData {
  return base({
    Task_WE_Annahme: {
      ropa: {
        isProcessingActivity: true,
        purpose: "Wareneingangserfassung mit Fahrerdaten",
        legalBasis: "Art. 6 Abs. 1 lit. f DSGVO",
        dataCategories: [
          { id: "dc-fahrer", title: "Fahrerdaten" },
          { id: "dc-liefer", title: "Lieferscheindaten" },
        ],
        retentionMonths: 3,
        retentionBasis: "Löschkonzept Ziffer 7.1",
      },
      documents: [{ id: "doc-1", title: "AA-WE-001 Wareneingang" }],
      comments: { openThreads: 1, totalThreads: 1 },
    },
    Task_WE_Sortierung: {
      ropa: {
        isProcessingActivity: false,
        retentionMonths: 132,
        retentionBasis: "§ 257 HGB",
      },
      documents: [{ id: "doc-2", title: "AA-WE-002 Behandlungsklassen" }],
    },
  });
}
