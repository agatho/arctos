/**
 * The contract upwards: what the application must deliver so that the GRC
 * diagram layer can draw — and what it reports back when someone clicks
 * something (Plan §3.3.6, §3.12).
 *
 * **Principle.** This layer has *no* database access and knows neither
 * Drizzle nor `fetch`. It receives a fully computed data set — exactly the
 * payload that the planned endpoint
 *
 * ```
 * GET /api/v1/processes/:id/diagram-overlay?version=:vid&layers=…
 * ```
 *
 * is to deliver (one call, one cache entry, one RLS check). Anything a user
 * must not see never arrives in the first place: the filtering is
 * server-side, not here. That is why every field is optional — a missing
 * entry means "not present **or** not visible", and the layer deliberately
 * does not distinguish the two.
 *
 * **Naming.** The field names follow the tables from §3.13 in camelCase, so
 * that the later binding is a mechanical mapping and not an act of
 * translation. Where a field presupposes a schema change, that is noted on
 * the type — and collected in `STUFE2-A2-GRC.md`, section "Schema needs"
 * (Schemabedarf).
 */

/* ------------------------------------------------------------------ *
 * Shared small parts
 * ------------------------------------------------------------------ */

/** Reference to a role (`custom_role`). */
export interface GrcRoleRef {
  readonly id: string;
  readonly name: string;
  /** Abbreviation for display at the element (2–3 characters), e.g. `EK`. */
  readonly short?: string;
}

/** Reference to any GRC object that can open a panel. */
export interface GrcObjectRef {
  readonly id: string;
  readonly title: string;
}

export type GrcCriticality = "very_high" | "high" | "medium" | "low";

export type GrcControlEffectiveness =
  "effective" | "partial" | "ineffective" | "untested";

export type GrcFindingSeverity = "low" | "medium" | "high" | "critical";

export type GrcLineOfDefense = "first" | "second" | "third" | "oversight";

/* ------------------------------------------------------------------ *
 * Objektgruppe A — Risiko, Kontrolle, Feststellung, LoD, Call Activity
 * ------------------------------------------------------------------ */

/** `risk` ⋈ `process_step_risk` (present). */
export interface GrcRisk extends GrcObjectRef {
  /** Gross score, if assessed. */
  readonly inherentScore?: number;
  /** Net score after controls — the basis of every aggregation. */
  readonly residualScore: number;
  readonly owner?: string;
  readonly treatment?: string;
  /**
   * Controls that treat this risk at the step.
   * The coverage calculation (F1) checks whether an *effective* one is among
   * them.
   */
  readonly controlIds?: readonly string[];
}

/** `control` ⋈ `process_step_control` (present). */
export interface GrcControl extends GrcObjectRef {
  readonly effectiveness: GrcControlEffectiveness;
  /** `control.is_key` — assumption in Plan §3.4/A2: the field exists or is coming. */
  readonly isKey?: boolean;
  /**
   * Responsible role of the control.
   *
   * Basis of the self-control check (§3.4/A4): if the same role performs the
   * activity that is also responsible for the only control on it, that is a
   * finding.
   */
  readonly ownerRole?: GrcRoleRef;
  /** Last control test (`control_test_execution.executed_at`). */
  readonly lastTestedAt?: string;
  /** Result of the last test. */
  readonly lastTestResult?: "passed" | "failed" | "partial";
  /** Most recent evidence (`evidence.created_at`) — the basis of F4. */
  readonly lastEvidenceAt?: string;
  /** Next due date of the evidence/test. */
  readonly evidenceDueAt?: string;
}

/** `finding.process_step_id` (present). */
export interface GrcFinding extends GrcObjectRef {
  readonly severity: GrcFindingSeverity;
  readonly status: "open" | "in_progress" | "closed";
  /** Due date of the action — three-level traffic light instead of a bare count (§3.4/A3). */
  readonly dueAt?: string;
}

