// [OP-493] Enum values from the management-review dashboard (risk status,
// incident severity, audit conclusion, …) are shown to the reviewer and
// copied into the protocol when a section is adopted, so they go through the
// message catalogue (`managementReview.cockpit.values.*`) rather than raw.

type CockpitValueKind =
  | "riskStatus"
  | "incidentSeverity"
  | "incidentStatus"
  | "auditConclusion"
  | "actionStatus"
  | "toeResult"
  | "kriAlert";

/** The subset of a next-intl translator these helpers need. */
export interface CockpitTranslator {
  (key: string): string;
  has(key: string): boolean;
}

/** Label of one value; unknown values stay visible as they are. */
export function cockpitValueLabel(
  tmr: CockpitTranslator,
  kind: CockpitValueKind,
  value: string | null | undefined,
): string {
  if (!value) return "—";
  const key = `cockpit.values.${kind}.${value}`;
  return tmr.has(key) ? tmr(key) : value;
}

/** "Label: count, Label: count" for a value → count record. */
export function cockpitValueSummary(
  tmr: CockpitTranslator,
  kind: CockpitValueKind,
  counts: Record<string, number>,
): string {
  return Object.entries(counts)
    .map(([value, n]) => `${cockpitValueLabel(tmr, kind, value)}: ${n}`)
    .join(", ");
}
