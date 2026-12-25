/**
 * The layer catalogue — this is where the computation kernels become visible
 * signals.
 *
 * Each layer carries in `feature` the number of the function from Plan §3.12
 * or of the object group from §3.4/§3.5 that it implements. The priorities
 * have been thought through once and sit together in one table (see
 * `PRIORITY`), so that conflicts do not have to be looked up in fifteen files.
 */

import type { BpmnConnection, BpmnShape } from "../draw/types";
import {
  DEFAULT_BPMN_TEXT,
  type BpmnText,
  type BpmnTextKey,
} from "../i18n/text";
import {
  computeCoverage,
  type CoverageStage,
  computeEvidence,
  computeFindings,
  computeIncidents,
  computeKri,
  computeLaneCosts,
  computeWorkItems,
  WORK_ITEM_DUE_SOON_DAYS,
  type LaneCostResult,
  computeFrameworkElement,
  computeRetention,
  daysBetween,
  KRI_STALE_FACTOR,
  personalDataStage,
  riskLevel,
  rollupRisk,
  SHORT_RETENTION_MONTHS,
} from "./analysis";
import type {
  GrcLaneQualification,
  GrcLineOfDefense,
  GrcObjectRef,
  GrcValidationFinding,
} from "./contract";
import { isContainer, laneOf } from "./graph";
import type {
  GrcFilter,
  GrcLayer,
  GrcLayerContext,
  GrcLegendEntry,
} from "./layers";
import { formatMinutes } from "./outage";
import type {
  GrcDiagramSignal,
  GrcEdgeSignal,
  GrcElementSignal,
} from "./slots";
import { severityWord } from "./sod";
import { formatNumber, formatPercent, quoted } from "./text";
import { EDGE_DECORATION, TONE_GLYPH, type GrcTone } from "./tokens";

/**
 * Priority order of the layers (§3.3.2).
 *
 * Guiding idea: what reports a *finding* beats what reports a *state*; what is
 * being explicitly simulated right now (outage) beats everything, because the
 * user asked for exactly that.
 */
export const PRIORITY = {
  // [ARCTOS-FULL-2026-08-31 · OP-011] Above everything, but only in the
  // "Modelling" view: a document that a third-party tool can no longer read
  // makes every domain statement about it moot. In the eight other views the
  // layer is not active at all — nobody draws there.
  validation: 99,
  outage: 98,
  sod: 95,
  // [ARCTOS-FULL-2026-08-31 · OP-004] An incident is a risk that has already
  // materialised. It beats every coverage statistic: that a control is
  // recorded as effective is the less urgent piece of information at a step
  // where an incident is currently running.
  incident: 92,
  controlCoverage: 90,
  evidence: 88,
  privacy: 86,
  risk: 85,
  conformance: 84,
  bcm: 82,
  finding: 80,
  // [ARCTOS-FULL-2026-08-31 · OP-008] The indicator sits BELOW what has
  // already happened (incident, risk, finding) and above the framework
  // mapping. It is an early-warning signal: it says what COULD happen. Where
  // something that HAS happened sits next to it, that is the more urgent
  // information — and the collector badge names it nonetheless.
  kri: 77,
  // [ARCTOS-FULL-2026-08-31 · OP-005] The open action sits directly below the
  // finding it usually arises from — and above the control whose state it is
  // currently changing.
  workItem: 79,
  control: 78,
  framework: 76,
  controlTest: 74,
  dpia: 72,
  dataCategory: 70,
  callActivity: 66,
  lineOfDefense: 62,
  asset: 58,
  raci: 54,
  retention: 46,
  operations: 40,
  // [ARCTOS-FULL-2026-08-31 · OP-006] The share bar does not share a slot
  // with a badge — it has its own (lane footer). The priority only decides
  // which of two footer layers wins; today there is exactly one. It sits next
  // to `operations` because both read the same source.
  cost: 39,
  trustBoundary: 36,
  comments: 30,
} as const;

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

function nameOf(element: BpmnShape | BpmnConnection): string {
  const name = element.businessObject.name;
  return typeof name === "string" && name !== "" ? name : element.id;
}

function isShape(element: BpmnShape | BpmnConnection): element is BpmnShape {
  return !Array.isArray((element as BpmnConnection).waypoints);
}

const ACTIVITY_TYPES = new Set([
  "bpmn:Task",
  "bpmn:UserTask",
  "bpmn:ServiceTask",
  "bpmn:SendTask",
  "bpmn:ReceiveTask",
  "bpmn:ManualTask",
  "bpmn:ScriptTask",
  "bpmn:BusinessRuleTask",
  "bpmn:SubProcess",
  "bpmn:Transaction",
  "bpmn:AdHocSubProcess",
  "bpmn:CallActivity",
]);

/** Elements to which GRC objects can be attached in domain terms. */
export function carriesGrcData(shape: BpmnShape): boolean {
  return (
    ACTIVITY_TYPES.has(shape.type) ||
    shape.type.endsWith("Gateway") ||
    shape.type === "bpmn:Lane" ||
    shape.type === "bpmn:Participant" ||
    shape.type === "bpmn:DataObjectReference" ||
    shape.type === "bpmn:DataStoreReference"
  );
}

function refs(items: readonly GrcObjectRef[]): readonly GrcObjectRef[] {
  return items.map((item) => ({ id: item.id, title: item.title }));
}

/** Legend rows from `[tone, key]` pairs, with the tone's own glyph. */
function legendOf(
  text: BpmnText,
  rows: readonly (readonly [GrcTone, BpmnTextKey])[],
): GrcLegendEntry[] {
  return rows.map(([tone, key]) => ({
    tone,
    glyph: TONE_GLYPH[tone],
    text: text.t(key),
  }));
}

function percent(value: number, text: BpmnText): string {
  return formatPercent(value, text);
}

/* ------------------------------------------------------------------ *
 * F1 — Control coverage heatmap (shape coding)
 * ------------------------------------------------------------------ */

const COVERAGE_TONE: Record<string, GrcTone> = {
  none: "neutral",
  full: "ok",
  partial: "warn",
  uncovered: "critical",
};