/** `process_step.called_process_id` (present) plus roll-up (§3.4/A5). */
export interface GrcCalledProcess {
  readonly processId: string;
  readonly name: string;
  /**
   * Aggregate of the target process. Computed server-side — the client does
   * not know the other diagram.
   */
  readonly rollup?: {
    readonly riskCount: number;
    readonly maxResidualScore: number;
    readonly residualScoreSum: number;
    /** Share of the residual risk covered by effective controls, 0…1. */
    readonly coverageRatio?: number;
    readonly openFindings?: number;
  };
}

/* ------------------------------------------------------------------ *
 * Object group B — asset, RACI, simulation, DMN
 * ------------------------------------------------------------------ */

/** `process_step_asset` → `asset` (present, without UI). */
export interface GrcAsset extends GrcObjectRef {
  readonly criticality: GrcCriticality;
  /** C/I/A profile as an abbreviation, e.g. `H/H/M`. */
  readonly cia?: string;
  readonly owner?: string;
  readonly openVulnerabilities?: number;
}

/**
 * Complete RACI assignment.
 *
 * *Schema need:* C and I have no home in the database today (§3.5/B2) — they
 * exist only as a comma-separated string in the XML. Only `process_step_raci`
 * makes this type fillable.
 */
export interface GrcRaci {
  readonly responsible?: GrcRoleRef;
  readonly accountable?: GrcRoleRef;
  readonly consulted?: readonly GrcRoleRef[];
  readonly informed?: readonly GrcRoleRef[];
}

/** `simulation_activity_param` (present). */
export interface GrcSimulation {
  readonly durationMinutes?: number;
  readonly costPerExecution?: number;
  readonly executions?: number;
  readonly currency?: string;
}

/* ------------------------------------------------------------------ *
 * Object group C/D — data protection, continuity, evidence, framework
 * ------------------------------------------------------------------ */

/** *Schema need:* `process_step_ropa` + `process_step_data_category` (§3.9). */
export interface GrcRopa {
  readonly isProcessingActivity: boolean;
  readonly purpose?: string;
  readonly legalBasis?: string;
  readonly dataCategories?: readonly GrcDataCategory[];
  /** Retention period in months — the basis of F10. */
  readonly retentionMonths?: number;
  readonly retentionBasis?: string;
  readonly requiresDpia?: boolean;
  /** Linked DPIA. If it is missing while `requiresDpia` is set, that is a finding. */
  readonly dpiaId?: string;
  readonly dpiaStatus?: "not_required" | "required" | "in_progress" | "done";
  readonly transferThirdCountry?: boolean;
  /** ISO-3166-1 alpha-2, e.g. `US`. */
  readonly transferCountry?: string;
  readonly transferSafeguard?: string;
  readonly recipients?: readonly GrcObjectRef[];
}

export interface GrcDataCategory extends GrcObjectRef {
  readonly isSpecialCategory?: boolean;
}

/** *Schema need:* `process_step_bia` (§3.10). */
export interface GrcBia {
  readonly criticality: GrcCriticality;
  readonly mtpdMinutes?: number;
  readonly rtoMinutes?: number;
  readonly rpoMinutes?: number;
  readonly workaround?: string;
  readonly workaroundMaxDurationMinutes?: number;
}

/** `process_framework_mapping` (+`process_step_id`, §3.6) → `catalog_entry`. */
export interface GrcFrameworkMapping {
  readonly id: string;
  readonly frameworkId: string;
  readonly frameworkName: string;
  /** Requirement identifier, e.g. `A.8.2`. */
  readonly requirementRef: string;
  readonly requirementTitle?: string;
  /** Degree of coverage of this requirement at this step. */
  readonly coverage: "covered" | "partial" | "gap";
}

/** `process_comment(entity_type='process_step')` — present, unused (§3.7). */
export interface GrcComments {
  readonly openThreads: number;
  readonly totalThreads: number;
  readonly lastAuthor?: string;
  readonly lastAt?: string;
  /** In review mode: annotations that block an approval. */
  readonly blocking?: number;
}

/** Mapping event log ↔ element (§3.8). */
export type GrcActivityMatchKind =
  "exact" | "normalized" | "fuzzy" | "manual" | "unmapped";

