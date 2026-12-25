// [OP-496] Widgets render whatever a data source returns. Category names of
// charts ("open", "in_progress", "high") and enum columns of tables reached
// the screen as stored. These helpers translate them through the shared
// `enums` catalogue; anything without a label stays as it is.
import type { SharedEnumGroup } from "@/lib/enum-label";

type SharedLabel = (
  group: SharedEnumGroup,
  value: string | number | boolean | null | undefined,
  fallback?: string,
) => string;

/** Groups tried, in order, for a chart category of unknown kind. */
const CATEGORY_GROUPS: SharedEnumGroup[] = ["status", "severity", "priority"];

export function widgetCategoryLabel(label: SharedLabel, value: string): string {
  for (const group of CATEGORY_GROUPS) {
    const translated = label(group, value, value);
    if (translated !== value) return translated;
  }
  return value;
}

const COLUMN_GROUPS: Array<[RegExp, SharedEnumGroup]> = [
  [/status$/i, "status"],
  [/severity$/i, "severity"],
  [/priority$/i, "priority"],
  [/risk_?level$/i, "riskLevel"],
  [/likelihood$/i, "likelihood"],
  [/impact$/i, "impact"],
  [/frequency$/i, "frequency"],
  [/result$/i, "result"],
  [/entity_?type$/i, "entityType"],
];

/** The shared vocabulary a table column holds, judged by its name. */
export function widgetColumnGroup(column: string): SharedEnumGroup | null {
  for (const [pattern, group] of COLUMN_GROUPS) {
    if (pattern.test(column)) return group;
  }
  return null;
}
