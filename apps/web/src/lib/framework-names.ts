// [OP-452 · OP-455] Proper names of the frameworks, the same in every
// language. Assessments and audits store the key ("iso27001"); a key not
// listed here is shown as stored.

const FRAMEWORK_NAMES: Record<string, string> = {
  iso27001: "ISO/IEC 27001:2022",
  iso27002: "ISO/IEC 27002:2022",
  nis2: "NIS2",
  bsi: "BSI IT-Grundschutz",
  tisax: "TISAX",
  dora: "DORA",
};

export function frameworkName(key: string): string {
  return FRAMEWORK_NAMES[key] ?? key;
}