/** Mining metrics per element. */
export interface GrcConformanceElement {
  readonly matchKind: GrcActivityMatchKind;
  readonly observedCases?: number;
  readonly meanDurationMinutes?: number;
  readonly reworkLoops?: number;
  readonly isBottleneck?: boolean;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-008] A risk indicator at the step (F15).
 *
 * **The finding that made this type possible.** `STUFE2-A2-GRC.md` §6
 * deferred F15 because `kri_measurement` supposedly had "no time-series
 * contract and no statement of direction" — without a direction the traffic
 * light would be a number without meaning. Measured against the schema, that
 * is not true: `kri.direction` (`asc` | `desc`, NOT NULL) has existed since
 * Sprint 2, as have the three thresholds, the traffic-light state, the trend
 * and `last_measured_at`. And the meaning is not only there, it is also
 * **applied**: `POST /kris/:id/measurements` computes traffic light and trend
 * from the direction on every measurement and writes them back to the row.
 * So the traffic light has a fixed meaning — the same one the whole product
 * uses.
 *
 * **Two things this type therefore keeps apart.**
 *
 * 1. `alert` is **optional**. The database has `current_alert_status` with
 *    default `green`, and the calculation returns `green` as soon as ONE of
 *    the three thresholds is missing. So "green" there also means "no
 *    thresholds recorded" — in the diagram that would be an all-clear from
 *    missing data, i.e. exactly the kind of number this audit objects to
 *    elsewhere. Without complete thresholds the field therefore stays empty.
 * 2. `measuredAt` and `frequency` belong with it. A green indicator whose
 *    last measurement is eight months old says nothing about today; without
 *    the as-of date the traffic light is a claim about the present from data
 *    of the past. That is the same reason why `computedAt` is a mandatory
 *    field throughout the contract.
 */
export interface GrcKri extends GrcObjectRef {
  /** `asc` = high is bad, `desc` = low is bad. */
  readonly direction: "asc" | "desc";
  /** Traffic-light state — missing if not all three thresholds are recorded. */
  readonly alert?: "green" | "yellow" | "red";
  readonly trend?: "improving" | "stable" | "worsening";
  readonly value?: number;
  readonly unit?: string;
  /** `kri.last_measured_at` — without it the traffic light is undated. */
  readonly measuredAt?: string;
  /** Measurement interval; the basis of the staleness check. */
  readonly frequency?: "daily" | "weekly" | "monthly" | "quarterly";
  /** The risk whose early-warning signal this indicator is. */
  readonly riskId?: string;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-004] A security incident at a step (F14) —
 * `security_incident` with `process_step_id` since migration 0454.
 *
 * Until Wave 3b the contract carried `GrcObjectRef` here, i.e. ID and title.
 * That is enough for a list and not for a diagram: a badge that says "2
 * incidents" without saying whether they are running and how severe they
 * are is a number without a consequence for action. Severity and openness
 * are the two pieces of information a reviewer asks for first — they
 * therefore belong on the element and not in a panel behind it.
 */
export interface GrcIncident extends GrcObjectRef {
  readonly severity: GrcFindingSeverity;
  /** `security_incident.status` as a raw value — for the text form. */
  readonly status?: string;
  /**
   * Is the incident still running?
   *
   * **Deliberately here and not derived from `status`.** The life cycle has
   * seven stages, and which of them counts as closed is a domain decision of
   * the endpoint (`closed_at IS NULL AND status <> 'closed'`) — not a string
   * check in the drawing layer.
   */
  readonly isOpen: boolean;
  readonly detectedAt?: string;
  /** Reportable personal data breach (Art. 33 GDPR). */
  readonly isDataBreach?: boolean;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-005] An open action at a step (F16) —
 * `work_item` with `process_step_id` since migration 0454.
 *
 * As with F14, the contract carried only `GrcObjectRef`. Here, however, the
 * **due date** is the whole statement: "three open actions" is a number,
 * "one of them twelve days overdue" is a finding. `dueAt` is therefore part
 * of the data set and not an optional extra.
 */
