/**
 * F5 — Data flow across trust boundaries (Plan §3.9).
 *
 * The question for which there is no answer on a canvas in ARCTOS today:
 * *Where does personal data leave our area of responsibility?*
 *
 * A trust boundary lies between two elements when the owner of their lane or
 * pool changes and the target owner is external — a service provider
 * (`process_lane.vendor_id`) or a body in a third country (`third_country`).
 * Without `process_lane` (§3.11) the case cannot be decided; if the lane data
 * is missing, the function reports nothing instead of guessing.
 */

import type { BpmnConnection, BpmnShape } from "../draw/types";
import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import type { GrcLaneData, GrcOverlayData } from "./contract";
import { laneOf, type GrcGraph } from "./graph";
import { personalDataStage } from "./analysis";

export interface TrustCrossing {
  readonly edgeId: string;
  readonly fromElementId: string | undefined;
  readonly toElementId: string | undefined;
  /** Why the boundary applies. */
  readonly reason: "vendor" | "third-country" | "external";
  readonly fromParty: string;
  readonly toParty: string;
  /** ISO-3166-1 alpha-2 of the target side, if known — content of the chip. */
  readonly country: string | undefined;
  readonly safeguard: string | undefined;
  /** Does the edge carry personal data? */
  readonly personalData: boolean;
  readonly specialCategory: boolean;
  readonly describe: string;
}

export interface TrustResult {
  readonly crossings: readonly TrustCrossing[];
  readonly byEdgeId: ReadonlyMap<string, TrustCrossing>;
}

/** External owner — service provider, third country or explicitly marked as external. */
function externality(lane: GrcLaneData | undefined): {
  external: boolean;
  reason: TrustCrossing["reason"] | undefined;
} {
  if (!lane) {
    return { external: false, reason: undefined };
  }
  if (lane.thirdCountry) {
    return { external: true, reason: "third-country" };
  }
  if (lane.vendor) {
    return { external: true, reason: "vendor" };
  }
  if (lane.isExternal) {
    return { external: true, reason: "external" };
  }
  return { external: false, reason: undefined };
}

function partyName(
  lane: GrcLaneData | undefined,
  shape: BpmnShape | undefined,
  text: BpmnText,
): string {
  if (lane?.vendor?.name) {
    return lane.vendor.name;
  }
  if (lane?.name) {
    return lane.name;
  }
  if (lane?.orgUnit?.title) {
    return lane.orgUnit.title;
  }
  const name = shape?.businessObject.name;
  return typeof name === "string" && name !== ""
    ? name
    : text.t("grc.trust.ownArea");
}

export function computeTrustBoundaries(
  graph: GrcGraph,
  data: GrcOverlayData,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): TrustResult {
  const crossings: TrustCrossing[] = [];

  for (const connection of graph.scene.connections) {
    const source = connection.source;
    const target = connection.target;
    if (!source || !target) {
      continue;
    }

    const sourceLaneShape = laneOf(graph, source.id);
    const targetLaneShape = laneOf(graph, target.id);
    const sourceLane = sourceLaneShape
      ? data.lanes?.[sourceLaneShape.id]
      : undefined;
    const targetLane = targetLaneShape
      ? data.lanes?.[targetLaneShape.id]
      : undefined;

    if (
      sourceLaneShape &&
      targetLaneShape &&
      sourceLaneShape.id === targetLaneShape.id
    ) {
      continue;
    }

    const to = externality(targetLane);
    const from = externality(sourceLane);
    // Boundary in both directions: data that comes back from a service
    // provider crosses it just the same.
    const reason = to.external
      ? to.reason
      : from.external
        ? from.reason
        : undefined;
    if (!reason) {
      continue;
    }

    const personal = carriesPersonalData(data, connection, source, target);
    const special =
      personalDataStage(data.elements[source.id]?.ropa) === "special" ||
      personalDataStage(data.elements[target.id]?.ropa) === "special";

    const country =
      (to.external ? targetLane?.thirdCountry : sourceLane?.thirdCountry) ??
      data.elements[source.id]?.ropa?.transferCountry;
    const safeguard = data.elements[source.id]?.ropa?.transferSafeguard;

    const fromParty = partyName(sourceLane, sourceLaneShape, text);
    const toParty = partyName(targetLane, targetLaneShape, text);

    crossings.push({
      edgeId: connection.id,
      fromElementId: source.id,
      toElementId: target.id,
      reason,
      fromParty,
      toParty,
      country,
      safeguard,
      personalData: personal,
      specialCategory: special,
      describe: describeCrossing(text, {
        fromParty,
        toParty,
        reason,
        country,
        safeguard,
        personal,
        special,
      }),
    });
  }

  return {
    crossings,
    byEdgeId: new Map(
      crossings.map((crossing) => [crossing.edgeId, crossing] as const),
    ),
  };
}

function carriesPersonalData(
  data: GrcOverlayData,
  connection: BpmnConnection,
  source: BpmnShape,
  target: BpmnShape,
): boolean {
  const explicit = data.edges?.[connection.id]?.carriesPersonalData;
  if (explicit !== undefined) {
    return explicit;
  }
  return (
    personalDataStage(data.elements[source.id]?.ropa) !== "none" ||
    personalDataStage(data.elements[target.id]?.ropa) !== "none"
  );
}

function describeCrossing(
  text: BpmnText,
  input: {
    fromParty: string;
    toParty: string;
    reason: TrustCrossing["reason"];
    country: string | undefined;
    safeguard: string | undefined;
    personal: boolean;
    special: boolean;
  },
): string {
  const reasonWord =
    input.reason === "vendor"
      ? text.t("grc.trust.reason.vendor")
      : input.reason === "third-country"
        ? text.t("grc.trust.reason.thirdCountry")
        : text.t("grc.trust.reason.external");
  const parts = [
    text.t("grc.trust.crossing", {
      from: input.fromParty,
      to: input.toParty,
      reason: `${reasonWord}${input.country ? `, ${input.country}` : ""}`,
    }),
  ];
  if (input.special) {
    parts.push(text.t("grc.trust.special"));
  } else if (input.personal) {
    parts.push(text.t("grc.trust.personal"));
  } else {
    parts.push(text.t("grc.trust.noPersonal"));
  }
  parts.push(
    input.safeguard
      ? text.t("grc.trust.safeguard", { safeguard: input.safeguard })
      : input.country
        ? text.t("grc.trust.noSafeguard")
        : "",
  );
  return parts.filter((part) => part !== "").join(" ");
}
