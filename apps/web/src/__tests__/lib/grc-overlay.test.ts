/**
 * The computational core of the overlay endpoint (plan §3.3.6).
 *
 * What is checked here is what can be checked without a database — and that
 * is the part on which the domain decisions hinge: the mapping of the ten
 * ISO 19011 severity grades onto the four levels of the contract, the join
 * `process_step_risk ⋈ risk_control ⋈ process_step_control`, the roll-up of a
 * called process and — the most important block — that every field that
 * `MISSING_TODAY` lists as "not fillable today" is actually **absent** from the
 * result, instead of silently standing there with a substitute value.
 */

import { describe, it, expect } from "vitest";
import {
  buildDiagramOverlay,
  toSeverity,
  toCoverage,
  MISSING_TODAY,
  type OverlayQueryResult,
} from "@/lib/grc-overlay";

const AT = "2026-09-02T10:00:00Z";

function rows(partial: Partial<OverlayQueryResult> = {}): OverlayQueryResult {
  return {
    steps: [],
    risks: [],
    controls: [],
    riskControls: [],
    findings: [],
    assets: [],
    roles: [],
    comments: [],
    frameworks: [],
    simulation: [],
    dmn: [],
    calledProcesses: [],
    ...partial,
  };
}

const STEP = {
  id: "step-1",
  bpmnElementId: "Task_1",
  lineOfDefense: null,
  calledProcessId: null,
  raciResponsibleRoleId: null,
  raciAccountableRoleId: null,
};

function build(partial: Partial<OverlayQueryResult>) {
  return buildDiagramOverlay(rows(partial), {
    computedAt: AT,
    processId: "proc-1",
    processName: "Beschaffung",
  });
}