export interface GrcWorkItem extends GrcObjectRef {
  /** `work_item.due_date`; missing if no deadline is set. */
  readonly dueAt?: string;
  /** `work_item.status` as a raw value — for the text form. */
  readonly status?: string;
  /** `work_item.type_key` (`audit`, `control`, `risk`, …). */
  readonly typeKey?: string;
  /** Responsible person, where named. */
  readonly responsible?: string;
}

/* ------------------------------------------------------------------ *
 * Element, edge and lane data set
 * ------------------------------------------------------------------ */

/**
 * Everything attached to *one* BPMN element.
 *
 * The key in the data set is the BPMN element ID. As soon as
 * `process_step.step_key` exists (§3.2), `stepKey` takes its place — that is
 * why it is already provided for here, but not load-bearing.
 */
export interface GrcElementData {
  readonly stepKey?: string;
  readonly risks?: readonly GrcRisk[];
  readonly controls?: readonly GrcControl[];
  readonly findings?: readonly GrcFinding[];
  readonly lineOfDefense?: GrcLineOfDefense;
  readonly calledProcess?: GrcCalledProcess;
  readonly assets?: readonly GrcAsset[];
  readonly raci?: GrcRaci;
  readonly simulation?: GrcSimulation;
  readonly dmnDecision?: GrcObjectRef;
  readonly ropa?: GrcRopa;
  readonly bia?: GrcBia;
  readonly documents?: readonly GrcObjectRef[];
  readonly frameworks?: readonly GrcFrameworkMapping[];
  readonly comments?: GrcComments;
  readonly conformance?: GrcConformanceElement;
  /** [OP-008] Risk indicators at this step (F15). */
  readonly kris?: readonly GrcKri[];
  /** [OP-004] Security incidents at this step (F14). */
  readonly incidents?: readonly GrcIncident[];
  /** [OP-005] Open actions at this step (F16). */
  readonly workItems?: readonly GrcWorkItem[];
}

/** What is attached to an edge (SequenceFlow, MessageFlow). */
export interface GrcEdgeData {
  /** Observed frequency from the event log. */
  readonly frequency?: number;
  /** Branching probability, 0…1. */
  readonly probability?: number;
  readonly waitMinutes?: number;
  /**
   * Observation status: modelled and observed, modelled but never observed,
   * or an observed deviation without a counterpart in the model.
   */
  readonly observation?: "observed" | "unobserved";
  /**
   * Transfer of personal data over this edge — the precondition for F5 to
   * treat the edge as a data flow at all.
   */
  readonly carriesPersonalData?: boolean;
}

/** *Schema need:* `process_lane` (§3.11) — today there is no lane table. */
export interface GrcLaneData {
  readonly name?: string;
  readonly kind?: "lane" | "pool";
  readonly orgUnit?: GrcObjectRef;
  readonly role?: GrcRoleRef;
  /** The lane's owner is a service provider → trigger of the trust boundary. */
  readonly vendor?: {
    readonly id: string;
    readonly name: string;
    readonly riskClass?: string;
  };
  readonly isExternal?: boolean;
  /** ISO-3166-1 alpha-2 of the country of domicile, if a third country. */
  readonly thirdCountry?: string;
  /** Share of role members with completed mandatory training, 0…1. */
  readonly trainingRatio?: number;
  /** Rate of policy acknowledgement, 0…1. */
  readonly acknowledgmentRatio?: number;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-010] The breakdown per role — the missing
   * part of F17.
   *
   * `trainingRatio` above is a **ratio of the lane role**: a number that says
   * something is missing, but not for whom and how much. "75 %" means
   * something different with four members than with forty, and as a rule
   * several roles work in a lane — the lane role is only the owning one.
   * Without the breakdown the acknowledgement gap is countable but not
   * actionable.
   *
   * The roles are the owning role of the lane **and** the RACI roles of the
   * steps assigned to this lane (`process_step.lane_step_id`, migration
   * 0445) — not guessed geometrically.
   */
  readonly qualification?: readonly GrcLaneQualification[];
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-010] The qualification status of a role in a
 * lane.
 *
 * **Absolute numbers, not ratios.** The ratio is already on the lane; what
 * was missing here was the basis: `3 of 12` is a work instruction, `75 %` is
 * a metric. The flags `hasMandatoryTraining`/`hasMandatoryPolicy` are kept
 * because `0 of 0` is not a zero-percent ratio but no ratio at all — the same
 * rule as for `trainingRatio` (STUFE2-E-SCHEMA.md §3.1).
 */
