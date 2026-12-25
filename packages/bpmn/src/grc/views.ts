/**
 * Views instead of individual switches (Plan §3.3.3) and role presets
 * (§3.3.4).
 *
 * A **view** is a named preset: which layers are on, which of them supplies
 * the shape coding, which legend is shown, which columns the text
 * alternative gets. Users switch views, not layers — advanced users may
 * enable individual layers in addition; the budget from §3.3.2 still applies.
 *
 * The table below is the one from §3.3.3, one to one in code. Where a row
 * names a layer that this expansion stage has not built (validation in the
 * "Modelling" view, EAM assignment lines in "Architecture"), it is missing
 * here — and is listed in the log under "not built".
 */

import {
  DEFAULT_BPMN_TEXT,
  type BpmnText,
  type BpmnTextKey,
} from "../i18n/text";
import { ALL_LAYERS } from "./catalog";
import {
  createLayerRegistry,
  type GrcLayer,
  type GrcLayerRegistry,
} from "./layers";

export type GrcViewId =
  | "modeling"
  | "risk-control"
  | "compliance"
  | "privacy"
  | "continuity"
  | "operations"
  | "organization"
  | "architecture"
  | "responsibility";

export interface GrcView {
  readonly id: GrcViewId;
  /** [OP-546] Catalogue key of the title; see {@link viewTitle}. */
  readonly titleKey: BpmnTextKey;
  /**
   * Catalogue key of a sentence that explains the view in the interface;
   * see {@link viewPurpose}.
   */
  readonly purposeKey: BpmnTextKey;
  /** Active layers, in the order of the table from §3.3.3. */
  readonly layers: readonly string[];
  /**
   * The layer that may supply the shape coding. All other `shape` signals are
   * displaced and end up in the collector badge — at most one shape coding
   * (§3.3.2).
   */
  readonly shapeCodingLayer: string | undefined;
}

export const GRC_VIEWS: Readonly<Record<GrcViewId, GrcView>> = {
  modeling: {
    id: "modeling",
    titleKey: "grc.views.modeling.title",
    purposeKey: "grc.views.modeling.purpose",
    // [ARCTOS-FULL-2026-08-31 · OP-011] The validation marker is the one
    // exception to "without distraction": a modelling error looks correct on
    // screen and only becomes noticeable when a third-party tool can no
    // longer read the file months later. Without an attached list of
    // findings the layer stays silent — the view then stays as empty as
    // before.
    layers: ["validation", "comments"],
    shapeCodingLayer: undefined,
  },
  "risk-control": {
    id: "risk-control",
    titleKey: "grc.views.riskControl.title",
    purposeKey: "grc.views.riskControl.purpose",
    layers: [
      "control-coverage",
      "control",
      "risk",
      "line-of-defense",
      "raci",
      "call-activity",
      "finding",
      // [ARCTOS-FULL-2026-08-31 · OP-004/OP-005] The incident that has
      // occurred and the action running from it belong in the view that asks
      // about risk and control: they are the outcome against which both are
      // measured.
      "incident",
      "work-item",
      // [ARCTOS-FULL-2026-08-31 · OP-008] The early-warning signal belongs next
      // to the risk whose signal it is. In the priority order it sits below
      // the findings that have occurred and is therefore often displaced into
      // the collector badge in a full view — it is named there nonetheless.
      "kri",
      "comments",
    ],
    shapeCodingLayer: "control-coverage",
  },
  compliance: {
    id: "compliance",
    titleKey: "grc.views.compliance.title",
    purposeKey: "grc.views.compliance.purpose",
    layers: ["evidence", "framework", "control-test", "finding", "comments"],
    shapeCodingLayer: "evidence",
  },
  privacy: {
    id: "privacy",
    titleKey: "grc.views.privacy.title",
    purposeKey: "grc.views.privacy.purpose",
    layers: [
      "privacy",
      "dpia",
      "retention",
      "trust-boundary",
      "lane",
      "comments",
    ],
    shapeCodingLayer: "privacy",
  },
  continuity: {
    id: "continuity",
    titleKey: "grc.views.continuity.title",
    purposeKey: "grc.views.continuity.purpose",
    // [ARCTOS-FULL-2026-08-31 · OP-004] Incidents here too: the outage
    // simulation asks "what if", the incident says "what was". Whoever sees
    // both side by side can tell whether the assumption holds.
    layers: ["outage", "bcm", "asset", "incident", "comments"],
    shapeCodingLayer: "outage",
  },
  operations: {
    id: "operations",
    titleKey: "grc.views.operations.title",
    purposeKey: "grc.views.operations.purpose",
    // [ARCTOS-FULL-2026-08-31 · OP-006] F11 belongs here: the view asks
    // "model versus reality", and where the money goes is the second half of
    // that question. The gutter shows the costs per activity, the bar the
    // share per frame — the same source, two resolutions.
    // [OP-008] In this view the KRI badge stands uncrowded: here it is the
    // metric that matters, not the footnote next to an incident.
    layers: ["conformance", "operations", "cost", "kri", "comments"],
    shapeCodingLayer: "conformance",
  },
  organization: {
    id: "organization",
    titleKey: "grc.views.organization.title",
    purposeKey: "grc.views.organization.purpose",
    layers: ["sod", "raci", "lane", "line-of-defense", "comments"],
    shapeCodingLayer: undefined,
  },
  architecture: {
    id: "architecture",
    titleKey: "grc.views.architecture.title",
    purposeKey: "grc.views.architecture.purpose",
    layers: ["asset", "lane", "comments"],
    shapeCodingLayer: undefined,
  },
  responsibility: {
    id: "responsibility",
    titleKey: "grc.views.responsibility.title",
    purposeKey: "grc.views.responsibility.purpose",
    // [ARCTOS-FULL-2026-08-31 · OP-005] "What is open at my step?" is exactly
    // the question of this view — until now it could not answer it.
    layers: ["raci", "document", "line-of-defense", "work-item", "comments"],
    shapeCodingLayer: undefined,
  },
};