describe("buildDiagramOverlay", () => {
  it("returns computedAt and the process reference, even without a single step", () => {
    const out = build({});
    expect(out.computedAt).toBe(AT);
    expect(out.elements).toEqual({});
    expect(out.diagram?.processId).toBe("proc-1");
    expect(out.diagram?.processName).toBe("Beschaffung");
    // `asOf` is the reference point of every deadline calculation of the GRC layer.
    expect(out.diagram?.asOf).toBe(AT);
  });

  it("keys by BPMN element ID, not by process_step.id", () => {
    const out = build({
      steps: [STEP],
      risks: [
        {
          processStepId: "step-1",
          riskId: "r1",
          title: "Doppelzahlung",
          residualScore: 12,
          inherentScore: 20,
          ownerName: "A. Beispiel",
          treatmentStrategy: "mitigate",
        },
      ],
    });
    expect(Object.keys(out.elements)).toEqual(["Task_1"]);
    expect(out.elements["Task_1"]?.risks?.[0]).toEqual({
      id: "r1",
      title: "Doppelzahlung",
      residualScore: 12,
      inherentScore: 20,
      owner: "A. Beispiel",
      treatment: "mitigate",
    });
  });

  it("ignores rows for steps without a BPMN element ID", () => {
    const out = build({
      steps: [{ ...STEP, bpmnElementId: null }],
      findings: [
        {
          processStepId: "step-1",
          id: "f1",
          title: "x",
          severity: "major_nonconformity",
          status: "identified",
          dueAt: null,
        },
      ],
    });
    expect(out.elements).toEqual({});
  });

  describe("the join from §3.3.6 — risks[].controlIds", () => {
    const base = {
      steps: [STEP],
      risks: [
        {
          processStepId: "step-1",
          riskId: "r1",
          title: "R",
          residualScore: 9,
          inherentScore: null,
          ownerName: null,
          treatmentStrategy: null,
        },
      ],
      controls: [
        {
          processStepId: "step-1",
          controlId: "c1",
          title: "Vier-Augen-Prinzip",
          status: "effective",
          lastTestedAt: null,
          lastTestResult: null,
          lastEvidenceAt: null,
        },
      ],
    };

    it("links only controls that treat the risk AND hang on the step", () => {
      const out = build({
        ...base,
        riskControls: [{ riskId: "r1", controlId: "c1" }],
      });
      expect(out.elements["Task_1"]?.risks?.[0]?.controlIds).toEqual(["c1"]);
    });

    it("omits controlIds when the control treats the risk elsewhere", () => {
      // `risk_control` is global; a control attached to a different step
      // does not cover this step. Without the intersection the
      // coverage traffic light (F1) would be systematically too green.
      const out = build({
        ...base,
        riskControls: [{ riskId: "r1", controlId: "c-elsewhere" }],
      });
      expect(out.elements["Task_1"]?.risks?.[0]?.controlIds).toBeUndefined();
    });

    it("returns the control IDs sorted — same rows, same picture", () => {
      const out = build({
        ...base,
        controls: [
          ...base.controls,
          {
            processStepId: "step-1",
            controlId: "c0",
            title: "Freigabe",
            status: "designed",
            lastTestedAt: null,
            lastTestResult: null,
            lastEvidenceAt: null,
          },
        ],
        riskControls: [
          { riskId: "r1", controlId: "c1" },
          { riskId: "r1", controlId: "c0" },
        ],
      });
      expect(out.elements["Task_1"]?.risks?.[0]?.controlIds).toEqual([
        "c0",
        "c1",
      ]);
    });
  });

  describe("controls", () => {
    const control = {
      processStepId: "step-1",
      controlId: "c1",
      title: "Vier-Augen-Prinzip",
      status: "designed",
      lastTestedAt: null as string | null,
      lastTestResult: null as string | null,
      lastEvidenceAt: null as string | null,
    };

    it("counts only status='effective' as effective — like GET /control-coverage", () => {
      for (const [status, expected] of [
        ["effective", "effective"],
        ["ineffective", "ineffective"],
        ["designed", "untested"],
        ["implemented", "untested"],
        ["retired", "untested"],
      ] as const) {
        const out = build({
          steps: [STEP],
          controls: [{ ...control, status }],
        });
        expect(out.elements["Task_1"]?.controls?.[0]?.effectiveness).toBe(
          expected,
        );
      }
    });

    it("emits `partial` only when a test established it", () => {
      const out = build({
        steps: [STEP],
        controls: [
          {
            ...control,
            status: "implemented",
            lastTestedAt: "2026-05-01",
            lastTestResult: "partially_effective",
          },
        ],
      });
      const got = out.elements["Task_1"]?.controls?.[0];
      expect(got?.effectiveness).toBe("partial");
      expect(got?.lastTestResult).toBe("partial");
      expect(got?.lastTestedAt).toBe("2026-05-01");
    });

    it("lets an explicit status win — the test does not change it", () => {
      const out = build({
        steps: [STEP],
        controls: [
          {
            ...control,
            status: "effective",
            lastTestResult: "partially_effective",
          },
        ],
      });
      expect(out.elements["Task_1"]?.controls?.[0]?.effectiveness).toBe(
        "effective",
      );
    });

    it("omits lastEvidenceAt when no evidence exists", () => {
      const out = build({ steps: [STEP], controls: [control] });
      expect(out.elements["Task_1"]?.controls?.[0]).not.toHaveProperty(
        "lastEvidenceAt",
      );
    });
  });

  describe("findings", () => {
    it("maps the ten ISO 19011 severities onto the four contract levels", () => {
      // Without this table every value would fall to `medium` — a major
      // nonconformity would look like an observation.
      expect(toSeverity("major_nonconformity")).toBe("critical");
      expect(toSeverity("significant_nonconformity")).toBe("critical");
      expect(toSeverity("minor_nonconformity")).toBe("high");
      expect(toSeverity("insignificant_nonconformity")).toBe("high");
      expect(toSeverity("opportunity_for_improvement")).toBe("medium");
      expect(toSeverity("improvement_requirement")).toBe("medium");
      expect(toSeverity("observation")).toBe("low");
      expect(toSeverity("recommendation")).toBe("low");
      expect(toSeverity("conforming")).toBe("low");
      expect(toSeverity("positive")).toBe("low");
    });

    it("does not let an unknown value pass as an all-clear", () => {
      expect(toSeverity("whatever")).toBe("medium");
      expect(toSeverity(null)).toBe("medium");
    });

    it("takes the due date from remediation_due_date", () => {
      const out = build({
        steps: [STEP],
        findings: [
          {
            processStepId: "step-1",
            id: "f1",
            title: "Keine Freigabe dokumentiert",
            severity: "minor_nonconformity",
            status: "in_remediation",
            dueAt: "2026-09-30",
          },
        ],
      });
      expect(out.elements["Task_1"]?.findings?.[0]).toEqual({
        id: "f1",
        title: "Keine Freigabe dokumentiert",
        severity: "high",
        status: "in_progress",
        dueAt: "2026-09-30",
      });
    });

    it("counts unknown states as open, not as done", () => {
      const out = build({
        steps: [STEP],
        findings: [
          {
            processStepId: "step-1",
            id: "f1",
            title: "t",
            severity: "observation",
            status: "brand-new",
            dueAt: null,
          },
        ],
      });
      expect(out.elements["Task_1"]?.findings?.[0]?.status).toBe("open");
    });
  });

  describe("Assets", () => {
    const assetRow = {
      processStepId: "step-1",
      assetId: "a1",
      name: "SAP FI",
      protectionGoalClass: 4,
      confidentiality: 3,
      integrity: 4,
      availability: 2,
      ownerName: "IT-Betrieb",
    };

    it("translates the protection requirement class and the CIA profile", () => {
      const out = build({ steps: [STEP], assets: [assetRow] });
      expect(out.elements["Task_1"]?.assets?.[0]).toEqual({
        id: "a1",
        title: "SAP FI",
        criticality: "very_high",
        cia: "H/S/M",
        owner: "IT-Betrieb",
      });
    });

    it("omits an asset without a protection requirement instead of setting it to `low`", () => {
      const out = build({
        steps: [STEP],
        assets: [{ ...assetRow, protectionGoalClass: null }],
      });
      expect(out.elements["Task_1"]?.assets).toBeUndefined();
    });

    it("omits cia when one of the three values is missing", () => {
      const out = build({
        steps: [STEP],
        assets: [{ ...assetRow, integrity: null }],
      });
      expect(out.elements["Task_1"]?.assets?.[0]).not.toHaveProperty("cia");
    });
  });

  describe("roll-up of the call activity (§3.4/A5)", () => {
    const withCall = {
      steps: [{ ...STEP, calledProcessId: "proc-child" }],
    };

    it("computes the coverage ratio from covered and total residual risk", () => {
      const out = build({
        ...withCall,
        calledProcesses: [
          {
            processId: "proc-child",
            name: "Freigabe",
            riskCount: 3,
            maxResidualScore: 16,
            residualScoreSum: 40,
            coveredScoreSum: 10,
            openFindings: 2,
          },
        ],
      });
      expect(out.elements["Task_1"]?.calledProcess).toEqual({
        processId: "proc-child",
        name: "Freigabe",
        rollup: {
          riskCount: 3,
          maxResidualScore: 16,
          residualScoreSum: 40,
          coverageRatio: 0.25,
          openFindings: 2,
        },
      });
    });

    it("omits the ratio when there is no assessed residual risk", () => {
      // 0/0 is not full coverage, but no statement at all.
      const out = build({
        ...withCall,
        calledProcesses: [
          {
            processId: "proc-child",
            name: "Freigabe",
            riskCount: 0,
            maxResidualScore: 0,
            residualScoreSum: 0,
            coveredScoreSum: 0,
            openFindings: 0,
          },
        ],
      });
      expect(out.elements["Task_1"]?.calledProcess?.rollup).not.toHaveProperty(
        "coverageRatio",
      );
    });

    it("names the target process even without an aggregate — but then without rollup", () => {
      const out = build(withCall);
      expect(out.elements["Task_1"]?.calledProcess?.processId).toBe(
        "proc-child",
      );
      expect(out.elements["Task_1"]?.calledProcess?.rollup).toBeUndefined();
    });
  });

  it("takes R and A from custom_role, with an abbreviation for display", () => {
    const out = build({
      steps: [
        {
          ...STEP,
          raciResponsibleRoleId: "role-1",
          raciAccountableRoleId: "role-2",
        },
      ],
      roles: [
        { id: "role-1", name: "Einkauf Sachbearbeitung" },
        { id: "role-2", name: "Leitung" },
      ],
    });
    expect(out.elements["Task_1"]?.raci).toEqual({
      responsible: {
        id: "role-1",
        name: "Einkauf Sachbearbeitung",
        short: "ES",
      },
      accountable: { id: "role-2", name: "Leitung", short: "LE" },
    });
    // C and I have no DB home — they are absent instead of standing there empty.
    expect(out.elements["Task_1"]?.raci).not.toHaveProperty("consulted");
    expect(out.elements["Task_1"]?.raci).not.toHaveProperty("informed");
  });

  it("attaches simulation parameters to the BPMN ID, not the step ID", () => {
    const out = build({
      steps: [STEP],
      simulation: [
        {
          activityId: "Task_1",
          durationMostLikely: 12.5,
          costPerExecution: 4,
          executions: 1000,
        },
      ],
    });
    expect(out.elements["Task_1"]?.simulation).toEqual({
      durationMinutes: 12.5,
      costPerExecution: 4,
      executions: 1000,
    });
  });

  it("attaches a framework requirement to the step (F8, since migration 0443)", () => {
    const out = build({
      steps: [STEP],
      frameworks: [
        {
          processStepId: "step-1",
          id: "m1",
          frameworkCode: "ISO27001",
          entryCode: "A.5.1",
          entryTitle: "Richtlinien für Informationssicherheit",
          mappingStrength: "partial",
        },
      ],
    });
    expect(out.elements["Task_1"]?.frameworks?.[0]).toEqual({
      id: "m1",
      frameworkId: "ISO27001",
      frameworkName: "ISO27001",
      requirementRef: "A.5.1",
      requirementTitle: "Richtlinien für Informationssicherheit",
      coverage: "partial",
    });
  });

  it("translates `references` as a gap, not as partial coverage", () => {
    expect(toCoverage("covers")).toBe("covered");
    expect(toCoverage("partial")).toBe("partial");
    expect(toCoverage("references")).toBe("gap");
    expect(toCoverage(null)).toBe("gap");
  });

  it("omits a mapping without a requirement identifier", () => {
    const out = build({
      steps: [STEP],
      frameworks: [
        {
          processStepId: "step-1",
          id: "m1",
          frameworkCode: "ISO27001",
          entryCode: null,
          entryTitle: null,
          mappingStrength: "covers",
        },
      ],
    });
    expect(out.elements["Task_1"]?.frameworks).toBeUndefined();
  });

  it("counts comment threads and names the last author", () => {
    const out = build({
      steps: [STEP],
      comments: [
        {
          processStepId: "step-1",
          totalThreads: 3,
          openThreads: 1,
          lastAt: AT,
          lastAuthor: "B. Prüfer",
        },
      ],
    });
    expect(out.elements["Task_1"]?.comments).toEqual({
      openThreads: 1,
      totalThreads: 3,
      lastAt: AT,
      lastAuthor: "B. Prüfer",
    });
  });

  it("orders the elements stably — same input twice, same order", () => {
    const input = rows({
      steps: [
        { ...STEP, id: "s2", bpmnElementId: "Task_Z" },
        { ...STEP, id: "s1", bpmnElementId: "Task_A" },
      ],
      findings: [
        {
          processStepId: "s2",
          id: "f2",
          title: "t",
          severity: "observation",
          status: "identified",
          dueAt: null,
        },
        {
          processStepId: "s1",
          id: "f1",
          title: "t",
          severity: "observation",
          status: "identified",
          dueAt: null,
        },
      ],
    });
    const a = buildDiagramOverlay(input, { computedAt: AT, processId: "p" });
    const b = buildDiagramOverlay(input, { computedAt: AT, processId: "p" });
    expect(Object.keys(a.elements)).toEqual(["Task_A", "Task_Z"]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  /**
   * The maximally populated record: each of the ten STUFE2-E tables returns
   * a row, each existing table its columns. Exactly the case in which an
   * accidental invention becomes visible — what is missing here despite full
   * input is missing because the data does not provide it.
   *
   * [ARCTOS-FULL-2026-08-31 · OP-017] Extracted so that the mechanical
   * MISSING_TODAY guard (below) measures against the same input as the
   * guard that checks the absence. Two guards over two different
   * inputs would have left exactly the gap through which OP-017 fell.
   */
  function fullDataSet() {
    return buildDiagramOverlay(
      rows({
        steps: [
          {
            ...STEP,
            lineOfDefense: "first",
            calledProcessId: "proc-child",
            raciResponsibleRoleId: "role-1",
            stepKey: "11111111-1111-4111-8111-111111111111",
          },
        ],
        roles: [
          { id: "role-1", name: "Einkauf" },
          { id: "role-2", name: "Buchhaltung" },
        ],
        risks: [
          {
            processStepId: "step-1",
            riskId: "r1",
            title: "R",
            residualScore: 9,
            inherentScore: null,
            ownerName: null,
            treatmentStrategy: null,
          },
        ],
        controls: [
          {
            processStepId: "step-1",
            controlId: "c1",
            title: "K",
            status: "effective",
            lastTestedAt: "2026-01-01",
            lastTestResult: "effective",
            lastEvidenceAt: AT,
            isKey: true,
            ownerRoleId: "role-1",
            evidenceDueAt: AT,
          },
        ],
        riskControls: [{ riskId: "r1", controlId: "c1" }],
        raci: [{ processStepId: "step-1", roleId: "role-2", raciRole: "C" }],
        ropa: [
          {
            processStepId: "step-1",
            isProcessingActivity: true,
            purpose: "Zweck",
            legalBasis: "contract",
            retentionMonths: 6,
            retentionBasis: "§ 147 AO",
            requiresDpia: true,
            dpiaId: "dpia-1",
            dpiaStatus: "approved",
            transferThirdCountry: true,
            transferCountry: "us",
            transferSafeguard: "SCC",
          },
        ],
        dataCategories: [
          {
            processStepId: "step-1",
            id: "cat-1",
            title: "Gesundheitsdaten",
            isSpecialCategory: true,
          },
        ],
        recipients: [
          { processStepId: "step-1", id: "vendor-1", title: "CloudCo" },
        ],
        bia: [
          {
            processStepId: "step-1",
            criticality: "very_high",
            mtpdMinutes: 105,
            rtoMinutes: 60,
            rpoMinutes: 15,
            workaround: null,
            workaroundMaxDurationMinutes: null,
          },
        ],
        documents: [{ processStepId: "step-1", id: "doc-1", title: "AA-01" }],
        conformanceElements: [
          {
            processStepId: "step-1",
            matchKind: "exact",
            observedCases: 2,
            reworkLoops: 1,
          },
        ],
        // [ARCTOS-FULL-2026-08-31 · OP-004/OP-005] Incident and measure
        // also belong in the full input — otherwise the guard would check
        // their absence at a place where there never was a row.
        incidents: [
          {
            processStepId: "step-1",
            id: "inc-1",
            title: "Fehlversand einer Angebotsdatei",
            severity: "high",
            status: "contained",
            isOpen: true,
            detectedAt: AT,
            isDataBreach: true,
          },
        ],
        workItems: [
          {
            processStepId: "step-1",
            id: "wi-1",
            name: "Vier-Augen-Prinzip nachziehen",
            status: "in_treatment",
            typeKey: "control",
            dueAt: "2026-08-01T00:00:00Z",
            responsibleName: "A. Beispiel",
          },
        ],
        // [ARCTOS-FULL-2026-08-31 · OP-015] The framework mapping also
        // belongs in the maximally populated record. It was missing, and so
        // the probe on `frameworks[].frameworkName` ran into nothing: it looked
        // things up at a place where there was no row at all. A guard that
        // checks over an empty input checks nothing.
        frameworks: [
          {
            processStepId: "step-1",
            id: "fw-1",
            frameworkCode: "iso-27001",
            entryCode: "A.5.1",
            entryTitle: "Richtlinien für Informationssicherheit",
            mappingStrength: "covers",
            frameworkName: "ISO/IEC 27001:2022 Annex A",
          },
        ],
        conformanceSummary: {
          coverageRatio: 0.75,
          unmappedActivities: ["Sonderfreigabe"],
          totalTraces: 2,
          conformantTraces: 1,
        },
        lanes: [
          {
            bpmnElementId: "Lane_1",
            name: "Einkauf",
            kind: "lane",
            roleId: "role-1",
            orgUnitId: null,
            orgUnitName: null,
            vendorId: null,
            vendorName: null,
            vendorRiskClass: null,
            isExternal: false,
            thirdCountry: null,
          },
        ],
        sodRules: [
          {
            id: "sod-1",
            roleAId: "role-1",
            roleBId: "role-1",
            severity: "critical",
            rationale: null,
            frameworkRef: null,
          },
        ],
      }),
      {
        computedAt: AT,
        processId: "proc-1",
        processName: "Beschaffung",
        outage: { assetId: "asset-1" },
      },
    );
  }

  describe("MISSING_TODAY is not a claim but checked", () => {
    it("names every field with a reason", () => {
      expect(MISSING_TODAY.length).toBeGreaterThan(0);
      for (const entry of MISSING_TODAY) {
        expect(entry.field.length).toBeGreaterThan(3);
        expect(entry.reason.length).toBeGreaterThan(20);
      }
    });

    it("returns none of the fields listed there with a substitute value", () => {
      // [STUFE2-E] Followed up: the record is now **maximally** populated —
      // each of the ten new tables returns a row. That is exactly the
      // case in which an accidental invention would become visible: what is
      // missing here despite full input is missing because the data does not provide it.
      const out = fullDataSet();

      const element = out.elements["Task_1"];
      expect(element).toBeDefined();

      expect(element?.conformance).not.toHaveProperty("meanDurationMinutes");
      expect(element?.conformance).not.toHaveProperty("isBottleneck");
      expect(out.diagram?.conformance).not.toHaveProperty("deviations");
      expect(out).not.toHaveProperty("edges");
      expect(out.diagram).not.toHaveProperty("framework");
    });

    it("no longer lists a field the endpoint now returns", () => {
      // The guard against the actual danger of this list: that it stays put
      // after a schema extension and claims something is impossible
      // that has long been delivered. Named are the fields that
      // migrations 0444–0454 made fillable.
      const nowDelivered = [
        "isKey",
        "ownerRole",
        "evidenceDueAt",
        "raci.consulted",
        "elements[].ropa",
        "elements[].bia",
        "elements[].stepKey",
        "lanes",
        "diagram.sodRules",
        "diagram.outage",
      ];
      const listed = MISSING_TODAY.map((entry) => entry.field).join(" | ");
      for (const field of nowDelivered) {
        expect(
          listed.includes(field),
          `MISSING_TODAY still lists "${field}" although the endpoint returns it`,
        ).toBe(false);
      }
    });

    /* -------------------------------------------------------------- *
     * [ARCTOS-FULL-2026-08-31 · OP-017] The mechanical guard
     * -------------------------------------------------------------- */

    /**
     * For every entry of the list, a probe that **reads** the field from the
     * maximally populated record.
     *
     * The guard above is a list of names, and a list of names made
     * exactly the mistake it was meant to prevent: it did not name
     * `lastTestResult`, so the entry was allowed to claim that a field was
     * missing that is produced in the same loop as `effectiveness`. A
     * probe cannot do that: it looks it up.
     *
     * The pairing is enforced in both directions — a new entry
     * without a probe is red, a probe without an entry likewise. Thus
     * no field gets onto the list any more without someone looking once
     * whether it is really missing.
     */
    const PROBES: Readonly<
      Record<string, (out: ReturnType<typeof fullDataSet>) => unknown>
    > = {
      "elements[].conformance.meanDurationMinutes, .isBottleneck": (out) =>
        out.elements["Task_1"]?.conformance?.meanDurationMinutes ??
        out.elements["Task_1"]?.conformance?.isBottleneck,
      "diagram.conformance.deviations": (out) =>
        out.diagram?.conformance?.deviations,
      edges: (out) => out.edges,
    };

    it("has a probe for every entry and vice versa", () => {
      expect(Object.keys(PROBES).sort()).toEqual(
        MISSING_TODAY.map((entry) => entry.field).sort(),
      );
    });

    it("every probe reads nothing on the full data set — otherwise the entry is wrong", () => {
      const out = fullDataSet();
      for (const [field, probe] of Object.entries(PROBES)) {
        expect(
          probe(out),
          `MISSING_TODAY lists "${field}", but the endpoint returns it`,
        ).toBeUndefined();
      }
    });

    it("OP-004/OP-005: incident and measure come through", () => {
      const element = fullDataSet().elements["Task_1"];
      expect(element?.incidents).toEqual([
        {
          id: "inc-1",
          title: "Fehlversand einer Angebotsdatei",
          severity: "high",
          status: "contained",
          isOpen: true,
          detectedAt: AT,
          isDataBreach: true,
        },
      ]);
      expect(element?.workItems).toEqual([
        {
          id: "wi-1",
          title: "Vier-Augen-Prinzip nachziehen",
          status: "in_treatment",
          typeKey: "control",
          dueAt: "2026-08-01T00:00:00Z",
          responsible: "A. Beispiel",
        },
      ]);
    });

    it("OP-016: without a selection diagram.framework stays absent", () => {
      // The absence of a question is not a missing data point. A default
      // "the first framework the process carries" would turn the
      // sort order into an audit statement.
      expect(fullDataSet().diagram).not.toHaveProperty("framework");
    });

    it("OP-016: with a selection it is in the data set, with its display name", () => {
      const out = buildDiagramOverlay(rows({ steps: [STEP] }), {
        computedAt: AT,
        processId: "proc-1",
        framework: {
          frameworkId: "iso-27001",
          frameworkName: "ISO/IEC 27001:2022 Annex A",
          requirementRefs: ["A.5"],
        },
      });
      expect(out.diagram?.framework).toEqual({
        frameworkId: "iso-27001",
        frameworkName: "ISO/IEC 27001:2022 Annex A",
        requirementRefs: ["A.5"],
      });
    });

    it("OP-016: a code without a display name does not get an invented one", () => {
      const out = buildDiagramOverlay(rows({ steps: [STEP] }), {
        computedAt: AT,
        processId: "proc-1",
        framework: { frameworkId: "eigenes-regelwerk" },
      });
      expect(out.diagram?.framework).toEqual({
        frameworkId: "eigenes-regelwerk",
      });
      expect(out.diagram?.framework).not.toHaveProperty("frameworkName");
    });

    it("OP-016: an empty requirement list is not a selection", () => {
      // `requirementRefs: []` means "all requirements of the
      // framework" in the contract (contract.ts). Passing them through as an
      // empty list would be the same result with an additional field that looks
      // like a restriction to nothing.
      const out = buildDiagramOverlay(rows({ steps: [STEP] }), {
        computedAt: AT,
        processId: "proc-1",
        framework: { frameworkId: "iso-27001", requirementRefs: [] },
      });
      expect(out.diagram?.framework).not.toHaveProperty("requirementRefs");
    });

    it("OP-015: frameworkName comes from the catalogue, not from the code", () => {
      // Until Wave 3b the chip carried the code. `catalog.name` was available
      // all along; what was missing was the join, not the data.
      const mapping = fullDataSet().elements["Task_1"]?.frameworks?.[0];
      expect(mapping?.frameworkName).toBe("ISO/IEC 27001:2022 Annex A");
      expect(mapping?.frameworkId).toBe("iso-27001");
      expect(mapping?.requirementRef).toBe("A.5.1");
    });

    it("OP-015: without a catalogue reference the code stays — no invented name", () => {
      const out = build({
        steps: [STEP],
        frameworks: [
          {
            processStepId: "step-1",
            id: "fw-2",
            frameworkCode: "eigenes-regelwerk",
            entryCode: "3.2",
            entryTitle: null,
            mappingStrength: "covers",
            frameworkName: null,
          },
        ],
      });
      const mapping = out.elements["Task_1"]?.frameworks?.[0];
      // An abbreviation is true. Building a full name out of `eigenes-regelwerk`
      // would be guesswork — the string is a free-text field.
      expect(mapping?.frameworkName).toBe("eigenes-regelwerk");
    });

    it("OP-017: lastTestResult and lastEvidenceAt ARE returned", () => {
      // The positive counter-evidence to the removal. Both values come from
      // correlated subqueries (`control_test`, `evidence`) — derived,
      // not read from a column. Precisely because of that they are current and
      // never belonged on the list of missing fields.
      const control = fullDataSet().elements["Task_1"]?.controls?.[0];
      expect(control?.lastTestResult).toBe("passed");
      expect(control?.lastEvidenceAt).toBe(AT);
      expect(control?.lastTestedAt).toBe("2026-01-01");
    });
  });

  /* ---------------------------------------------------------------- *
   * STUFE2-E — the ten layers that live through the new tables
   * ---------------------------------------------------------------- */

  describe("Wave 3b: observed transitions (OP-012)", () => {
    it("returns the transitions as node pairs on the diagram", () => {
      const out = build({
        steps: [STEP],
        transitions: [
          {
            fromElementId: "Task_1",
            toElementId: "Task_2",
            frequency: 1234,
            probability: 0.42,
            isModelled: true,
          },
        ],
      });
      expect(out.diagram?.transitions).toEqual([
        {
          fromElementId: "Task_1",
          toElementId: "Task_2",
          frequency: 1234,
          probability: 0.42,
          isModelled: true,
        },
      ]);
    });

    it("omits a missing ratio instead of setting it to 0", () => {
      // "0 %" would mean "this path is never taken". That is something other
      // than "not computed".
      const out = build({
        steps: [STEP],
        transitions: [
          {
            fromElementId: "A",
            toElementId: "B",
            frequency: 3,
            probability: null,
            isModelled: false,
          },
        ],
      });
      expect(out.diagram?.transitions?.[0]).not.toHaveProperty("probability");
      expect(out.diagram?.transitions?.[0]?.frequency).toBe(3);
    });

    it("emits no empty field without transitions", () => {
      expect(build({ steps: [STEP] }).diagram).not.toHaveProperty(
        "transitions",
      );
    });

    it("still does NOT return `edges` — the key is missing, not the number", () => {
      // Since OP-012 the entry in MISSING_TODAY describes the key
      // (the edge identifier), no longer the number.
      const out = build({
        steps: [STEP],
        transitions: [
          {
            fromElementId: "A",
            toElementId: "B",
            frequency: 1,
            probability: 1,
            isModelled: true,
          },
        ],
      });
      expect(out).not.toHaveProperty("edges");
    });
  });

  describe("Wave 3b: KRI threshold traffic light (OP-008)", () => {
    const KRI = {
      processStepId: "step-1",
      id: "k1",
      name: "Ausfallquote",
      unit: "%",
      direction: "asc",
      value: 6.2,
      alertStatus: "red",
      trend: "worsening",
      measuredAt: AT,
      frequency: "monthly",
      hasThresholds: true,
      riskId: "r1",
    };

    it("passes direction, traffic light, trend and as-of date through", () => {
      const out = build({ steps: [STEP], kris: [KRI] });
      expect(out.elements["Task_1"]?.kris?.[0]).toEqual({
        id: "k1",
        title: "Ausfallquote",
        direction: "asc",
        alert: "red",
        trend: "worsening",
        value: 6.2,
        unit: "%",
        measuredAt: AT,
        frequency: "monthly",
        riskId: "r1",
      });
    });

    it("omits the traffic light when the thresholds are incomplete", () => {
      // Measured on the running schema: `current_alert_status` is
      // `green` although no threshold is stored. This line is the
      // difference between an early-warning signal and an all-clear derived from
      // missing data.
      const out = build({
        steps: [STEP],
        kris: [{ ...KRI, alertStatus: "green", hasThresholds: false }],
      });
      const kri = out.elements["Task_1"]?.kris?.[0];
      expect(kri).not.toHaveProperty("alert");
      // Everything else still comes through — the value has been measured after all.
      expect(kri?.value).toBe(6.2);
    });

    it("discards an indicator without a direction", () => {
      // Without a direction the value is a number without meaning: "18 % — good or
      // bad?" Assuming a direction would be guesswork.
      const out = build({
        steps: [STEP],
        kris: [{ ...KRI, direction: null }],
      });
      expect(out.elements["Task_1"]).toBeUndefined();
    });

    it("discards an indicator without a name", () => {
      const out = build({ steps: [STEP], kris: [{ ...KRI, name: null }] });
      expect(out.elements["Task_1"]).toBeUndefined();
    });

    it("omits an unknown trend instead of setting it to `stable`", () => {
      const out = build({
        steps: [STEP],
        kris: [{ ...KRI, trend: "seitwaerts" }],
      });
      expect(out.elements["Task_1"]?.kris?.[0]).not.toHaveProperty("trend");
    });
  });

  describe("Wave 3b: F17 breakdown per role (OP-010)", () => {
    const LANE = {
      bpmnElementId: "Lane_1",
      name: "Einkauf",
      kind: "lane",
      roleId: "role-1",
      orgUnitId: null,
      orgUnitName: null,
      vendorId: null,
      vendorName: null,
      vendorRiskClass: null,
      isExternal: false,
      thirdCountry: null,
    };
    const ROLES = [
      { id: "role-1", name: "Einkauf" },
      { id: "role-2", name: "Buchhaltung" },
    ];

    it("names the owning role AND the roles working in the lane", () => {
      const out = build({
        steps: [STEP],
        roles: ROLES,
        lanes: [LANE],
        laneRoles: [{ bpmnElementId: "Lane_1", roleId: "role-2" }],
        laneRatios: [
          {
            roleId: "role-1",
            memberCount: 12,
            trainedCount: 9,
            acknowledgedCount: 12,
            hasMandatoryTraining: true,
            hasMandatoryPolicy: true,
          },
          {
            roleId: "role-2",
            memberCount: 4,
            trainedCount: 4,
            acknowledgedCount: 1,
            hasMandatoryTraining: true,
            hasMandatoryPolicy: true,
          },
        ],
      });
      const q = out.lanes?.["Lane_1"]?.qualification;
      // Carrier role first, then by name.
      expect(q?.map((entry) => entry.role.id)).toEqual(["role-1", "role-2"]);
      expect(q?.[0]).toMatchObject({
        role: { id: "role-1", name: "Einkauf" },
        memberCount: 12,
        trainedCount: 9,
        acknowledgedCount: 12,
        isLaneRole: true,
      });
      expect(q?.[1]?.isLaneRole).toBe(false);
    });

    it("omits the counts where the obligation does not exist at all", () => {
      // Otherwise "0 of 12 trained" would read as a finding where in truth no
      // mandatory training exists. `0/0` is not a zero-percent rate.
      const out = build({
        steps: [STEP],
        roles: ROLES,
        lanes: [LANE],
        laneRatios: [
          {
            roleId: "role-1",
            memberCount: 12,
            trainedCount: 0,
            acknowledgedCount: 0,
            hasMandatoryTraining: false,
            hasMandatoryPolicy: true,
          },
        ],
      });
      const entry = out.lanes?.["Lane_1"]?.qualification?.[0];
      expect(entry).not.toHaveProperty("trainedCount");
      expect(entry?.acknowledgedCount).toBe(0);
    });

    it("discards a role the data set does not know", () => {
      // A UUID as a role name would be the kind of placeholder that this
      // endpoint does not produce — the same rule as for RACI and SoD.
      const out = build({
        steps: [STEP],
        roles: [],
        lanes: [LANE],
        laneRoles: [{ bpmnElementId: "Lane_1", roleId: "geist" }],
        laneRatios: [
          {
            roleId: "geist",
            memberCount: 3,
            trainedCount: 0,
            acknowledgedCount: 0,
            hasMandatoryTraining: true,
            hasMandatoryPolicy: true,
          },
        ],
      });
      expect(out.lanes?.["Lane_1"]).not.toHaveProperty("qualification");
    });

    it("discards a role without members", () => {
      const out = build({
        steps: [STEP],
        roles: ROLES,
        lanes: [LANE],
        laneRatios: [
          {
            roleId: "role-1",
            memberCount: 0,
            trainedCount: 0,
            acknowledgedCount: 0,
            hasMandatoryTraining: true,
            hasMandatoryPolicy: true,
          },
        ],
      });
      expect(out.lanes?.["Lane_1"]).not.toHaveProperty("qualification");
    });
  });

  describe("Wave 3b: incidents (F14) and measures (F16)", () => {
    it("discards an incident without a title — a UUID is not an incident", () => {
      const out = build({
        steps: [STEP],
        incidents: [
          {
            processStepId: "step-1",
            id: "inc-1",
            title: null,
            severity: "critical",
            status: "detected",
            isOpen: true,
            detectedAt: null,
            isDataBreach: null,
          },
        ],
      });
      expect(out.elements["Task_1"]).toBeUndefined();
    });

    it("turns an unknown severity into `medium`, not `low`", () => {
      // Returning a missing value as "low" would be a statement that
      // the data does not support — and it would fall through to the bottom of the traffic light.
      const out = build({
        steps: [STEP],
        incidents: [
          {
            processStepId: "step-1",
            id: "inc-1",
            title: "V",
            severity: "katastrophal",
            status: null,
            isOpen: true,
            detectedAt: null,
            isDataBreach: null,
          },
        ],
      });
      expect(out.elements["Task_1"]?.incidents?.[0]?.severity).toBe("medium");
    });

    it('distinguishes `isDataBreach: false` from "not queried"', () => {
      const queried = build({
        steps: [STEP],
        incidents: [
          {
            processStepId: "step-1",
            id: "i1",
            title: "V",
            severity: "low",
            status: null,
            isOpen: false,
            detectedAt: null,
            isDataBreach: false,
          },
        ],
      });
      expect(queried.elements["Task_1"]?.incidents?.[0]?.isDataBreach).toBe(
        false,
      );
      const notQueried = build({
        steps: [STEP],
        incidents: [
          {
            processStepId: "step-1",
            id: "i1",
            title: "V",
            severity: "low",
            status: null,
            isOpen: false,
            detectedAt: null,
            isDataBreach: null,
          },
        ],
      });
      expect(notQueried.elements["Task_1"]?.incidents?.[0]).not.toHaveProperty(
        "isDataBreach",
      );
    });

    it("omits dueAt when no deadline is set", () => {
      // No substitute date: `computeWorkItems` explicitly counts this case
      // as "without deadline" and does not hide it.
      const out = build({
        steps: [STEP],
        workItems: [
          {
            processStepId: "step-1",
            id: "wi-1",
            name: "M",
            status: "active",
            typeKey: null,
            dueAt: null,
            responsibleName: null,
          },
        ],
      });
      const item = out.elements["Task_1"]?.workItems?.[0];
      expect(item).toEqual({ id: "wi-1", title: "M", status: "active" });
      expect(item).not.toHaveProperty("dueAt");
    });
  });

  describe("STUFE2-E: the layers added later get real data", () => {
    it("RACI: a row from process_step_raci wins over the column", () => {
      const out = build({
        steps: [
          {
            ...STEP,
            raciResponsibleRoleId: "role-alt",
            raciAccountableRoleId: "role-alt",
          },
        ],
        roles: [
          { id: "role-alt", name: "Alt" },
          { id: "role-1", name: "Einkauf" },
          { id: "role-2", name: "Buchhaltung" },
          { id: "role-3", name: "Aufsicht" },
        ],
        raci: [
          { processStepId: "step-1", roleId: "role-1", raciRole: "A" },
          { processStepId: "step-1", roleId: "role-3", raciRole: "C" },
          { processStepId: "step-1", roleId: "role-2", raciRole: "C" },
          { processStepId: "step-1", roleId: "role-2", raciRole: "I" },
        ],
      });
      const raci = out.elements["Task_1"]?.raci;
      // A is in the table and wins over the column; for R there is
      // no row, so the column stays.
      expect(raci?.accountable?.id).toBe("role-1");
      expect(raci?.responsible?.id).toBe("role-alt");
      // C and I: exclusively from the table, sorted by name.
      expect(raci?.consulted?.map((role) => role.name)).toEqual([
        "Aufsicht",
        "Buchhaltung",
      ]);
      expect(raci?.informed?.map((role) => role.id)).toEqual(["role-2"]);
    });

    it("RACI: a role the data set does not know is discarded", () => {
      const out = build({
        steps: [STEP],
        roles: [],
        raci: [{ processStepId: "step-1", roleId: "geist", raciRole: "C" }],
      });
      expect(out.elements["Task_1"]).toBeUndefined();
    });

    it("control: isKey, ownerRole and evidenceDueAt come through", () => {
      const out = build({
        steps: [STEP],
        roles: [{ id: "role-1", name: "Interne Revision" }],
        controls: [
          {
            processStepId: "step-1",
            controlId: "c1",
            title: "K",
            status: "effective",
            lastTestedAt: null,
            lastTestResult: null,
            lastEvidenceAt: null,
            isKey: true,
            ownerRoleId: "role-1",
            evidenceDueAt: AT,
          },
        ],
      });
      const control = out.elements["Task_1"]?.controls?.[0];
      expect(control?.isKey).toBe(true);
      expect(control?.ownerRole?.name).toBe("Interne Revision");
      expect(control?.ownerRole?.short).toBe("IR");
      expect(control?.evidenceDueAt).toBe(AT);
    });

    it("control: an unqueried is_key column does not become false", () => {
      const out = build({
        steps: [STEP],
        controls: [
          {
            processStepId: "step-1",
            controlId: "c1",
            title: "K",
            status: "effective",
            lastTestedAt: null,
            lastTestResult: null,
            lastEvidenceAt: null,
          },
        ],
      });
      expect(out.elements["Task_1"]?.controls?.[0]).not.toHaveProperty("isKey");
    });

    it("ROPA: categories and recipients hang on the ROPA record", () => {
      const out = build({
        steps: [STEP],
        ropa: [
          {
            processStepId: "step-1",
            isProcessingActivity: true,
            purpose: "Vertragsabwicklung",
            legalBasis: "contract",
            retentionMonths: 6,
            retentionBasis: "§ 147 AO",
            requiresDpia: true,
            dpiaId: "dpia-1",
            dpiaStatus: "approved",
            transferThirdCountry: true,
            transferCountry: "us",
            transferSafeguard: "SCC 2021/914",
          },
        ],
        dataCategories: [
          {
            processStepId: "step-1",
            id: "cat-1",
            title: "Gesundheitsdaten",
            isSpecialCategory: true,
          },
        ],
        recipients: [
          { processStepId: "step-1", id: "v1", title: "CloudCo Inc." },
        ],
      });
      const ropa = out.elements["Task_1"]?.ropa;
      expect(ropa?.isProcessingActivity).toBe(true);
      expect(ropa?.retentionMonths).toBe(6);
      // ISO 3166-1 alpha-2 in upper case — the chip on the double edge shows
      // `US`, not `us`.
      expect(ropa?.transferCountry).toBe("US");
      expect(ropa?.dpiaStatus).toBe("done");
      expect(ropa?.dataCategories?.[0]?.isSpecialCategory).toBe(true);
      expect(ropa?.recipients?.[0]?.title).toBe("CloudCo Inc.");
    });

    it("ROPA: categories without a ROPA row create no personal-data reference", () => {
      // A category alone is not a determination "processing happens here".
      const out = build({
        steps: [STEP],
        dataCategories: [
          {
            processStepId: "step-1",
            id: "cat-1",
            title: "Gesundheitsdaten",
            isSpecialCategory: true,
          },
        ],
      });
      expect(out.elements["Task_1"]).toBeUndefined();
    });

    it("DPIA: a rejected impact assessment is not completed", () => {
      const out = build({
        steps: [STEP],
        ropa: [
          {
            processStepId: "step-1",
            isProcessingActivity: true,
            purpose: null,
            legalBasis: null,
            retentionMonths: null,
            retentionBasis: null,
            requiresDpia: true,
            dpiaId: "dpia-1",
            dpiaStatus: "rejected",
            transferThirdCountry: false,
            transferCountry: null,
            transferSafeguard: null,
          },
        ],
      });
      expect(out.elements["Task_1"]?.ropa?.dpiaStatus).toBe("required");
    });

    it("DPIA: without a linked record the status stays absent", () => {
      const out = build({
        steps: [STEP],
        ropa: [
          {
            processStepId: "step-1",
            isProcessingActivity: true,
            purpose: null,
            legalBasis: null,
            retentionMonths: null,
            retentionBasis: null,
            requiresDpia: true,
            dpiaId: null,
            dpiaStatus: null,
            transferThirdCountry: false,
            transferCountry: null,
            transferSafeguard: null,
          },
        ],
      });
      const ropa = out.elements["Task_1"]?.ropa;
      expect(ropa?.requiresDpia).toBe(true);
      expect(ropa).not.toHaveProperty("dpiaId");
      expect(ropa).not.toHaveProperty("dpiaStatus");
    });

    it("BIA: minutes come through, the workaround's 0 is kept", () => {
      const out = build({
        steps: [STEP],
        bia: [
          {
            processStepId: "step-1",
            criticality: "high",
            mtpdMinutes: 480,
            rtoMinutes: 240,
            rpoMinutes: 15,
            workaround: "Papierformular",
            workaroundMaxDurationMinutes: 0,
          },
        ],
      });
      const bia = out.elements["Task_1"]?.bia;
      expect(bia?.criticality).toBe("high");
      expect(bia?.rpoMinutes).toBe(15);
      // 0 means "does not carry" and is a statement — it must not
      // be dropped, otherwise the step would wrongly count as covered.
      expect(bia?.workaroundMaxDurationMinutes).toBe(0);
    });

    it("BIA: an unreadable criticality is discarded, not set to low", () => {
      const out = build({
        steps: [STEP],
        bia: [
          {
            processStepId: "step-1",
            criticality: "sehr hoch",
            mtpdMinutes: 60,
            rtoMinutes: null,
            rpoMinutes: null,
            workaround: null,
            workaroundMaxDurationMinutes: null,
          },
        ],
      });
      expect(out.elements["Task_1"]).toBeUndefined();
    });

    it("documents: title instead of identifier, a row without a title is dropped", () => {
      const out = build({
        steps: [STEP],
        documents: [
          { processStepId: "step-1", id: "d1", title: "AA-01" },
          { processStepId: "step-1", id: "d2", title: "FB-07" },
          { processStepId: "step-1", id: "d3", title: null },
        ],
      });
      expect(out.elements["Task_1"]?.documents).toEqual([
        { id: "d1", title: "AA-01" },
        { id: "d2", title: "FB-07" },
      ]);
    });

    it("lanes: owner, third country and ratios land under the element ID", () => {
      const out = build({
        steps: [STEP],
        roles: [{ id: "role-1", name: "Einkauf" }],
        lanes: [
          {
            bpmnElementId: "Lane_1",
            name: "Einkauf",
            kind: "lane",
            roleId: "role-1",
            orgUnitId: "ou-1",
            orgUnitName: "Zentraleinkauf",
            vendorId: null,
            vendorName: null,
            vendorRiskClass: null,
            isExternal: false,
            thirdCountry: null,
          },
          {
            bpmnElementId: "Pool_Ext",
            name: "Dienstleister",
            kind: "pool",
            roleId: null,
            orgUnitId: null,
            orgUnitName: null,
            vendorId: "v1",
            vendorName: "CloudCo Inc.",
            vendorRiskClass: "critical",
            isExternal: true,
            thirdCountry: "us",
          },
        ],
        laneRatios: [
          {
            roleId: "role-1",
            memberCount: 2,
            trainedCount: 1,
            acknowledgedCount: 0,
            hasMandatoryTraining: true,
            hasMandatoryPolicy: false,
          },
        ],
      });
      expect(out.lanes?.["Lane_1"]?.role?.id).toBe("role-1");
      expect(out.lanes?.["Lane_1"]?.orgUnit?.title).toBe("Zentraleinkauf");
      expect(out.lanes?.["Lane_1"]?.trainingRatio).toBe(0.5);
      // No mandatory assignment in the tenant → no rate, not "0 %".
      expect(out.lanes?.["Lane_1"]).not.toHaveProperty("acknowledgmentRatio");
      expect(out.lanes?.["Pool_Ext"]?.vendor?.riskClass).toBe("critical");
      expect(out.lanes?.["Pool_Ext"]?.thirdCountry).toBe("US");
      expect(out.lanes?.["Pool_Ext"]?.isExternal).toBe(true);
    });

    it("lanes: without members there is no ratio", () => {
      const out = build({
        steps: [STEP],
        roles: [{ id: "role-1", name: "Einkauf" }],
        lanes: [
          {
            bpmnElementId: "Lane_1",
            name: "Einkauf",
            kind: "lane",
            roleId: "role-1",
            orgUnitId: null,
            orgUnitName: null,
            vendorId: null,
            vendorName: null,
            vendorRiskClass: null,
            isExternal: false,
            thirdCountry: null,
          },
        ],
        laneRatios: [
          {
            roleId: "role-1",
            memberCount: 0,
            trainedCount: 0,
            acknowledgedCount: 0,
            hasMandatoryTraining: true,
            hasMandatoryPolicy: true,
          },
        ],
      });
      expect(out.lanes?.["Lane_1"]).not.toHaveProperty("trainingRatio");
      expect(out.lanes?.["Lane_1"]).not.toHaveProperty("acknowledgmentRatio");
    });

    it("SoD: the self-pairing survives the mapping", () => {
      const out = build({
        steps: [STEP],
        roles: [{ id: "role-1", name: "Einkauf" }],
        sodRules: [
          {
            id: "sod-1",
            roleAId: "role-1",
            roleBId: "role-1",
            severity: "critical",
            rationale: "Bestellen und Freigeben in einer Hand.",
            frameworkRef: "IDW PS 261",
          },
        ],
      });
      expect(out.diagram?.sodRules).toEqual([
        {
          id: "sod-1",
          roleAId: "role-1",
          roleBId: "role-1",
          severity: "critical",
          rationale: "Bestellen und Freigeben in einer Hand.",
          frameworkRef: "IDW PS 261",
        },
      ]);
    });

    it("SoD: a rule with an unknown role is not counted", () => {
      const out = build({
        steps: [STEP],
        roles: [{ id: "role-1", name: "Einkauf" }],
        sodRules: [
          {
            id: "sod-1",
            roleAId: "role-1",
            roleBId: "geist",
            severity: "high",
            rationale: null,
            frameworkRef: null,
          },
        ],
      });
      expect(out.diagram).not.toHaveProperty("sodRules");
    });

    it("conformance: ratio, unmapped activities and rework per step", () => {
      const out = build({
        steps: [STEP],
        conformanceElements: [
          {
            processStepId: "step-1",
            matchKind: "exact",
            observedCases: 2,
            reworkLoops: 1,
          },
        ],
        conformanceSummary: {
          coverageRatio: 0.75,
          unmappedActivities: ["Sonderfreigabe"],
          totalTraces: 2,
          conformantTraces: 1,
        },
      });
      expect(out.elements["Task_1"]?.conformance).toEqual({
        matchKind: "exact",
        observedCases: 2,
        reworkLoops: 1,
      });
      expect(out.diagram?.conformance?.coverageRatio).toBe(0.75);
      expect(out.diagram?.conformance?.unmappedActivities).toEqual([
        "Sonderfreigabe",
      ]);
      expect(out.diagram?.conformance?.conformantTraces).toBe(1);
    });

    // [ARCTOS-FULL-2026-08-31 · OP-014] The deviations as an edge pair —
    // previously `deviations` stayed empty under every input, because the only
    // source (`fitness_gaps`) carries nodes.
    it("conformance: deviating transitions come through as edge pairs", () => {
      const out = build({
        steps: [STEP],
        conformanceSummary: {
          coverageRatio: 0.9,
          unmappedActivities: [],
          totalTraces: 10,
          conformantTraces: 6,
        },
        conformanceDeviations: [
          {
            fromElementId: "Task_1",
            toElementId: "Task_3",
            frequency: 4,
            share: 0.4,
          },
          {
            fromElementId: "Task_3",
            toElementId: "Task_1",
            frequency: 9,
            share: 0.9,
          },
          // An end without an identifier: cannot be drawn, gets dropped.
          {
            fromElementId: "Task_1",
            toElementId: null,
            frequency: 7,
            share: 0.7,
          },
        ],
      });
      expect(out.diagram?.conformance?.deviations).toEqual([
        {
          fromElementId: "Task_3",
          toElementId: "Task_1",
          frequency: 9,
          share: 0.9,
        },
        {
          fromElementId: "Task_1",
          toElementId: "Task_3",
          frequency: 4,
          share: 0.4,
        },
      ]);
    });

    it("conformance: without the route's query deviations stays absent, not empty", () => {
      const out = build({
        steps: [STEP],
        conformanceSummary: {
          coverageRatio: 0.9,
          unmappedActivities: [],
          totalTraces: 10,
          conformantTraces: 6,
        },
      });
      expect(out.diagram?.conformance).not.toHaveProperty("deviations");
    });

    it("conformance: without events no ratio and therefore no heatmap", () => {
      const out = build({
        steps: [STEP],
        conformanceSummary: {
          coverageRatio: null,
          unmappedActivities: [],
          totalTraces: null,
          conformantTraces: null,
        },
      });
      expect(out.diagram).not.toHaveProperty("conformance");
    });

    it("outage scenario: only on request, with the resolved asset name", () => {
      const withoutSelection = build({ steps: [STEP] });
      expect(withoutSelection.diagram).not.toHaveProperty("outage");

      const out = buildDiagramOverlay(
        rows({
          steps: [STEP],
          assets: [
            {
              processStepId: "step-1",
              assetId: "asset-1",
              name: "SAP FI",
              protectionGoalClass: 4,
              confidentiality: 4,
              integrity: 4,
              availability: 4,
              ownerName: null,
            },
          ],
        }),
        {
          computedAt: AT,
          processId: "proc-1",
          outage: { assetId: "asset-1", elapsedMinutes: 30 },
        },
      );
      expect(out.diagram?.outage).toEqual({
        assetId: "asset-1",
        assetName: "SAP FI",
        elapsedMinutes: 30,
      });
    });

    it("stepKey is returned as soon as the column has a value", () => {
      const out = build({
        steps: [{ ...STEP, stepKey: "11111111-1111-4111-8111-111111111111" }],
      });
      expect(out.elements["Task_1"]?.stepKey).toBe(
        "11111111-1111-4111-8111-111111111111",
      );
    });
  });
});