export interface GrcLaneQualification {
  readonly role: GrcRoleRef;
  /** Members of the role in the tenant. */
  readonly memberCount: number;
  /** With completed mandatory training; missing without mandatory training. */
  readonly trainedCount?: number;
  /** With acknowledgement; missing without mandatory distribution. */
  readonly acknowledgedCount?: number;
  /** Whether the role is the owning role of the lane or merely works in it. */
  readonly isLaneRole: boolean;
}

/* ------------------------------------------------------------------ *
 * [ARCTOS-FULL-2026-08-31 · OP-011] Validation findings ("Modelling" view)
 * ------------------------------------------------------------------ */

export type GrcValidationSeverity = "error" | "warning";

/**
 * A modelling finding, attached to an element.
 *
 * **Why this is not part of `GrcOverlayData`.** Everything else in this file
 * is server data: it comes from the database and is fetched via the overlay
 * endpoint. A validation finding is something else — it arises from the
 * document that the modeller is currently editing **in the browser**, and
 * changes with every operation. Routing it through the endpoint would mean
 * asking the server about the state of a document it does not have. It is
 * therefore attached to the context (`GrcLayerContext.validation`), not to
 * the data set.
 *
 * **Why the layer declares its own form.** The checking tools live in
 * `src/verify/` and in `src/modeling/invariants.ts` and each carry their own
 * finding types (`InvariantViolation` with `code`, `SchemaFinding` with
 * `kind`/`line`). Importing one of them here would tie the drawing layer to a
 * checking tool — and `src/verify/` must explicitly not end up in any
 * application bundle (see its header comment). The implementation therefore
 * lives where the tools live: `src/verify/markers.ts`.
 */
export interface GrcValidationFinding {
  /** Stable identifier of the rule, e.g. `DI_MISSING` or `attribute-type`. */
  readonly rule: string;
  readonly severity: GrcValidationSeverity;
  /** BPMN element ID; missing if the finding concerns the document as a whole. */
  readonly elementId?: string;
  readonly message: string;
}

/* ------------------------------------------------------------------ *
 * Diagram-wide information
 * ------------------------------------------------------------------ */

/** *Schema need:* `sod_rule` (§3.11) — nothing exists for it in the schema. */
export interface GrcSodRule {
  readonly id: string;
  readonly roleAId: string;
  readonly roleBId: string;
  readonly severity: GrcFindingSeverity;
  readonly rationale?: string;
  readonly frameworkRef?: string;
}

/** Selection for the outage simulation (F6). */
export interface GrcOutageScenario {
  readonly assetId: string;
  readonly assetName?: string;
  /** How long the outage has already lasted (for the MTPD breaking point). */
  readonly elapsedMinutes?: number;
}

/** Selection for the framework coverage view (F8). */
export interface GrcFrameworkSelection {
  readonly frameworkId: string;
  readonly frameworkName?: string;
  /** Selected requirements; empty = all of the framework. */
  readonly requirementRefs?: readonly string[];
}

/** `process_conformance_result` + `process_event_activity_map` (§3.8). */
export interface GrcConformanceSummary {
  /**
   * Share of events whose activity is assigned to an element, 0…1.
   *
   * **Without this value no heatmap is drawn** (Plan §3.8): a heatmap that is
   * silently wrong is worse than none.
   */
  readonly coverageRatio?: number;
  readonly unmappedActivities?: readonly string[];
  readonly totalTraces?: number;
  readonly conformantTraces?: number;
  /** Observed, unmodelled paths from `fitness_gaps`. */
  readonly deviations?: readonly {
    readonly fromElementId: string;
    readonly toElementId: string;
    readonly frequency: number;
    readonly share?: number;
  }[];
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-012] An observed transition, as a node pair.
 *
 * **Why as a pair and not as an edge identifier.** `GrcEdgeData` is a record
 * over **edge IDs**, and those are exactly what the server does not know: the
 * BPMN identifier of a SequenceFlow is in no table of the schema (checked —
 * `process_step` holds nodes, nobody holds edges). An endpoint that does not
 * parse a BPMN file could only invent an edge identifier. It therefore
 * delivers the pair, and the diagram layer resolves it — the scene knows the
 * source and target of every connection. `conformance.deviations` has taken
 * the same route since 0465.
 *
 * `probability` is an **observed** ratio: this transition divided by all
 * observed transitions from the same node. It does not say with what
 * probability a gateway chooses a branch — a branch never observed does not
 * appear in the calculation.
 */