/** Role presets (§3.3.4). */
export const ROLE_DEFAULT_VIEW: Readonly<Record<string, GrcViewId>> = {
  process_modeler: "modeling",
  process_owner: "modeling",
  risk_manager: "risk-control",
  second_line: "risk-control",
  internal_audit: "compliance",
  auditor: "compliance",
  data_protection_officer: "privacy",
  bcm_officer: "continuity",
  operations: "operations",
  iam: "organization",
  enterprise_architect: "architecture",
  employee: "responsibility",
};

/**
 * Default view for a role.
 *
 * Unknown roles get "Responsibility": the view with the lowest prerequisite
 * of prior knowledge and without any display of findings that someone could
 * misinterpret.
 */
export function defaultViewForRole(role: string | undefined): GrcView {
  const id: GrcViewId =
    (role === undefined ? undefined : ROLE_DEFAULT_VIEW[role]) ??
    "responsibility";
  return GRC_VIEWS[id];
}

export interface ResolvedView {
  readonly view: GrcView;
  /** Active layers by priority — the order of conflict resolution. */
  readonly layers: readonly GrcLayer[];
  /** Layer IDs that the view names but that are not registered. */
  readonly missing: readonly string[];
}

/**
 * Resolves a view against a registry.
 *
 * Additionally enabled layers (`extraLayerIds`) are explicitly allowed
 * (§3.3.3, "advanced users"), but change nothing about the budget.
 */
export function resolveView(
  view: GrcView,
  registry: GrcLayerRegistry = defaultRegistry(),
  extraLayerIds: readonly string[] = [],
): ResolvedView {
  const ids = [...new Set([...view.layers, ...extraLayerIds])];
  const layers: GrcLayer[] = [];
  const missing: string[] = [];
  for (const id of ids) {
    const layer = registry.get(id);
    if (layer) {
      layers.push(layer);
    } else {
      missing.push(id);
    }
  }
  layers.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  return { view, layers, missing };
}

let cached: GrcLayerRegistry | undefined;

/** The registry of all built layers. */
export function defaultRegistry(): GrcLayerRegistry {
  cached ??= createLayerRegistry(ALL_LAYERS);
  return cached;
}

/** View by ID, with a meaningful error instead of `undefined`. */
export function viewById(id: string): GrcView {
  const view: GrcView | undefined = GRC_VIEWS[id as GrcViewId];
  if (!view) {
    throw new Error(
      `Unknown view "${id}". Known: ${Object.keys(GRC_VIEWS).join(", ")}.`,
    );
  }
  return view;
}

/** The title of a view in the language of `text`. */
export function viewTitle(
  view: GrcView,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return text.t(view.titleKey);
}

/** The explaining sentence of a view in the language of `text`. */
export function viewPurpose(
  view: GrcView,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return text.t(view.purposeKey);
}
