// [OP-496] Labels for stored enum values.
//
// List and detail pages printed database values as they are stored
// ("legitimate_interest", "under review", "closed") — in the German interface
// as well as in the English one. Every such value goes through one of the two
// helpers below now:
//
//   enumLabel(t, "ropa.status", item.status)
//       looks the value up in a catalogue the page already binds (here
//       `useTranslations("dpms")`), for module-specific vocabularies.
//
//   const label = useEnumLabel();
//   label("severity", incident.severity)
//       looks the value up in the shared `enums` catalogue in common.json,
//       for vocabularies that several modules use (severity, priority,
//       generic status words, GDPR legal bases, ...). The group
//       `entityType` reads `auditLabels.entities`, which already names the
//       platform's entity types.
//
// A value without a catalogue entry is shown as stored, so a new value never
// disappears and never throws. An empty value yields the fallback ("—" unless
// the caller passes another one).
//
// The gate `src/__tests__/i18n/raw-enum-renders.test.ts` keeps new raw renders
// out of the JSX.
import { useTranslations } from "next-intl";

/** The part of a next-intl translator these helpers use. */
interface EnumTranslator {
  (key: string): string;
  has(key: string): boolean;
}

const EMPTY_ENUM_VALUE = "—";

/**
 * The catalogue label of `value` under `prefix` in the namespace `t` is bound
 * to, or the value itself when the catalogue has no entry for it.
 */
export function enumLabel(
  t: EnumTranslator,
  prefix: string,
  value: string | number | boolean | null | undefined,
  fallback: string = EMPTY_ENUM_VALUE,
): string {
  if (value === null || value === undefined || value === "") return fallback;
  const raw = String(value);
  // A dot would be read as nesting by next-intl; such a value cannot be a key.
  if (raw.includes(".")) return raw;
  const key = prefix ? `${prefix}.${raw}` : raw;
  // Test doubles of `useTranslations` often omit `has`; show the value then.
  if (typeof t.has !== "function") return raw;
  return t.has(key) ? t(key) : raw;
}

/** Shared vocabularies in the `enums` catalogue of common.json. */
export type SharedEnumGroup =
  | "status"
  | "severity"
  | "priority"
  | "likelihood"
  | "impact"
  | "riskLevel"
  | "frequency"
  | "result"
  | "legalBasis"
  | "dsrType"
  | "transferMechanism"
  | "entityType"
  | "role"
  | "source"
  | "channel"
  | "trend"
  | "direction"
  | "maturity"
  | "yesNo";

/**
 * The label of `value` in a shared vocabulary. `entityType` reads
 * `auditLabels.entities`, `role` reads `roles`; every other group reads
 * `enums.<group>`.
 */
function sharedEnumLabel(
  translators: {
    enums: EnumTranslator;
    entities: EnumTranslator;
    roles: EnumTranslator;
  },
  group: SharedEnumGroup,
  value: string | number | boolean | null | undefined,
  fallback: string = EMPTY_ENUM_VALUE,
): string {
  if (group === "entityType") {
    return enumLabel(translators.entities, "", value, fallback);
  }
  if (group === "role") {
    return enumLabel(translators.roles, "", value, fallback);
  }
  return enumLabel(translators.enums, group, value, fallback);
}

/**
 * The shared vocabularies for client and (non-async) server components.
 * Async server components and route handlers call `enumLabel` with a
 * translator from `getTranslations`.
 */
export function useEnumLabel() {
  const enums = useTranslations("enums");
  const entities = useTranslations("auditLabels.entities");
  const roles = useTranslations("roles");
  return (
    group: SharedEnumGroup,
    value: string | number | boolean | null | undefined,
    fallback?: string,
  ) => sharedEnumLabel({ enums, entities, roles }, group, value, fallback);
}