export interface GrcObservedTransition {
  readonly fromElementId: string;
  readonly toElementId: string;
  readonly frequency: number;
  /** Share of all observed exits of the source node, 0…1. */
  readonly probability?: number;
  /** Whether the model connects the two nodes directly. */
  readonly isModelled?: boolean;
}

export interface GrcDiagramData {
  readonly processId?: string;
  readonly processName?: string;
  readonly versionId?: string;
  readonly sodRules?: readonly GrcSodRule[];
  readonly outage?: GrcOutageScenario;
  readonly framework?: GrcFrameworkSelection;
  readonly conformance?: GrcConformanceSummary;
  /**
   * [OP-012] Observed transitions from the event log
   * (`process_event_transition_map`, migration 0476). The layers resolve them
   * to the connections of the scene.
   */
  readonly transitions?: readonly GrcObservedTransition[];
  /** Reference date of all due-date calculations (default: `computedAt`). */
  readonly asOf?: string;
}

/**
 * The complete payload of the overlay endpoint.
 *
 * `computedAt` is mandatory: every display that is built from cached data
 * must be able to state its as-of time ("As of: 3 minutes ago"). A diagram
 * with silently outdated control states is an audit risk.
 */
export interface GrcOverlayData {
  readonly computedAt: string;
  readonly ttlSeconds?: number;
  readonly elements: Readonly<Record<string, GrcElementData | undefined>>;
  readonly edges?: Readonly<Record<string, GrcEdgeData | undefined>>;
  readonly lanes?: Readonly<Record<string, GrcLaneData | undefined>>;
  readonly diagram?: GrcDiagramData;
}

/** Empty data set — for tests and for the "nothing loaded yet" state. */
export const EMPTY_OVERLAY_DATA: GrcOverlayData = {
  computedAt: "1970-01-01T00:00:00.000Z",
  elements: {},
};

/* ------------------------------------------------------------------ *
 * Events upwards
 * ------------------------------------------------------------------ */

/**
 * What happens when someone clicks something or activates it with the
 * keyboard.
 *
 * The diagram layer opens **no** panel and navigates nowhere — it reports
 * what was meant. That keeps it free of routing and makes it equally usable
 * in Storybook, tests and server-side rendering.
 */
export type GrcInteraction =
  | {
      readonly type: "badge.activate";
      readonly elementId: string;
      readonly layerId: string;
      readonly slot: "TL" | "TR" | "BL" | "BR";
      /** The objects behind the badge — the basis for choosing the panel. */
      readonly refs: readonly GrcObjectRef[];
    }
  | {
      readonly type: "overflow.open";
      readonly elementId: string;
      /** Displaced signals with layer ID and description. */
      readonly suppressed: readonly {
        readonly layerId: string;
        readonly text: string;
      }[];
    }
  | {
      readonly type: "pin.open";
      readonly elementId: string;
      readonly openThreads: number;
    }
  | {
      readonly type: "shape.activate";
      readonly elementId: string;
      readonly layerId: string;
    }
  | {
      readonly type: "edge.activate";
      readonly edgeId: string;
      readonly layerId: string;
    }
  | {
      readonly type: "arc.activate";
      readonly conflictId: string;
      readonly elementIds: readonly [string, string];
    }
  | {
      readonly type: "banner.activate";
      readonly layerId: string;
      readonly text: string;
    };

export type GrcInteractionHandler = (event: GrcInteraction) => void;