export const controlCoverageLayer: GrcLayer = {
  id: "control-coverage",
  titleKey: "grc.controlCoverage.title",
  feature: "F1",
  priority: PRIORITY.controlCoverage,

  forShape(shape, context) {
    if (!carriesGrcData(shape)) {
      return [];
    }
    const coverage = computeCoverage(context.data.elements[shape.id]);
    const inherited = inheritedCoverage(context, shape.id);
    const stage =
      coverage.riskCount > 0 ? coverage.stage : (inherited?.stage ?? "none");
    if (stage === "none") {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const ratio = coverage.riskCount > 0 ? coverage.ratio : inherited?.ratio;
    return [
      {
        kind: "shape",
        tone: COVERAGE_TONE[stage] ?? "neutral",
        hatch:
          stage === "uncovered"
            ? "heavy"
            : stage === "partial"
              ? "light"
              : "none",
        value: ratio === undefined ? undefined : percent(ratio, context.text),
        describe,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const text = context.text;
    const coverage = computeCoverage(context.data.elements[element.id]);
    if (coverage.riskCount === 0) {
      // A call activity without risks of its own inherits the coverage of its
      // target process: a process that calls an uncontrolled sub-process is
      // not controlled itself (§3.4/A5).
      const inherited = inheritedCoverage(context, element.id);
      if (!inherited) {
        return undefined;
      }
      return text.t("grc.controlCoverage.describe.inherited", {
        ratio: percent(inherited.ratio, text),
        name: inherited.name,
      });
    }
    const head =
      coverage.ratio === undefined
        ? text.t("grc.controlCoverage.describe.notComputable")
        : text.t("grc.controlCoverage.describe.ratio", {
            ratio: percent(coverage.ratio, text),
          });
    const uncovered =
      coverage.uncoveredRisks.length === 0
        ? text.t("grc.controlCoverage.describe.allCovered")
        : text.count(
            "grc.controlCoverage.describe.uncovered",
            coverage.uncoveredRisks.length,
            {
              risks: coverage.uncoveredRisks
                .map((risk) =>
                  text.t("grc.controlCoverage.describe.uncoveredRisk", {
                    title: risk.title,
                    score: risk.residualScore,
                  }),
                )
                .join(", "),
            },
          );
    return `${head}; ${uncovered}.`;
  },

  legend(context) {
    return legendOf(context.text, [
      ["neutral", "grc.controlCoverage.legend.none"],
      ["ok", "grc.controlCoverage.legend.full"],
      ["warn", "grc.controlCoverage.legend.partial"],
      ["critical", "grc.controlCoverage.legend.uncovered"],
    ]);
  },
};

/** Coverage that a call activity inherits from its target process. */
function inheritedCoverage(
  context: GrcLayerContext,
  elementId: string,
): { ratio: number; stage: CoverageStage; name: string } | undefined {
  const called = context.data.elements[elementId]?.calledProcess;
  const ratio = called?.rollup?.coverageRatio;
  if (!called || ratio === undefined) {
    return undefined;
  }
  return {
    ratio,
    stage: ratio >= 1 ? "full" : ratio <= 0 ? "uncovered" : "partial",
    name: called.name,
  };
}

/* ------------------------------------------------------------------ *
 * Controls as a badge (slot TL)
 * ------------------------------------------------------------------ */

export const controlLayer: GrcLayer = {
  id: "control",
  titleKey: "grc.control.title",
  feature: "A2",
  priority: PRIORITY.control,

  forShape(shape, context) {
    const controls = context.data.elements[shape.id]?.controls ?? [];
    if (controls.length === 0) {
      return [];
    }
    const effective = controls.filter(
      (control) => control.effectiveness === "effective",
    ).length;
    const tone: GrcTone =
      effective === controls.length
        ? "ok"
        : effective === 0
          ? "critical"
          : "warn";
    const describe = this.describe(shape, context);
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "TL",
            text: `${String(effective)}/${String(controls.length)}`,
            tone,
            refs: refs(controls),
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const controls = context.data.elements[element.id]?.controls ?? [];
    if (controls.length === 0) {
      return undefined;
    }
    const effective = controls.filter(
      (control) => control.effectiveness === "effective",
    ).length;
    const keys = controls.filter((control) => control.isKey === true).length;
    const text = context.text;
    return (
      `${text.count("grc.control.describe.count", controls.length)}, ` +
      text.t("grc.control.describe.effective", { n: effective }) +
      (keys > 0 ? `, ${text.count("grc.control.describe.keys", keys)}` : "") +
      "."
    );
  },
};

/* ------------------------------------------------------------------ *
 * F2 — Risk traffic light with roll-up (slot TR)
 * ------------------------------------------------------------------ */

const RISK_TONE: Record<string, GrcTone> = {
  high: "critical",
  medium: "warn",
  low: "ok",
};

export const riskLayer: GrcLayer = {
  id: "risk",
  titleKey: "grc.risk.title",
  feature: "F2",
  priority: PRIORITY.risk,

  forShape(shape, context) {
    if (!carriesGrcData(shape)) {
      return [];
    }
    const profile = rollupRisk(context.graph, context.data, shape);
    if (profile.count === 0) {
      return [];
    }
    const describe = this.describe(shape, context);
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "TR",
            text: `${String(profile.count)}·${String(profile.maxResidual)}${
              profile.origin === "own" ? "" : "»"
            }`,
            tone: RISK_TONE[riskLevel(profile.maxResidual)] ?? "ok",
            refs: refs(context.data.elements[shape.id]?.risks ?? []),
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const profile = rollupRisk(context.graph, context.data, element);
    if (profile.count === 0) {
      return undefined;
    }
    const text = context.text;
    const level = riskLevel(profile.maxResidual);
    const word = text.t(
      level === "high"
        ? "grc.risk.level.high"
        : level === "medium"
          ? "grc.risk.level.medium"
          : "grc.risk.level.low",
    );
    const inherited =
      profile.origin === "own"
        ? ""
        : ` ${text.t("grc.risk.describe.inherited", {
            sources: profile.inheritedFrom.join(", "),
          })}`;
    return (
      text.count("grc.risk.describe.summary", profile.count, {
        max: profile.maxResidual,
        level: word,
        sum: profile.sumResidual,
      }) + inherited
    );
  },

  legend(context) {
    return [
      ...legendOf(context.text, [
        ["critical", "grc.risk.legend.high"],
        ["warn", "grc.risk.legend.medium"],
        ["ok", "grc.risk.legend.low"],
      ]),
      {
        tone: "info",
        glyph: "»",
        text: context.text.t("grc.risk.legend.inherited"),
      },
    ];
  },
};

/* ------------------------------------------------------------------ *
 * A3 — Findings with a due date (slot BR)
 * ------------------------------------------------------------------ */

export const findingLayer: GrcLayer = {
  id: "finding",
  titleKey: "grc.finding.title",
  feature: "A3",
  priority: PRIORITY.finding,

  forShape(shape, context) {
    const result = computeFindings(
      context.data.elements[shape.id],
      context.asOf,
    );
    if (result.stage === "none") {
      return [];
    }
    const describe = this.describe(shape, context);
    const tone: GrcTone =
      result.stage === "overdue"
        ? "critical"
        : result.stage === "due"
          ? "warn"
          : "info";
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "BR",
            text: context.text.t("grc.finding.badge", { n: result.open }),
            tone,
            refs: refs(result.items),
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const result = computeFindings(
      context.data.elements[element.id],
      context.asOf,
    );
    if (result.stage === "none") {
      return undefined;
    }
    const text = context.text;
    const parts = [text.count("grc.finding.describe.open", result.open)];
    if (result.overdue > 0) {
      parts.push(text.t("grc.finding.describe.overdue", { n: result.overdue }));
    }
    if (result.dueSoon > 0) {
      parts.push(text.t("grc.finding.describe.dueSoon", { n: result.dueSoon }));
    }
    if (result.critical > 0) {
      parts.push(
        text.t("grc.finding.describe.critical", { n: result.critical }),
      );
    }
    return `${parts.join(", ")}.`;
  },
};

/* ------------------------------------------------------------------ *
 * A4 — Line of Defense (left edge)
 * ------------------------------------------------------------------ */

const LOD_LABEL: Record<GrcLineOfDefense, BpmnTextKey> = {
  first: "grc.lineOfDefense.first",
  second: "grc.lineOfDefense.second",
  third: "grc.lineOfDefense.third",
  oversight: "grc.lineOfDefense.oversight",
};

const LOD_TONE: Record<GrcLineOfDefense, GrcTone> = {
  first: "info",
  second: "accent",
  third: "ok",
  oversight: "neutral",
};

export const lineOfDefenseLayer: GrcLayer = {
  id: "line-of-defense",
  titleKey: "grc.lineOfDefense.title",
  feature: "A4",
  priority: PRIORITY.lineOfDefense,

  forShape(shape, context) {
    const lod = context.data.elements[shape.id]?.lineOfDefense;
    if (!lod) {
      return [];
    }
    const label = context.text.t(LOD_LABEL[lod]);
    return [
      {
        kind: "stripe",
        tone: LOD_TONE[lod],
        label,
        describe: `${label}.`,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const lod = context.data.elements[element.id]?.lineOfDefense;
    return lod ? `${context.text.t(LOD_LABEL[lod])}.` : undefined;
  },
};

/* ------------------------------------------------------------------ *
 * B2 — RACI (Slot BL)
 * ------------------------------------------------------------------ */

export const raciLayer: GrcLayer = {
  id: "raci",
  titleKey: "grc.raci.title",
  feature: "B2",
  priority: PRIORITY.raci,

  forShape(shape, context) {
    const raci = context.data.elements[shape.id]?.raci;
    if (!raci?.responsible && !raci?.accountable) {
      return [];
    }
    const describe = this.describe(shape, context);
    const short = [
      raci.responsible
        ? `R:${raci.responsible.short ?? initials(raci.responsible.name)}`
        : "",
      raci.accountable
        ? `A:${raci.accountable.short ?? initials(raci.accountable.name)}`
        : "",
    ]
      .filter((part) => part !== "")
      .join(" ");
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "BL",
            text: short,
            tone: "neutral",
            glyph: "",
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const raci = context.data.elements[element.id]?.raci;
    if (!raci) {
      return undefined;
    }
    const text = context.text;
    const parts: string[] = [];
    if (raci.responsible) {
      parts.push(
        text.t("grc.raci.describe.responsible", {
          name: raci.responsible.name,
        }),
      );
    }
    if (raci.accountable) {
      parts.push(
        text.t("grc.raci.describe.accountable", {
          name: raci.accountable.name,
        }),
      );
    }
    if (raci.consulted && raci.consulted.length > 0) {
      parts.push(
        text.t("grc.raci.describe.consulted", {
          names: raci.consulted.map((role) => role.name).join(", "),
        }),
      );
    }
    if (raci.informed && raci.informed.length > 0) {
      parts.push(
        text.t("grc.raci.describe.informed", {
          names: raci.informed.map((role) => role.name).join(", "),
        }),
      );
    }
    return parts.length === 0 ? undefined : `${parts.join(". ")}.`;
  },
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
    .slice(0, 3);
}

/* ------------------------------------------------------------------ *
 * A5 — Call activity with roll-up (slot BL)
 * ------------------------------------------------------------------ */

export const callActivityLayer: GrcLayer = {
  id: "call-activity",
  titleKey: "grc.callActivity.title",
  feature: "A5",
  priority: PRIORITY.callActivity,

  forShape(shape, context) {
    const called = context.data.elements[shape.id]?.calledProcess;
    if (!called) {
      return [];
    }
    const describe = this.describe(shape, context);
    const uncontrolled =
      called.rollup?.coverageRatio !== undefined &&
      called.rollup.coverageRatio < 1;
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "BL",
            text: `» ${truncate(called.name, 14)}`,
            tone: uncontrolled ? "warn" : "info",
            glyph: "",
            refs: [{ id: called.processId, title: called.name }],
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const called = context.data.elements[element.id]?.calledProcess;
    if (!called) {
      return undefined;
    }
    const text = context.text;
    const rollup = called.rollup;
    const calls = text.t("grc.callActivity.describe.calls", {
      name: called.name,
    });
    if (!rollup) {
      return calls;
    }
    return (
      `${calls} ` +
      text.t("grc.callActivity.describe.rollup", {
        risks: rollup.riskCount,
        max: rollup.maxResidualScore,
      }) +
      (rollup.coverageRatio === undefined
        ? ""
        : `, ${text.t("grc.callActivity.describe.coverage", {
            ratio: percent(rollup.coverageRatio, text),
          })}`) +
      (rollup.openFindings
        ? `, ${text.t("grc.callActivity.describe.openFindings", {
            n: rollup.openFindings,
          })}`
        : "") +
      "."
    );
  },
};

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/* ------------------------------------------------------------------ *
 * F4 — Evidence due dates (shape coding + slot BL)
 * ------------------------------------------------------------------ */

const EVIDENCE_TONE: Record<string, GrcTone> = {
  fresh: "ok",
  due: "warn",
  overdue: "critical",
  never: "critical",
};

const EVIDENCE_WORD: Record<string, BpmnTextKey> = {
  fresh: "grc.evidence.stage.fresh",
  due: "grc.evidence.stage.due",
  overdue: "grc.evidence.stage.overdue",
  never: "grc.evidence.stage.never",
};

function evidenceWord(stage: string, text: BpmnText): string | undefined {
  const key = EVIDENCE_WORD[stage];
  return key === undefined ? undefined : text.t(key);
}

export const evidenceLayer: GrcLayer = {
  id: "evidence",
  titleKey: "grc.evidence.title",
  feature: "F4",
  priority: PRIORITY.evidence,

  forShape(shape, context) {
    const element = context.data.elements[shape.id];
    if (!element?.controls || element.controls.length === 0) {
      return [];
    }
    const result = computeEvidence(element, context.asOf);
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const tone = EVIDENCE_TONE[result.stage] ?? "neutral";
    return [
      {
        kind: "shape",
        tone,
        hatch:
          result.stage === "never"
            ? "heavy"
            : result.stage === "overdue"
              ? "medium"
              : result.stage === "due"
                ? "light"
                : "none",
        value: evidenceWord(result.stage, context.text),
        describe,
      },
      {
        kind: "badge",
        slot: "BL",
        text:
          result.stage === "never"
            ? context.text.t("grc.evidence.badge.never")
            : result.daysUntilDue === undefined
              ? context.text.t("grc.evidence.badge.days", {
                  n: result.ageDays ?? 0,
                })
              : context.text.t("grc.evidence.badge.days", {
                  n: `${result.daysUntilDue < 0 ? "-" : ""}${String(
                    Math.abs(result.daysUntilDue),
                  )}`,
                }),
        tone,
        describe,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const data = context.data.elements[element.id];
    if (!data?.controls || data.controls.length === 0) {
      return undefined;
    }
    const text = context.text;
    const result = computeEvidence(data, context.asOf);
    if (result.stage === "never") {
      return text.count(
        "grc.evidence.describe.never",
        result.withoutEvidence.length,
        {
          controls: result.withoutEvidence
            .map((control) => quoted(control.title, text))
            .join(", "),
        },
      );
    }
    const due =
      result.daysUntilDue === undefined
        ? ""
        : result.daysUntilDue < 0
          ? `, ${text.t("grc.evidence.describe.overdueSince", {
              n: -result.daysUntilDue,
            })}`
          : `, ${text.t("grc.evidence.describe.dueIn", {
              n: result.daysUntilDue,
            })}`;
    const age =
      result.ageDays === undefined
        ? ""
        : `, ${text.t("grc.evidence.describe.age", { n: result.ageDays })}`;
    return `${text.t("grc.evidence.describe.stage", {
      stage: evidenceWord(result.stage, text) ?? "",
    })}${due}${age}.`;
  },

  legend(context) {
    return legendOf(context.text, [
      ["ok", "grc.evidence.legend.fresh"],
      ["warn", "grc.evidence.legend.due"],
      ["critical", "grc.evidence.legend.overdue"],
    ]);
  },
};

/* ------------------------------------------------------------------ *
 * F13 — Control test result (slot TR)
 * ------------------------------------------------------------------ */

export const controlTestLayer: GrcLayer = {
  id: "control-test",
  titleKey: "grc.controlTest.title",
  feature: "F13",
  priority: PRIORITY.controlTest,

  forShape(shape, context) {
    const controls = context.data.elements[shape.id]?.controls ?? [];
    const tested = controls.filter((control) => control.lastTestResult);
    if (tested.length === 0) {
      return [];
    }
    const failed = tested.filter(
      (control) => control.lastTestResult === "failed",
    ).length;
    const partial = tested.filter(
      (control) => control.lastTestResult === "partial",
    ).length;
    const describe = this.describe(shape, context);
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "TR",
            text: `${String(tested.length - failed - partial)}/${String(tested.length)}`,
            tone: failed > 0 ? "critical" : partial > 0 ? "warn" : "ok",
            refs: refs(tested),
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const controls = context.data.elements[element.id]?.controls ?? [];
    const tested = controls.filter((control) => control.lastTestResult);
    if (tested.length === 0) {
      return undefined;
    }
    const failed = tested.filter(
      (control) => control.lastTestResult === "failed",
    );
    const text = context.text;
    return (
      text.t("grc.controlTest.describe.summary", {
        tested: tested.length,
        passed: tested.filter((c) => c.lastTestResult === "passed").length,
      }) +
      (failed.length > 0
        ? `, ${text.t("grc.controlTest.describe.failed", {
            controls: failed.map((c) => quoted(c.title, text)).join(", "),
          })}`
        : "") +
      "."
    );
  },
};

/* ------------------------------------------------------------------ *
 * F8 — Framework coverage (slot TL + header + legend)
 * ------------------------------------------------------------------ */

const FRAMEWORK_TONE: Record<string, GrcTone> = {
  covered: "ok",
  partial: "warn",
  gap: "critical",
  none: "neutral",
};

export const frameworkLayer: GrcLayer = {
  id: "framework",
  titleKey: "grc.framework.title",
  feature: "F8",
  priority: PRIORITY.framework,

  forShape(shape, context) {
    const result = computeFrameworkElement(
      context.data.elements[shape.id],
      context.data.diagram?.framework,
    );
    if (result.stage === "none") {
      return [];
    }
    const describe = this.describe(shape, context);
    const first = result.relevant[0];
    const extra = result.relevant.length - 1;
    return describe === undefined || !first
      ? []
      : [
          {
            kind: "badge",
            slot: "TL",
            text: `${first.requirementRef}${extra > 0 ? ` +${String(extra)}` : ""}`,
            tone: FRAMEWORK_TONE[result.stage] ?? "neutral",
            refs: result.relevant.map((mapping) => ({
              id: mapping.id,
              title:
                `${mapping.requirementRef} ${mapping.requirementTitle ?? ""}`.trim(),
            })),
            describe,
          },
        ];
  },

  forDiagram(context): readonly GrcDiagramSignal[] {
    const summary = context.framework;
    if (!summary) {
      return [];
    }
    const catalogue = context.text;
    const text =
      catalogue.t("grc.framework.banner.summary", {
        framework: summary.frameworkName,
        covered: summary.covered,
        total: summary.requirements,
        ratio: percent(summary.coverageRatio, catalogue),
      }) +
      (summary.gaps > 0
        ? `, ${catalogue.count("grc.framework.banner.gaps", summary.gaps, {
            refs: summary.gapRequirements.join(", "),
          })}`
        : "");
    return [
      {
        kind: "banner",
        tone: summary.gaps > 0 ? "warn" : "ok",
        text,
        describe: `${text}.`,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const result = computeFrameworkElement(
      context.data.elements[element.id],
      context.data.diagram?.framework,
    );
    if (result.stage === "none") {
      return undefined;
    }
    const text = context.text;
    return text.t("grc.framework.describe.requirements", {
      list: result.relevant
        .map(
          (mapping) =>
            `${mapping.requirementRef}${
              mapping.requirementTitle ? ` (${mapping.requirementTitle})` : ""
            } — ${coverageWord(mapping.coverage, text)}`,
        )
        .join("; "),
    });
  },

  legend(context) {
    const text = context.text;
    const summary = context.framework;
    const entries: GrcLegendEntry[] = legendOf(text, [
      ["ok", "grc.framework.legend.covered"],
      ["warn", "grc.framework.legend.partial"],
      ["critical", "grc.framework.legend.gap"],
    ]);
    if (summary) {
      entries.push({
        tone: "info",
        glyph: TONE_GLYPH.info,
        text: text.t("grc.framework.legend.ratio", {
          ratio: percent(summary.coverageRatio, text),
          covered: summary.covered,
          total: summary.requirements,
        }),
      });
    }
    return entries;
  },
};

function coverageWord(
  coverage: "covered" | "partial" | "gap",
  text: BpmnText,
): string {
  return text.t(
    coverage === "covered"
      ? "grc.framework.coverage.covered"
      : coverage === "partial"
        ? "grc.framework.coverage.partial"
        : "grc.framework.coverage.gap",
  );
}

/* ------------------------------------------------------------------ *
 * F3 — SoD (slot TR + arcs)
 * ------------------------------------------------------------------ */

/** From how many conflicts on only the selected arc is drawn (§3.11). */
export const MAX_DRAWN_ARCS = 3;

export const sodLayer: GrcLayer = {
  id: "sod",
  titleKey: "grc.sod.title",
  feature: "F3",
  priority: PRIORITY.sod,

  forShape(shape, context) {
    const conflicts = context.sod.involved.get(shape.id) ?? [];
    const selfControl = context.sod.selfControls.find(
      (entry) => entry.elementId === shape.id,
    );
    if (conflicts.length === 0 && !selfControl) {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const worst = conflicts.some((conflict) => conflict.severity === "critical")
      ? "critical"
      : conflicts.length > 0
        ? "warn"
        : "warn";
    return [
      {
        kind: "badge",
        slot: "TR",
        text: conflicts.length > 0 ? `SoD ${String(conflicts.length)}` : "SoD",
        tone: worst,
        refs: conflicts.map((conflict) => ({
          id: conflict.id,
          title: conflict.describe,
        })),
        describe,
      },
    ];
  },

  forDiagram(context): readonly GrcDiagramSignal[] {
    const conflicts = context.sod.conflicts;
    const selected = context.selectedConflictId
      ? conflicts.filter(
          (conflict) => conflict.id === context.selectedConflictId,
        )
      : conflicts.length <= MAX_DRAWN_ARCS
        ? conflicts
        : [];

    const signals: GrcDiagramSignal[] = selected.map((conflict) => ({
      kind: "arc",
      id: conflict.id,
      fromId: conflict.a.elementId,
      toId: conflict.b.elementId,
      tone: conflict.severity === "critical" ? "critical" : "warn",
      label: `SoD: ${conflict.a.role.short ?? initials(conflict.a.role.name)} / ${
        conflict.b.role.short ?? initials(conflict.b.role.name)
      }`,
      lock: true,
      describe: conflict.describe,
    }));

    if (conflicts.length > 0) {
      const catalogue = context.text;
      const drawn = selected.length;
      const text =
        catalogue.count("grc.sod.banner.conflicts", conflicts.length) +
        (drawn < conflicts.length
          ? ` — ${catalogue.t("grc.sod.banner.drawn", { drawn })}`
          : "") +
        (context.sod.selfControls.length > 0
          ? `, ${catalogue.count(
              "grc.sod.banner.selfControls",
              context.sod.selfControls.length,
            )}`
          : "");
      signals.push({
        kind: "banner",
        tone: "critical",
        text,
        describe: `${text}.`,
      });
    }
    return signals;
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const conflicts = context.sod.involved.get(element.id) ?? [];
    const selfControl = context.sod.selfControls.find(
      (entry) => entry.elementId === element.id,
    );
    const parts = conflicts.map((conflict) => conflict.describe);
    if (selfControl) {
      parts.push(selfControl.describe);
    }
    return parts.length === 0 ? undefined : parts.join(" ");
  },

  legend(context) {
    return legendOf(context.text, [
      ["critical", "grc.sod.legend.conflict"],
      ["warn", "grc.sod.legend.selfControl"],
    ]);
  },
};

/* ------------------------------------------------------------------ *
 * §3.9 — Data protection: personal data (shape) + categories (TL/TR)
 * ------------------------------------------------------------------ */

export const privacyLayer: GrcLayer = {
  id: "privacy",
  titleKey: "grc.privacy.title",
  feature: "§3.9",
  priority: PRIORITY.privacy,

  forShape(shape, context) {
    const ropa = context.data.elements[shape.id]?.ropa;
    const stage = personalDataStage(ropa);
    if (stage === "none") {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const signals: GrcElementSignal[] = [
      {
        kind: "shape",
        tone: stage === "special" ? "accent" : "info",
        hatch: stage === "special" ? "medium" : "none",
        value: context.text.t(
          stage === "special"
            ? "grc.privacy.value.special"
            : "grc.privacy.value.personal",
        ),
        describe,
      },
    ];
    const categories = ropa?.dataCategories ?? [];
    const first = categories[0];
    if (first) {
      const extra = categories.length - 1;
      signals.push({
        kind: "badge",
        slot: "TL",
        text: `${truncate(first.title, 12)}${extra > 0 ? ` +${String(extra)}` : ""}`,
        tone: "accent",
        glyph: "",
        refs: refs(categories),
        describe,
      });
    }
    if (stage === "special") {
      signals.push({
        kind: "badge",
        slot: "TR",
        text: "Art. 9",
        tone: "accent",
        describe: context.text.t("grc.privacy.describe.specialBadge", {
          categories: categories
            .filter((category) => category.isSpecialCategory)
            .map((category) => category.title)
            .join(", "),
        }),
      });
    }
    return signals;
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const ropa = context.data.elements[element.id]?.ropa;
    const stage = personalDataStage(ropa);
    if (stage === "none") {
      return undefined;
    }
    const text = context.text;
    const categories = (ropa?.dataCategories ?? [])
      .map((category) =>
        category.isSpecialCategory
          ? text.t("grc.privacy.describe.specialCategory", {
              title: category.title,
            })
          : category.title,
      )
      .join(", ");
    return (
      `${text.t(
        stage === "special"
          ? "grc.privacy.describe.processesSpecial"
          : "grc.privacy.describe.processes",
      )}${categories ? `: ${categories}` : ""}` +
      (ropa?.purpose
        ? `. ${text.t("grc.privacy.describe.purpose", { purpose: ropa.purpose })}`
        : "") +
      (ropa?.legalBasis
        ? `. ${text.t("grc.privacy.describe.legalBasis", {
            basis: ropa.legalBasis,
          })}`
        : "") +
      "."
    );
  },

  legend(context) {
    return legendOf(context.text, [
      ["info", "grc.privacy.legend.personal"],
      ["accent", "grc.privacy.legend.special"],
    ]);
  },
};

/* ------------------------------------------------------------------ *
 * §3.9 — DPIA status (slot BL)
 * ------------------------------------------------------------------ */

export const dpiaLayer: GrcLayer = {
  id: "dpia",
  titleKey: "grc.dpia.title",
  feature: "§3.9",
  priority: PRIORITY.dpia,

  forShape(shape, context) {
    const ropa = context.data.elements[shape.id]?.ropa;
    if (!ropa?.requiresDpia && !ropa?.dpiaId) {
      return [];
    }
    const describe = this.describe(shape, context);
    const missing = ropa.requiresDpia === true && !ropa.dpiaId;
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "BL",
            text: missing ? "DPIA!" : "DPIA",
            tone: missing ? "critical" : "ok",
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const ropa = context.data.elements[element.id]?.ropa;
    if (!ropa?.requiresDpia && !ropa?.dpiaId) {
      return undefined;
    }
    const text = context.text;
    if (ropa.requiresDpia === true && !ropa.dpiaId) {
      return text.t("grc.dpia.describe.missing");
    }
    const status = text.t(
      ropa.dpiaStatus === "done"
        ? "grc.dpia.status.done"
        : ropa.dpiaStatus === "in_progress"
          ? "grc.dpia.status.inProgress"
          : ropa.dpiaStatus === "required"
            ? "grc.dpia.status.required"
            : "grc.dpia.status.notRequired",
    );
    return text.t("grc.dpia.describe.status", { status });
  },
};

/* ------------------------------------------------------------------ *
 * F10 — Retention and deletion (gutter + slot BR)
 * ------------------------------------------------------------------ */

export const retentionLayer: GrcLayer = {
  id: "retention",
  titleKey: "grc.retention.title",
  feature: "F10",
  priority: PRIORITY.retention,

  forShape(shape, context) {
    const result = computeRetention(context.data.elements[shape.id]?.ropa);
    if (result.months === undefined) {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    return [
      {
        kind: "gutter",
        entries: [context.text.t("grc.retention.gutter", { n: result.months })],
        describe,
      },
      {
        kind: "badge",
        slot: "BR",
        text: context.text.t("grc.retention.badge", { n: result.months }),
        tone: result.stage === "short" ? "warn" : "info",
        describe,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const result = computeRetention(context.data.elements[element.id]?.ropa);
    if (result.months === undefined) {
      return undefined;
    }
    const text = context.text;
    return (
      text.t("grc.retention.describe.months", { n: result.months }) +
      (result.basis ? ` (${result.basis})` : "") +
      (result.stage === "short"
        ? `, ${text.t("grc.retention.describe.short", {
            n: SHORT_RETENTION_MONTHS,
          })}`
        : "") +
      (result.specialCategory
        ? `, ${text.t("grc.retention.describe.special")}`
        : "") +
      "."
    );
  },
};

/* ------------------------------------------------------------------ *
 * F5 — Trust boundaries (edges)
 * ------------------------------------------------------------------ */

export const trustBoundaryLayer: GrcLayer = {
  id: "trust-boundary",
  titleKey: "grc.trustBoundary.title",
  feature: "F5",
  priority: PRIORITY.trustBoundary,

  forEdge(connection, context): GrcEdgeSignal | undefined {
    const crossing = context.trust.byEdgeId.get(connection.id);
    if (!crossing) {
      return undefined;
    }
    return {
      kind: "edge",
      tone: crossing.specialCategory
        ? "accent"
        : crossing.personalData
          ? "critical"
          : "warn",
      style: "double",
      chip: crossing.country ?? context.text.t("grc.trustBoundary.chip"),
      glyph: TONE_GLYPH.critical,
      describe: crossing.describe,
    };
  },

  describe(element, context) {
    if (isShape(element)) {
      return undefined;
    }
    return context.trust.byEdgeId.get(element.id)?.describe;
  },

  legend(context) {
    return legendOf(context.text, [
      ["critical", "grc.trustBoundary.legend.personal"],
      ["warn", "grc.trustBoundary.legend.noPersonal"],
    ]);
  },
};

/* ------------------------------------------------------------------ *
 * §3.10 — BCM (shape + gutter + slot BL)
 * ------------------------------------------------------------------ */

const CRITICALITY_TONE: Record<string, GrcTone> = {
  very_high: "critical",
  high: "warn",
  medium: "info",
  low: "neutral",
};

const CRITICALITY_WORD: Record<string, BpmnTextKey> = {
  very_high: "grc.criticality.veryHigh",
  high: "grc.criticality.high",
  medium: "grc.criticality.medium",
  low: "grc.criticality.low",
};

/** The criticality as a word; an unknown value is shown as it is. */
function criticalityWord(criticality: string, text: BpmnText): string {
  const key = CRITICALITY_WORD[criticality];
  return key === undefined ? criticality : text.t(key);
}

export const bcmLayer: GrcLayer = {
  id: "bcm",
  titleKey: "grc.bcm.title",
  feature: "§3.10",
  priority: PRIORITY.bcm,

  forShape(shape, context) {
    const bia = context.data.elements[shape.id]?.bia;
    if (!bia) {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const text = context.text;
    const signals: GrcElementSignal[] = [
      {
        kind: "shape",
        tone: CRITICALITY_TONE[bia.criticality] ?? "neutral",
        hatch: bia.criticality === "very_high" ? "medium" : "none",
        value:
          CRITICALITY_WORD[bia.criticality] === undefined
            ? undefined
            : criticalityWord(bia.criticality, text),
        describe,
      },
    ];
    const gutter: string[] = [];
    if (bia.rtoMinutes !== undefined) {
      gutter.push(`RTO ${formatMinutes(bia.rtoMinutes, text)}`);
    }
    if (bia.rpoMinutes !== undefined) {
      gutter.push(`RPO ${formatMinutes(bia.rpoMinutes, text)}`);
    }
    if (bia.mtpdMinutes !== undefined) {
      gutter.push(`MTPD ${formatMinutes(bia.mtpdMinutes, text)}`);
    }
    if (gutter.length > 0) {
      signals.push({ kind: "gutter", entries: gutter, describe });
    }
    signals.push({
      kind: "badge",
      slot: "BL",
      text: text.t(
        bia.workaround
          ? "grc.bcm.badge.workaround"
          : "grc.bcm.badge.noWorkaround",
      ),
      tone: bia.workaround ? "ok" : "warn",
      glyph: "",
      describe: bia.workaround
        ? text.t("grc.bcm.badge.workaroundDescribe", {
            workaround: bia.workaround,
          })
        : text.t("grc.bcm.badge.noWorkaroundDescribe"),
    });
    return signals;
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const bia = context.data.elements[element.id]?.bia;
    if (!bia) {
      return undefined;
    }
    const text = context.text;
    const parts = [
      text.t("grc.bcm.describe.criticality", {
        level: criticalityWord(bia.criticality, text),
      }),
    ];
    if (bia.mtpdMinutes !== undefined) {
      parts.push(`MTPD ${formatMinutes(bia.mtpdMinutes, text)}`);
    }
    if (bia.rtoMinutes !== undefined) {
      parts.push(`RTO ${formatMinutes(bia.rtoMinutes, text)}`);
    }
    if (bia.rpoMinutes !== undefined) {
      parts.push(`RPO ${formatMinutes(bia.rpoMinutes, text)}`);
    }
    parts.push(
      bia.workaround
        ? text.t("grc.bcm.describe.workaround", { workaround: bia.workaround })
        : text.t("grc.bcm.describe.noWorkaround"),
    );
    return `${parts.join(", ")}.`;
  },
};

/* ------------------------------------------------------------------ *
 * B1 — Asset at the step (slot TL)
 * ------------------------------------------------------------------ */

export const assetLayer: GrcLayer = {
  id: "asset",
  titleKey: "grc.asset.title",
  feature: "B1",
  priority: PRIORITY.asset,

  forShape(shape, context) {
    const assets = context.data.elements[shape.id]?.assets ?? [];
    const first = [...assets].sort(
      (a, b) => criticalityRank(b.criticality) - criticalityRank(a.criticality),
    )[0];
    if (!first) {
      return [];
    }
    const describe = this.describe(shape, context);
    const extra = assets.length - 1;
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "TL",
            text: `${truncate(first.title, 12)}${extra > 0 ? ` +${String(extra)}` : ""}`,
            tone: CRITICALITY_TONE[first.criticality] ?? "neutral",
            glyph: "",
            refs: refs(assets),
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const assets = context.data.elements[element.id]?.assets ?? [];
    if (assets.length === 0) {
      return undefined;
    }
    const text = context.text;
    return text.t("grc.asset.describe.list", {
      list: assets
        .map((asset) =>
          asset.openVulnerabilities
            ? text.t("grc.asset.describe.itemVulnerabilities", {
                title: asset.title,
                level: criticalityWord(asset.criticality, text),
                n: asset.openVulnerabilities,
              })
            : text.t("grc.asset.describe.item", {
                title: asset.title,
                level: criticalityWord(asset.criticality, text),
              }),
        )
        .join(", "),
    });
  },
};

function criticalityRank(criticality: string): number {
  return ["low", "medium", "high", "very_high"].indexOf(criticality);
}

/* ------------------------------------------------------------------ *
 * F6 — Outage simulation (shape + slot BR + header)
 * ------------------------------------------------------------------ */

export const outageLayer: GrcLayer = {
  id: "outage",
  titleKey: "grc.outage.title",
  feature: "F6",
  priority: PRIORITY.outage,

  forShape(shape, context) {
    const step = context.outage?.steps.get(shape.id);
    if (!step || step.state === "unaffected") {
      return [];
    }
    const tone: GrcTone =
      step.state === "affected"
        ? "critical"
        : step.state === "blocked"
          ? "warn"
          : "info";
    return [
      {
        kind: "shape",
        tone,
        hatch:
          step.state === "affected"
            ? "heavy"
            : step.state === "blocked"
              ? "medium"
              : "light",
        value: context.text.t(
          step.state === "affected"
            ? "grc.outage.value.affected"
            : step.state === "blocked"
              ? "grc.outage.value.blocked"
              : "grc.outage.value.workaround",
        ),
        describe: step.describe,
      },
      {
        kind: "badge",
        slot: "BR",
        text: context.text.t(
          step.state === "affected"
            ? "grc.outage.badge.affected"
            : step.state === "blocked"
              ? "grc.outage.badge.blocked"
              : "grc.outage.badge.workaround",
        ),
        tone,
        describe: step.describe,
      },
    ];
  },

  forDiagram(context): readonly GrcDiagramSignal[] {
    const outage = context.outage;
    if (!outage) {
      return [];
    }
    const breached =
      outage.minutesToBreach !== undefined && outage.minutesToBreach < 0;
    return [
      {
        kind: "banner",
        tone: breached ? "critical" : "warn",
        text: outage.summary,
        describe: outage.summary,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    return context.outage?.steps.get(element.id)?.describe;
  },

  legend(context) {
    return legendOf(context.text, [
      ["critical", "grc.outage.legend.affected"],
      ["warn", "grc.outage.legend.blocked"],
      ["info", "grc.outage.legend.workaround"],
    ]);
  },
};

/* ------------------------------------------------------------------ *
 * F7 — Conformance (shape + gutter + edges + ghost edges)
 * ------------------------------------------------------------------ */

export const conformanceLayer: GrcLayer = {
  id: "conformance",
  titleKey: "grc.conformance.title",
  feature: "F7",
  priority: PRIORITY.conformance,

  forShape(shape, context) {
    if (!context.conformance.available) {
      return [];
    }
    const element = context.data.elements[shape.id]?.conformance;
    if (!element || element.matchKind === "unmapped") {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const text = context.text;
    const signals: GrcElementSignal[] = [];
    const duration = element.meanDurationMinutes;
    if (duration !== undefined) {
      signals.push({
        kind: "shape",
        tone: durationTone(duration),
        hatch: duration >= 240 ? "medium" : "none",
        value: formatMinutes(duration, text),
        describe,
      });
    }
    const gutter: string[] = [];
    if (duration !== undefined) {
      gutter.push(`ø ${formatMinutes(duration, text)}`);
    }
    if (element.observedCases !== undefined) {
      gutter.push(`n=${formatNumber(element.observedCases, text)}`);
    }
    if (gutter.length > 0) {
      signals.push({ kind: "gutter", entries: gutter, describe });
    }
    if (element.isBottleneck) {
      signals.push({
        kind: "badge",
        slot: "TR",
        glyph: "",
        text: text.t("grc.conformance.badge.bottleneck"),
        tone: "critical",
        describe,
      });
    }
    if (element.reworkLoops && element.reworkLoops > 0) {
      signals.push({
        kind: "badge",
        slot: "BR",
        text: `R${String(element.reworkLoops)}`,
        tone: "warn",
        glyph: "",
        describe,
      });
    }
    return signals;
  },

  forEdge(connection, context): GrcEdgeSignal | undefined {
    if (!context.conformance.available) {
      return undefined;
    }
    const edge = context.data.edges?.[connection.id];
    // [ARCTOS-FULL-2026-08-31 · OP-012] The transition from the event log
    // (`process_event_transition_map`, 0476) as a second source. An
    // explicitly supplied edge entry beats it — otherwise a measurement would
    // overwrite a recorded fact.
    const observed = context.transitions.byEdge.get(connection.id);
    if (!edge && !observed) {
      return undefined;
    }
    if (edge?.observation === "unobserved") {
      return {
        kind: "edge",
        tone: "neutral",
        style: "dashed",
        describe: context.text.t("grc.conformance.edge.unobserved"),
      };
    }
    const frequency = edge?.frequency ?? observed?.frequency;
    const probability = edge?.probability ?? observed?.probability;
    if (frequency === undefined) {
      return undefined;
    }
    return {
      kind: "edge",
      tone: "info",
      // Frequency is carried by the stroke width alone. A number chip on
      // *every* edge was, in the first rasterised evidence, exactly the
      // wallpaper that §3.3 is meant to prevent — the number is in the
      // announcement and in the table.
      style: "solid",
      width: flowWidth(frequency),
      describe: `${context.text.t("grc.conformance.edge.observed", {
        n: formatNumber(frequency, context.text),
      })}${
        probability === undefined
          ? ""
          : ` (${percent(probability, context.text)})`
      }.`,
    };
  },

  forDiagram(context): readonly GrcDiagramSignal[] {
    const summary = context.data.diagram?.conformance;
    const signals: GrcDiagramSignal[] = [
      {
        kind: "banner",
        tone: context.conformance.available ? "info" : "warn",
        text: context.conformance.note,
        describe: context.conformance.note,
      },
    ];
    if (!context.conformance.available) {
      return signals;
    }
    const catalogue = context.text;
    for (const deviation of summary?.deviations ?? []) {
      const text = `${catalogue.t("grc.conformance.deviation", {
        n: formatNumber(deviation.frequency, catalogue),
      })}${
        deviation.share === undefined
          ? ""
          : ` (${percent(deviation.share, catalogue)})`
      }`;
      signals.push({
        kind: "ghost-edge",
        id: `deviation:${deviation.fromElementId}:${deviation.toElementId}`,
        fromId: deviation.fromElementId,
        toId: deviation.toElementId,
        tone: "critical",
        label:
          deviation.share === undefined
            ? formatNumber(deviation.frequency, catalogue)
            : percent(deviation.share, catalogue),
        describe: `${text}.`,
      });
    }
    return signals;
  },

  describe(element, context) {
    if (!context.conformance.available) {
      return undefined;
    }
    const text = context.text;
    if (!isShape(element)) {
      const edge = context.data.edges?.[element.id];
      const observed = context.transitions.byEdge.get(element.id);
      if (!edge && !observed) {
        return undefined;
      }
      if (edge?.observation === "unobserved") {
        return text.t("grc.conformance.edge.unobserved");
      }
      const frequency = edge?.frequency ?? observed?.frequency;
      return frequency === undefined
        ? undefined
        : `${text.t("grc.conformance.edge.observed", {
            n: formatNumber(frequency, text),
          })}.`;
    }
    const data = context.data.elements[element.id]?.conformance;
    if (!data) {
      return undefined;
    }
    if (data.matchKind === "unmapped") {
      return text.t("grc.conformance.describe.unmapped");
    }
    const parts = [
      text.t("grc.conformance.describe.match", {
        kind: matchWord(data.matchKind, text),
      }),
    ];
    if (data.meanDurationMinutes !== undefined) {
      parts.push(
        text.t("grc.conformance.describe.meanDuration", {
          duration: formatMinutes(data.meanDurationMinutes, text),
        }),
      );
    }
    if (data.observedCases !== undefined) {
      parts.push(
        text.t("grc.conformance.describe.cases", {
          n: formatNumber(data.observedCases, text),
        }),
      );
    }
    if (data.isBottleneck) {
      parts.push(text.t("grc.conformance.describe.bottleneck"));
    }
    if (data.reworkLoops) {
      parts.push(
        text.t("grc.conformance.describe.rework", { n: data.reworkLoops }),
      );
    }
    return `${parts.join(", ")}.`;
  },

  legend(context) {
    return [
      ...legendOf(context.text, [
        ["ok", "grc.conformance.legend.fast"],
        ["warn", "grc.conformance.legend.medium"],
        ["critical", "grc.conformance.legend.slow"],
        ["neutral", "grc.conformance.legend.unobserved"],
      ]),
      { tone: "info", glyph: TONE_GLYPH.info, text: context.conformance.note },
    ];
  },
};

function durationTone(minutes: number): GrcTone {
  if (minutes >= 240) {
    return "critical";
  }
  if (minutes >= 60) {
    return "warn";
  }
  return "ok";
}

/** Stroke width from the frequency — logarithmic (§3.8). */
export function flowWidth(frequency: number): number {
  const { minFlowWidth, maxFlowWidth } = EDGE_DECORATION;
  if (frequency <= 0) {
    return minFlowWidth;
  }
  const scaled = Math.log10(frequency + 1) / 4;
  return (
    Math.round(
      (minFlowWidth + Math.min(1, scaled) * (maxFlowWidth - minFlowWidth)) * 10,
    ) / 10
  );
}

function matchWord(kind: string, text: BpmnText): string {
  switch (kind) {
    case "exact":
      return text.t("grc.conformance.match.exact");
    case "normalized":
      return text.t("grc.conformance.match.normalized");
    case "fuzzy":
      return text.t("grc.conformance.match.fuzzy");
    case "manual":
      return text.t("grc.conformance.match.manual");
    default:
      return text.t("grc.conformance.match.open");
  }
}

/* ------------------------------------------------------------------ *
 * B4 — Operations and efficiency (gutter + edge width)
 * ------------------------------------------------------------------ */

export const operationsLayer: GrcLayer = {
  id: "operations",
  titleKey: "grc.operations.title",
  feature: "B4",
  priority: PRIORITY.operations,

  forShape(shape, context) {
    const simulation = context.data.elements[shape.id]?.simulation;
    if (!simulation) {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const text = context.text;
    const entries: string[] = [];
    if (simulation.durationMinutes !== undefined) {
      entries.push(formatMinutes(simulation.durationMinutes, text));
    }
    if (simulation.costPerExecution !== undefined) {
      entries.push(
        `${formatNumber(simulation.costPerExecution, text)} ${simulation.currency ?? "€"}`,
      );
    }
    if (simulation.executions !== undefined) {
      entries.push(`${formatNumber(simulation.executions, text)}×`);
    }
    return entries.length === 0 ? [] : [{ kind: "gutter", entries, describe }];
  },

  forEdge(connection, context): GrcEdgeSignal | undefined {
    // [ARCTOS-FULL-2026-08-31 · OP-012] Two sources, in this order: an
    // explicitly supplied `edges[]` (today nobody supplies it, see
    // MISSING_TODAY) beats the number computed from the event log. A measured
    // quantity must not overwrite a recorded one.
    const edge = context.data.edges?.[connection.id];
    const observed = context.transitions.byEdge.get(connection.id);
    const probability = edge?.probability ?? observed?.probability;
    const frequency = edge?.frequency ?? observed?.frequency;
    if (probability === undefined) {
      return undefined;
    }
    const text = context.text;
    return {
      kind: "edge",
      tone: "neutral",
      style: "solid",
      width: frequency === undefined ? undefined : flowWidth(frequency),
      chip: percent(probability, text),
      describe:
        text.t("grc.operations.edge.probability", {
          probability: percent(probability, text),
        }) +
        (frequency === undefined
          ? ""
          : `, ${text.t("grc.operations.edge.observed", {
              n: formatNumber(frequency, text),
            })}`) +
        // The provenance belongs with it: an observed ratio is no statement
        // about the modelled branch choice, and a reviewer must be able to
        // see the difference without knowing where the data came from.
        (edge?.probability === undefined && observed !== undefined
          ? ` ${text.t("grc.operations.edge.fromLog")}`
          : "") +
        ".",
    };
  },

  describe(element, context) {
    const text = context.text;
    if (!isShape(element)) {
      const probability =
        context.data.edges?.[element.id]?.probability ??
        context.transitions.byEdge.get(element.id)?.probability;
      return probability === undefined
        ? undefined
        : `${text.t("grc.operations.edge.probability", {
            probability: percent(probability, text),
          })}.`;
    }
    const simulation = context.data.elements[element.id]?.simulation;
    if (!simulation) {
      return undefined;
    }
    const parts: string[] = [];
    if (simulation.durationMinutes !== undefined) {
      parts.push(
        text.t("grc.operations.describe.meanDuration", {
          duration: formatMinutes(simulation.durationMinutes, text),
        }),
      );
    }
    if (simulation.costPerExecution !== undefined) {
      parts.push(
        text.t("grc.operations.describe.cost", {
          cost: formatNumber(simulation.costPerExecution, text),
          currency: simulation.currency ?? "€",
        }),
      );
    }
    if (simulation.executions !== undefined) {
      parts.push(
        text.t("grc.operations.describe.runs", {
          n: formatNumber(simulation.executions, text),
        }),
      );
    }
    return parts.length === 0 ? undefined : `${parts.join(", ")}.`;
  },
};

/* ------------------------------------------------------------------ *
 * F9 — Element comments (pin rail)
 * ------------------------------------------------------------------ */

export const commentsLayer: GrcLayer = {
  id: "comments",
  titleKey: "grc.comments.title",
  feature: "F9",
  priority: PRIORITY.comments,

  forShape(shape, context) {
    const comments = context.data.elements[shape.id]?.comments;
    if (!comments || comments.totalThreads === 0) {
      return [];
    }
    const describe = this.describe(shape, context);
    return describe === undefined
      ? []
      : [
          {
            kind: "pin",
            text: String(
              comments.openThreads > 0
                ? comments.openThreads
                : comments.totalThreads,
            ),
            // Comments are not a GRC finding and must not compete with one —
            // hence their own rail and a neutral tone (§3.7).
            tone: comments.blocking ? "warn" : "neutral",
            openThreads: comments.openThreads,
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const comments = context.data.elements[element.id]?.comments;
    if (!comments || comments.totalThreads === 0) {
      return undefined;
    }
    const text = context.text;
    return (
      text.t("grc.comments.describe.summary", {
        open: comments.openThreads,
        total: comments.totalThreads,
      }) +
      (comments.blocking
        ? `, ${text.t("grc.comments.describe.blocking", { n: comments.blocking })}`
        : "") +
      (comments.lastAuthor
        ? `, ${text.t("grc.comments.describe.last", {
            author: comments.lastAuthor,
          })}`
        : "") +
      "."
    );
  },
};

/* ------------------------------------------------------------------ *
 * Lane header: owner, service provider, qualification ratio
 * ------------------------------------------------------------------ */

export const laneLayer: GrcLayer = {
  id: "lane",
  titleKey: "grc.lane.title",
  feature: "§3.11",
  priority: PRIORITY.raci + 1,

  forShape(shape, context) {
    if (shape.type !== "bpmn:Lane" && shape.type !== "bpmn:Participant") {
      return [];
    }
    const lane = context.data.lanes?.[shape.id];
    if (!lane) {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const text = context.text;
    const signals: GrcElementSignal[] = [];
    if (lane.vendor || lane.thirdCountry) {
      signals.push({
        kind: "badge",
        slot: "TL",
        text: lane.thirdCountry
          ? `» ${lane.thirdCountry}`
          : text.t("grc.lane.badge.external"),
        tone: "accent",
        glyph: "",
        describe,
      });
    }
    if (lane.trainingRatio !== undefined && lane.trainingRatio < 1) {
      // [ARCTOS-FULL-2026-08-31 · OP-010] The breakdown hangs on THIS badge,
      // not only on the lane as a whole: it is the place a keyboard or
      // screen-reader user heads for when they want to know what is missing
      // in the qualification. A ratio in the accessible name with the
      // breakdown only somewhere else would be the same number without a
      // consequence for action that OP-010 objects to.
      const gaps = describeQualificationGaps(lane.qualification ?? [], text);
      signals.push({
        kind: "badge",
        slot: "BR",
        text: percent(lane.trainingRatio, text),
        tone: lane.trainingRatio < 0.8 ? "warn" : "info",
        describe:
          text.t("grc.lane.qualification.describe", {
            ratio: percent(lane.trainingRatio, text),
          }) +
          (gaps.length > 0
            ? ` ${text.t("grc.lane.qualification.open", {
                gaps: gaps.join("; "),
              })}`
            : ""),
      });
    }
    return signals;
  },

  describe(element, context) {
    if (!isShape(element) || !isContainer(element)) {
      return undefined;
    }
    const lane = context.data.lanes?.[element.id];
    if (!lane) {
      return undefined;
    }
    const text = context.text;
    const parts: string[] = [];
    if (lane.role) {
      parts.push(text.t("grc.lane.describe.role", { name: lane.role.name }));
    }
    if (lane.orgUnit) {
      parts.push(
        text.t("grc.lane.describe.orgUnit", { name: lane.orgUnit.title }),
      );
    }
    if (lane.vendor) {
      parts.push(
        lane.vendor.riskClass
          ? text.t("grc.lane.describe.vendorRiskClass", {
              name: lane.vendor.name,
              riskClass: lane.vendor.riskClass,
            })
          : text.t("grc.lane.describe.vendor", { name: lane.vendor.name }),
      );
    }
    if (lane.thirdCountry) {
      parts.push(
        text.t("grc.lane.describe.thirdCountry", {
          country: lane.thirdCountry,
        }),
      );
    }
    if (lane.trainingRatio !== undefined) {
      parts.push(
        text.t("grc.lane.describe.trainingRatio", {
          ratio: percent(lane.trainingRatio, text),
        }),
      );
    }
    if (lane.acknowledgmentRatio !== undefined) {
      parts.push(
        text.t("grc.lane.describe.acknowledgmentRatio", {
          ratio: percent(lane.acknowledgmentRatio, text),
        }),
      );
    }
    // [ARCTOS-FULL-2026-08-31 · OP-010] The breakdown per role. It sits in
    // the description and thus in the accessible name, in the live
    // announcement and in the text alternative — the three places where this
    // layer says "panel" (§4.2/§4.3). Only roles with a GAP are named: a
    // fully trained role is no instruction for action, and a list in which
    // every line says "12 of 12" hides the one that does not.
    const gaps = describeQualificationGaps(lane.qualification ?? [], text);
    if (gaps.length > 0) {
      parts.push(text.t("grc.lane.describe.gaps", { gaps: gaps.join("; ") }));
    }
    return parts.length === 0 ? undefined : `${parts.join(", ")}.`;
  },
};

/**
 * [ARCTOS-FULL-2026-08-31 · OP-010] The gaps per role as sentence fragments.
 *
 * An entry is only produced if there is an obligation at all (`…Count` is
 * then set) AND someone has not fulfilled it. `0 of 0` is not a gap but no
 * obligation — the difference is the same one that makes `trainingRatio`
 * disappear entirely when there is no mandatory training
 * (STUFE2-E-SCHEMA.md §3.1).
 *
 * Sorted by the size of the gap, then by role name: the same data must
 * produce the same sentence, otherwise the text alternative depends on the
 * order of the database rows.
 */
export function describeQualificationGaps(
  entries: readonly GrcLaneQualification[],
  text: BpmnText = DEFAULT_BPMN_TEXT,
): readonly string[] {
  const rows: { text: string; gap: number; name: string }[] = [];
  for (const entry of entries) {
    const missing: string[] = [];
    let worst = 0;
    if (entry.trainedCount !== undefined) {
      const open = entry.memberCount - entry.trainedCount;
      if (open > 0) {
        missing.push(
          text.t("grc.lane.gap.untrained", {
            open,
            total: entry.memberCount,
          }),
        );
        worst = Math.max(worst, open);
      }
    }
    if (entry.acknowledgedCount !== undefined) {
      const open = entry.memberCount - entry.acknowledgedCount;
      if (open > 0) {
        missing.push(
          text.t("grc.lane.gap.unacknowledged", {
            open,
            total: entry.memberCount,
          }),
        );
        worst = Math.max(worst, open);
      }
    }
    if (missing.length === 0) continue;
    rows.push({
      text: `${entry.role.name} — ${missing.join(", ")}`,
      gap: worst,
      name: entry.role.name,
    });
  }
  rows.sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name));
  return rows.map((row) => row.text);
}

/* ------------------------------------------------------------------ *
 * Documents / SOP (slot BR) — "Responsibility" view
 * ------------------------------------------------------------------ */

export const documentLayer: GrcLayer = {
  id: "document",
  titleKey: "grc.document.title",
  feature: "§3.6",
  priority: PRIORITY.retention + 2,

  forShape(shape, context) {
    const documents = context.data.elements[shape.id]?.documents ?? [];
    const first = documents[0];
    if (!first) {
      return [];
    }
    const describe = this.describe(shape, context);
    const extra = documents.length - 1;
    return describe === undefined
      ? []
      : [
          {
            kind: "badge",
            slot: "BR",
            text: `SOP${extra > 0 ? ` ${String(documents.length)}` : ""}`,
            tone: "info",
            glyph: "",
            refs: refs(documents),
            describe,
          },
        ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const documents = context.data.elements[element.id]?.documents ?? [];
    return documents.length === 0
      ? undefined
      : context.text.t("grc.document.describe", {
          list: documents.map((document) => document.title).join(", "),
        });
  },
};

/* ------------------------------------------------------------------ *
 * F14 — Incidents at the step (slot TL)
 * ------------------------------------------------------------------ */

/**
 * [ARCTOS-FULL-2026-08-31 · OP-004] The layer that `STUFE2-A2-GRC.md` §6 had
 * deferred with "pure badge work, but without `security_incident.process_step_id`
 * there would be nothing to show". The column has existed since migration 0454.
 *
 * **Why a closed incident still gets a badge.** The obvious rule would be
 * "show only running ones". It is wrong: then the step where a data
 * exfiltration happened in the spring, cleaned up since, would look exactly
 * like the step where nothing ever happened. For a risk assessment those are
 * two very different steps. The closed incident therefore gets the neutral
 * tone and a `§`, the running one the colour of its severity.
 */
export const incidentLayer: GrcLayer = {
  id: "incident",
  titleKey: "grc.incident.title",
  feature: "F14",
  priority: PRIORITY.incident,

  forShape(shape, context) {
    const result = computeIncidents(context.data.elements[shape.id]);
    if (result.stage === "none") {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const tone: GrcTone =
      result.stage === "critical"
        ? "critical"
        : result.stage === "open"
          ? "warn"
          : "neutral";
    return [
      {
        kind: "badge",
        // **Slot TL, not TR — decided by measurement.** Both slots are taken in
        // the "Risk & Control" view: TL by `control` (78), TR by `risk` (85).
        // An incident (92) displaces someone in either case, and the budget
        // pushes the displaced one into the collector badge — so the only
        // question is WHOM. On TR the diagram would lose the risk traffic
        // light at exactly the steps where something is happening right now;
        // on TL it loses the control badge, whose message the shape coding
        // (`control-coverage`) carries in this view anyway. The smaller loss
        // wins.
        slot: "TL",
        // Running ones first; without running ones, the total. The badge shows
        // the number that belongs to the tone — a number in a colour that
        // means something else is the worst combination.
        text: context.text.t("grc.incident.badge", {
          n: result.open > 0 ? result.open : result.total,
        }),
        tone,
        refs: refs(result.items),
        describe,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const result = computeIncidents(context.data.elements[element.id]);
    if (result.stage === "none") {
      return undefined;
    }
    const text = context.text;
    const parts: string[] = [];
    if (result.open > 0) {
      parts.push(text.count("grc.incident.describe.open", result.open));
    }
    const closed = result.total - result.open;
    if (closed > 0) {
      parts.push(text.t("grc.incident.describe.closed", { n: closed }));
    }
    if (result.worst) {
      // Severities as a word — colour is never the only carrier (§3.3.5
      // rule 2).
      parts.push(
        text.t("grc.incident.describe.worst", {
          title: result.worst.title,
          severity: severityWord(result.worst.severity, text),
        }),
      );
    }
    if (result.dataBreaches > 0) {
      // A reportable personal data breach is not a footnote: a 72-hour
      // deadline hangs on it (Art. 33 GDPR).
      parts.push(
        text.count("grc.incident.describe.breaches", result.dataBreaches),
      );
    }
    return `${parts.join(", ")}.`;
  },

  legend(context) {
    return legendOf(context.text, [
      ["critical", "grc.incident.legend.critical"],
      ["warn", "grc.incident.legend.open"],
      ["neutral", "grc.incident.legend.closed"],
    ]);
  },
};

/* ------------------------------------------------------------------ *
 * F16 — Open actions with a due date (slot BL)
 * ------------------------------------------------------------------ */

/**
 * [ARCTOS-FULL-2026-08-31 · OP-005] Like F14, made possible by migration 0454
 * (`work_item.process_step_id`).
 *
 * **The due date is the statement, not the count.** A badge "M3" is a count;
 * "M3, one of them twelve days overdue" is a finding. That is why the deadline
 * determines the tone, and the text form names the days.
 *
 * **And the case that is otherwise overlooked:** an open action *without* a
 * deadline. It appears in no due-date list and looks green in every traffic
 * light. It is counted and named in the text form instead of being silently
 * treated as uncritical.
 */
export const workItemLayer: GrcLayer = {
  id: "work-item",
  titleKey: "grc.workItem.title",
  feature: "F16",
  priority: PRIORITY.workItem,

  forShape(shape, context) {
    const result = computeWorkItems(
      context.data.elements[shape.id],
      context.asOf,
    );
    if (result.stage === "none") {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const tone: GrcTone =
      result.stage === "overdue"
        ? "critical"
        : result.stage === "due"
          ? "warn"
          : "info";
    return [
      {
        kind: "badge",
        slot: "BL",
        text: context.text.t("grc.workItem.badge", { n: result.open }),
        tone,
        refs: refs(result.items),
        describe,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const result = computeWorkItems(
      context.data.elements[element.id],
      context.asOf,
    );
    if (result.stage === "none") {
      return undefined;
    }
    const text = context.text;
    const parts = [text.count("grc.workItem.describe.open", result.open)];
    if (result.overdue > 0) {
      const days = result.daysUntilDue;
      parts.push(
        typeof days === "number" && days < 0
          ? text.t("grc.workItem.describe.overdueOldest", {
              n: result.overdue,
              days: Math.abs(Math.round(days)),
            })
          : text.t("grc.workItem.describe.overdue", { n: result.overdue }),
      );
    } else if (result.dueSoon > 0) {
      parts.push(
        text.t("grc.workItem.describe.dueSoon", {
          n: result.dueSoon,
          days: WORK_ITEM_DUE_SOON_DAYS,
        }),
      );
    }
    if (result.withoutDueDate > 0) {
      parts.push(
        text.t("grc.workItem.describe.noDueDate", {
          n: result.withoutDueDate,
        }),
      );
    }
    return `${parts.join(", ")}.`;
  },

  legend(context) {
    const text = context.text;
    return [
      {
        tone: "critical",
        glyph: TONE_GLYPH.critical,
        text: text.t("grc.workItem.legend.overdue"),
      },
      {
        tone: "warn",
        glyph: TONE_GLYPH.warn,
        text: text.t("grc.workItem.legend.due", {
          days: WORK_ITEM_DUE_SOON_DAYS,
        }),
      },
      {
        tone: "info",
        glyph: TONE_GLYPH.info,
        text: text.t("grc.workItem.legend.open"),
      },
    ];
  },
};

/* ------------------------------------------------------------------ *
 * F15 — KRI threshold traffic light (slot BL)
 * ------------------------------------------------------------------ */

const KRI_TREND_WORD: Readonly<Record<string, BpmnTextKey>> = {
  improving: "grc.kri.trend.improving",
  stable: "grc.kri.trend.stable",
  worsening: "grc.kri.trend.worsening",
};

/**
 * [ARCTOS-FULL-2026-08-31 · OP-008] The traffic light that `STUFE2-A2-GRC.md`
 * §6 had deferred with "without a time-series contract the badge would be a
 * number without meaning".
 *
 * The meaning is there (rationale at `GrcKri` in `contract.ts`) — and this
 * layer brings it with **two** states that the database does not have:
 *
 * - **"no thresholds"** instead of green. `kri.current_alert_status` is set to
 *   `green` as soon as one of the three thresholds is missing. Drawn as a
 *   green dot, that would be an all-clear derived from missing data.
 * - **"stale"** instead of green. An indicator whose last measurement lies
 *   more than two measurement intervals back says nothing about today.
 *
 * Both carry the neutral tone with the shape glyph `○` — visibly different
 * from green, and explicitly named in the text.
 */
export const kriLayer: GrcLayer = {
  id: "kri",
  titleKey: "grc.kri.title",
  feature: "F15",
  priority: PRIORITY.kri,

  forShape(shape, context) {
    const result = computeKri(context.data.elements[shape.id], context.asOf);
    if (result.stage === "none") {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const tone: GrcTone =
      result.stage === "critical"
        ? "critical"
        : result.stage === "warn"
          ? "warn"
          : result.stage === "ok"
            ? "ok"
            : "neutral";
    return [
      {
        kind: "badge",
        slot: "BL",
        // Red counts, otherwise the number of unresolved ones — never a number
        // that belongs to a tone other than the one it explains.
        text:
          result.stage === "critical"
            ? `KRI ${String(result.red)}`
            : result.stage === "warn"
              ? `KRI ${String(result.yellow)}`
              : result.stage === "ok"
                ? "KRI"
                : `KRI ${String(result.withoutThresholds + result.stale + result.neverMeasured)}`,
        tone,
        describe,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element)) {
      return undefined;
    }
    const result = computeKri(context.data.elements[element.id], context.asOf);
    if (result.stage === "none") {
      return undefined;
    }
    const text = context.text;
    const parts: string[] = [];
    if (result.red > 0) {
      parts.push(text.t("grc.kri.describe.red", { n: result.red }));
    }
    if (result.yellow > 0) {
      parts.push(text.t("grc.kri.describe.yellow", { n: result.yellow }));
    }
    if (result.withoutThresholds > 0) {
      // Named explicitly: "without thresholds" is not a green state.
      parts.push(
        text.t("grc.kri.describe.withoutThresholds", {
          n: result.withoutThresholds,
        }),
      );
    }
    if (result.neverMeasured > 0) {
      parts.push(
        text.t("grc.kri.describe.neverMeasured", { n: result.neverMeasured }),
      );
    }
    if (result.stale > 0) {
      parts.push(
        text.t("grc.kri.describe.stale", {
          n: result.stale,
          factor: KRI_STALE_FACTOR,
        }),
      );
    }
    if (parts.length === 0) {
      parts.push(text.t("grc.kri.describe.green", { n: result.items.length }));
    }
    const worst = result.worst;
    if (worst) {
      const detail: string[] = [worst.title];
      if (worst.value !== undefined) {
        detail.push(
          `${formatNumber(worst.value, text)}${worst.unit ? ` ${worst.unit}` : ""}`,
        );
      }
      // The direction belongs in the sentence: "18 %" is no statement without it.
      detail.push(
        text.t(
          worst.direction === "asc"
            ? "grc.kri.describe.highIsBad"
            : "grc.kri.describe.lowIsBad",
        ),
      );
      if (worst.trend) {
        const trendKey = KRI_TREND_WORD[worst.trend];
        detail.push(trendKey === undefined ? worst.trend : text.t(trendKey));
      }
      if (worst.measuredAt) {
        const age = Math.max(0, daysBetween(worst.measuredAt, context.asOf));
        detail.push(text.t("grc.kri.describe.measuredAgo", { n: age }));
      } else {
        detail.push(text.t("grc.kri.describe.notMeasuredYet"));
      }
      parts.push(detail.join(", "));
    }
    return `${parts.join("; ")}.`;
  },

  legend(context) {
    const any = Object.values(context.data.elements).some(
      (element) => (element?.kris?.length ?? 0) > 0,
    );
    if (!any) {
      return [];
    }
    return legendOf(context.text, [
      ["critical", "grc.kri.legend.red"],
      ["warn", "grc.kri.legend.warn"],
      ["ok", "grc.kri.legend.ok"],
      ["neutral", "grc.kri.legend.none"],
    ]);
  },
};

/* ------------------------------------------------------------------ *
 * F11 — Cost distribution (lane footer)
 * ------------------------------------------------------------------ */

/**
 * [ARCTOS-FULL-2026-08-31 · OP-006] The layer for which `STUFE2-A2-GRC.md` §6
 * first needed a slot: "a slot of its own ("lane footer") that §3.3.1 does
 * not provide for — inventing it would have softened the slot system before
 * it had proven itself." The slot now exists (`slots.ts`,
 * `GrcLaneFooterSignal`).
 *
 * **What the bar says and what it does not.** It says: this frame carries X %
 * of the costs that this diagram KNOWS. It does not say: X % of the costs. The
 * difference is stated in the description as soon as not every activity
 * carries a cost entry — and without a single entry the layer stays silent
 * altogether instead of attributing 0 % to every frame.
 */
export const costLayer: GrcLayer = {
  id: "cost",
  titleKey: "grc.cost.title",
  feature: "F11",
  priority: PRIORITY.cost,

  forShape(shape, context) {
    if (shape.type !== "bpmn:Lane" && shape.type !== "bpmn:Participant") {
      return [];
    }
    const result = laneCosts(context);
    const entry = result.byLane.get(shape.id);
    // No bar without known costs: "0 %" on every frame would be a
    // distribution statement about a distribution nobody knows.
    if (!entry || result.total <= 0 || entry.activitiesWithCost === 0) {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    return [
      {
        kind: "lane-footer",
        share: entry.share,
        // The highest share stands out without being a finding: expensive is
        // not bad. Hence `accent` and not `critical`.
        tone: entry.share >= 0.4 ? "accent" : "info",
        label: `${formatMoney(entry.cost, result.currency, context.text)} · ${percent(entry.share, context.text)}`,
        describe,
      },
    ];
  },

  describe(element, context) {
    if (!isShape(element) || !isContainer(element)) {
      return undefined;
    }
    const result = laneCosts(context);
    const entry = result.byLane.get(element.id);
    if (!entry || result.total <= 0 || entry.activitiesWithCost === 0) {
      return undefined;
    }
    const text = context.text;
    const parts = [
      text.t("grc.cost.describe.share", {
        share: percent(entry.share, text),
        cost: formatMoney(entry.cost, result.currency, text),
        total: formatMoney(result.total, result.currency, text),
      }),
    ];
    if (result.coverage < 1) {
      // The mandatory disclosure: the share refers to the KNOWN costs.
      parts.push(
        text.t("grc.cost.describe.basis", {
          withCost: result.withCost,
          activities: result.activities,
        }),
      );
    }
    return `${parts.join(", ")}.`;
  },

  legend(context) {
    const result = laneCosts(context);
    if (result.total <= 0) {
      return [];
    }
    const text = context.text;
    const entries: GrcLegendEntry[] = [
      {
        tone: "accent",
        glyph: TONE_GLYPH.accent,
        text: text.t("grc.cost.legend.high", { percent: percent(0.4, text) }),
      },
      {
        tone: "info",
        glyph: TONE_GLYPH.info,
        text: text.t("grc.cost.legend.share"),
      },
    ];
    if (result.coverage < 1) {
      entries.push({
        tone: "neutral",
        glyph: TONE_GLYPH.neutral,
        text: text.t("grc.cost.legend.basis", {
          withCost: result.withCost,
          activities: result.activities,
        }),
      });
    }
    return entries;
  },
};

/**
 * The cost calculation once per context.
 *
 * It is diagram-wide, but `forShape` is called per frame — without a cache it
 * would be a calculation over all activities per lane. The key is the
 * context, not the scene: the same data set with a different reference date
 * is a different calculation.
 */
const LANE_COST_CACHE = new WeakMap<GrcLayerContext, LaneCostResult>();

function laneCosts(context: GrcLayerContext): LaneCostResult {
  const cached = LANE_COST_CACHE.get(context);
  if (cached) return cached;
  const result = computeLaneCosts(
    context.graph,
    context.data,
    (id) => laneOf(context.graph, id)?.id,
  );
  LANE_COST_CACHE.set(context, result);
  return result;
}

/**
 * Monetary amount with the digit grouping of the language; without a known
 * currency, no symbol.
 */
function formatMoney(
  value: number,
  currency: string | undefined,
  text: BpmnText,
): string {
  const rounded = Math.round(value);
  return `${formatNumber(rounded, text)}${currency === undefined ? "" : ` ${currency}`}`;
}

/* ------------------------------------------------------------------ *
 * BR — Validation markers ("Modelling" view)
 * ------------------------------------------------------------------ */

/**
 * [ARCTOS-FULL-2026-08-31 · OP-011] The layer that `STUFE2-A2-GRC.md` §6 had
 * deferred with "the view is set up and leaves the slot free".
 *
 * **What it draws, and what it explicitly does not.** It draws a marker on
 * elements for which a finding exists. It draws **nothing** on elements
 * without a finding — no green tick, no all-clear. The reason is the core of
 * this layer: without an attached list of findings (`context.validation` is
 * then empty) it cannot tell whether the model was checked and is fine or
 * whether nobody checked it. A green tick would, in the second case, be a
 * claim that no tool has backed — and a modelling error looks perfectly
 * correct on screen anyway (the reason `src/verify/` exists at all).
 *
 * **Why the findings are not computed here.** The check needs the moddle
 * tree, which this layer does not have (it only knows the `Scene`), and
 * `src/verify/` must not end up in any application bundle. The layer
 * therefore reads what is attached to it; the translation of the two checking
 * tools into this form is in `src/verify/markers.ts`.
 *
 * **An error is not a warning.** `error` means: the document is broken,
 * `bpmn-moddle` loses on the next save whatever it cannot resolve
 * (`test/model/ROUNDTRIP-REPORT.md`, cause 2). That is silent data loss one
 * save later and therefore carries the critical tone; a warning is legal BPMN
 * with a bad smell.
 */
export const validationLayer: GrcLayer = {
  id: "validation",
  titleKey: "grc.validation.title",
  // The marker belongs to the view table from §3.3 ("Modelling", column
  // BR) and carries no F number: it is not a GRC function from §3.12 but the
  // check of the document on which all GRC functions build.
  feature: "§3.3",
  priority: PRIORITY.validation,

  forShape(shape, context) {
    const findings = validationFor(shape.id, context.validation);
    if (findings.length === 0) {
      return [];
    }
    const describe = this.describe(shape, context);
    if (describe === undefined) {
      return [];
    }
    const errors = findings.filter(
      (finding) => finding.severity === "error",
    ).length;
    return [
      {
        kind: "badge",
        slot: "BR",
        // `§` is the shape glyph of the critical tone and is part of the glyph
        // set that STUFE2-A2-GRC.md §7.2 fixed after rasterising — four
        // characters had become empty boxes there.
        text: errors > 0 ? `!${String(errors)}` : `?${String(findings.length)}`,
        tone: errors > 0 ? "critical" : "warn",
        refs: findings.map((finding, index) => ({
          id: finding.elementId ?? `${shape.id}#${String(index)}`,
          title: finding.message,
        })),
        describe,
      },
    ];
  },

  describe(element, context) {
    const findings = validationFor(element.id, context.validation);
    if (findings.length === 0) {
      return undefined;
    }
    const errors = findings.filter((finding) => finding.severity === "error");
    const warnings = findings.filter(
      (finding) => finding.severity === "warning",
    );
    const text = context.text;
    const parts: string[] = [];
    if (errors.length > 0) {
      parts.push(
        text.count("grc.validation.describe.errors", errors.length, {
          messages: errors.map((finding) => finding.message).join("; "),
        }),
      );
    }
    if (warnings.length > 0) {
      parts.push(
        text.count("grc.validation.describe.warnings", warnings.length, {
          messages: warnings.map((finding) => finding.message).join("; "),
        }),
      );
    }
    return `${parts.join(". ")}.`;
  },

  legend(context) {
    if (context.validation.length === 0) {
      // No legend without findings: a legend that explains an error colour
      // that does not appear in the picture makes the reader search.
      return [];
    }
    return legendOf(context.text, [
      ["critical", "grc.validation.legend.error"],
      ["warn", "grc.validation.legend.warning"],
    ]);
  },
};

/**
 * Findings for an element, in a stable order.
 *
 * Errors before warnings, then by rule ID: the same list of findings must
 * produce the same sentence, otherwise the text alternative depends on the
 * order in which a checking tool walks the tree.
 */
function validationFor(
  elementId: string,
  findings: readonly GrcValidationFinding[],
): readonly GrcValidationFinding[] {
  return findings
    .filter((finding) => finding.elementId === elementId)
    .sort(
      (a, b) =>
        Number(b.severity === "error") - Number(a.severity === "error") ||
        a.rule.localeCompare(b.rule) ||
        a.message.localeCompare(b.message),
    );
}

/** All built layers. */
export const ALL_LAYERS: readonly GrcLayer[] = [
  controlCoverageLayer,
  controlLayer,
  riskLayer,
  findingLayer,
  lineOfDefenseLayer,
  raciLayer,
  callActivityLayer,
  evidenceLayer,
  controlTestLayer,
  frameworkLayer,
  sodLayer,
  privacyLayer,
  dpiaLayer,
  retentionLayer,
  trustBoundaryLayer,
  bcmLayer,
  assetLayer,
  outageLayer,
  conformanceLayer,
  operationsLayer,
  commentsLayer,
  laneLayer,
  documentLayer,
  incidentLayer,
  workItemLayer,
  validationLayer,
  costLayer,
  kriLayer,
];

/* ------------------------------------------------------------------ *
 * Filters (§3.3.5 rule 1: dim, never hide)
 * ------------------------------------------------------------------ */

/** Filter "only steps with open findings". */
export const openFindingsFilter: GrcFilter = {
  id: "open-findings",
  label: DEFAULT_BPMN_TEXT.t("grc.filter.openFindings"),
  labelKey: "grc.filter.openFindings",
  matches(shape: BpmnShape, context: GrcLayerContext): boolean {
    return (
      computeFindings(context.data.elements[shape.id], context.asOf).stage !==
      "none"
    );
  },
};

/** Filter "deletion deadline < 12 months" (§3.12/F10). */
export const shortRetentionFilter: GrcFilter = {
  id: "short-retention",
  label: DEFAULT_BPMN_TEXT.t("grc.filter.shortRetention", {
    months: SHORT_RETENTION_MONTHS,
  }),
  labelKey: "grc.filter.shortRetention",
  labelParams: { months: SHORT_RETENTION_MONTHS },
  matches(shape: BpmnShape, context: GrcLayerContext): boolean {
    return (
      computeRetention(context.data.elements[shape.id]?.ropa).stage === "short"
    );
  },
};

/** Filter "affected by the outage". */
export const outageFilter: GrcFilter = {
  id: "outage",
  label: DEFAULT_BPMN_TEXT.t("grc.filter.outage"),
  labelKey: "grc.filter.outage",
  matches(shape: BpmnShape, context: GrcLayerContext): boolean {
    const state = context.outage?.steps.get(shape.id)?.state;
    return state !== undefined && state !== "unaffected";
  },
};

/** Needed by `laneOf` — here only so that the import is not unused. */
export function laneNameOf(
  context: GrcLayerContext,
  shapeId: string,
): string | undefined {
  const lane = laneOf(context.graph, shapeId);
  if (!lane) {
    return undefined;
  }
  return context.data.lanes?.[lane.id]?.name ?? nameOf(lane);
}
