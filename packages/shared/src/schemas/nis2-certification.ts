import { z } from "zod";

// ──────────────────────────────────────────────────────────────
// NIS2 Requirement Status (computed, not stored)
// ──────────────────────────────────────────────────────────────

export const nis2RequirementStatus = z.enum([
  "compliant",
  "partially_compliant",
  "non_compliant",
]);
export type NIS2RequirementStatus = z.infer<typeof nis2RequirementStatus>;

// ──────────────────────────────────────────────────────────────
// NIS2 Incident Report schemas
// ──────────────────────────────────────────────────────────────

export const nis2ReportType = z.enum([
  "early_warning",
  "full_notification",
  "intermediate_report",
  "final_report",
]);
export type NIS2ReportType = z.infer<typeof nis2ReportType>;

export const nis2ReportStatus = z.enum([
  "draft",
  "submitted",
  "acknowledged",
  "rejected",
]);
export type NIS2ReportStatus = z.infer<typeof nis2ReportStatus>;

export const createNis2IncidentReportSchema = z.object({
  incidentId: z.string().guid(),
  reportType: nis2ReportType,
  deadlineAt: z.string().datetime(),
  bsiReference: z.string().max(200).optional(),
  reportContent: z.string().max(50000).optional(),
  contactPerson: z.string().max(500).optional(),
  contactEmail: z.string().email().max(500).optional(),
  contactPhone: z.string().max(100).optional(),
  affectedServicesDescription: z.string().max(10000).optional(),
  crossBorderImpact: z.string().max(10000).optional(),
  estimatedImpactCount: z.number().int().min(0).optional(),
});

export const updateNis2IncidentReportSchema = z.object({
  status: nis2ReportStatus.optional(),
  bsiReference: z.string().max(200).optional(),
  reportContent: z.string().max(50000).optional(),
  contactPerson: z.string().max(500).optional(),
  contactEmail: z.string().email().max(500).optional(),
  contactPhone: z.string().max(100).optional(),
  affectedServicesDescription: z.string().max(10000).optional(),
  crossBorderImpact: z.string().max(10000).optional(),
  estimatedImpactCount: z.number().int().min(0).optional(),
});

// ──────────────────────────────────────────────────────────────
// Certification Readiness Snapshot schemas
// ──────────────────────────────────────────────────────────────

export const createCertSnapshotSchema = z.object({
  framework: z.string().min(1).max(100),
});

export const certSnapshotQuerySchema = z.object({
  framework: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

// ──────────────────────────────────────────────────────────────
// NIS2 query schemas
// ──────────────────────────────────────────────────────────────

export const nis2ReportQuerySchema = z.object({
  incidentId: z.string().guid().optional(),
  reportType: nis2ReportType.optional(),
  status: nis2ReportStatus.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

// ──────────────────────────────────────────────────────────────
// NIS2 Art. 21 Requirement definitions (static seed data)
//
// [OP-547] Letters (e) to (j) follow Art. 21(2) of Directive (EU) 2022/2555.
// Until 2026-11-04 vulnerability handling had its own entry (f), which
// shifted every later letter by one, dropped human resources security from
// (i) and left out (j) altogether.
// ──────────────────────────────────────────────────────────────

export interface NIS2RequirementDef {
  id: string;
  article: string;
  chapter: string;
  /**
   * English name and description. The UI shows the catalogue text
   * `nis2.requirementNames.<id with "_" for ".">`; these stay English for
   * API clients and as the fallback.
   */
  nameEN: string;
  descriptionEN: string;
  isoMapping: string[];
  weight: number;
}

export const NIS2_ART21_REQUIREMENTS: NIS2RequirementDef[] = [
  {
    id: "21.2a",
    article: "Art. 21(2)(a)",
    chapter: "risk_management",
    nameEN: "Risk analysis and security policies",
    descriptionEN: "Policies on risk analysis and information system security",
    isoMapping: ["A.5.1", "A.5.2", "A.8.1"],
    weight: 15,
  },
  {
    id: "21.2b",
    article: "Art. 21(2)(b)",
    chapter: "incident_handling",
    nameEN: "Incident handling",
    descriptionEN:
      "Incident handling including detection, response and recovery",
    isoMapping: ["A.5.24", "A.5.25", "A.5.26", "A.5.27"],
    weight: 12,
  },
  {
    id: "21.2c",
    article: "Art. 21(2)(c)",
    chapter: "business_continuity",
    nameEN: "Business continuity and crisis management",
    descriptionEN:
      "Business continuity, backup management, disaster recovery and crisis management",
    isoMapping: ["A.5.29", "A.5.30"],
    weight: 10,
  },
  {
    id: "21.2d",
    article: "Art. 21(2)(d)",
    chapter: "supply_chain",
    nameEN: "Supply chain security",
    descriptionEN:
      "Supply chain security including relationships between entities and their service providers",
    isoMapping: ["A.5.19", "A.5.20", "A.5.21", "A.5.22"],
    weight: 10,
  },
  {
    id: "21.2e",
    article: "Art. 21(2)(e)",
    chapter: "acquisition_security",
    nameEN: "Security in acquisition, development and maintenance",
    descriptionEN:
      "Security in network and information systems acquisition, development and maintenance, including vulnerability handling and disclosure",
    isoMapping: ["A.8.8", "A.8.9", "A.8.25", "A.8.26", "A.8.27", "A.8.28"],
    weight: 10,
  },
  {
    id: "21.2f",
    article: "Art. 21(2)(f)",
    chapter: "effectiveness",
    nameEN: "Assessment of the effectiveness of cybersecurity measures",
    descriptionEN:
      "Policies and procedures to assess the effectiveness of cybersecurity risk-management measures",
    isoMapping: ["A.5.35", "A.5.36"],
    weight: 8,
  },
  {
    id: "21.2g",
    article: "Art. 21(2)(g)",
    chapter: "cyber_hygiene",
    nameEN: "Cyber hygiene and training",
    descriptionEN: "Basic cyber hygiene practices and cybersecurity training",
    isoMapping: ["A.6.3", "A.6.8", "A.8.7"],
    weight: 8,
  },
  {
    id: "21.2h",
    article: "Art. 21(2)(h)",
    chapter: "cryptography",
    nameEN: "Cryptography and encryption",
    descriptionEN:
      "Policies and procedures regarding the use of cryptography and, where appropriate, encryption",
    isoMapping: ["A.8.24"],
    weight: 6,
  },
  {
    id: "21.2i",
    article: "Art. 21(2)(i)",
    chapter: "access_control",
    nameEN: "Human resources security, access control and asset management",
    descriptionEN:
      "Human resources security, access control policies and asset management",
    isoMapping: [
      "A.5.9",
      "A.5.10",
      "A.5.15",
      "A.5.16",
      "A.5.17",
      "A.5.18",
      "A.6.1",
      "A.6.2",
      "A.6.4",
      "A.6.5",
    ],
    weight: 13,
  },
  {
    id: "21.2j",
    article: "Art. 21(2)(j)",
    chapter: "authentication_communications",
    nameEN: "Multi-factor authentication and secured communications",
    descriptionEN:
      "Multi-factor or continuous authentication, secured voice, video and text communications and secured emergency communication systems",
    isoMapping: ["A.5.14", "A.8.5", "A.8.20", "A.8.21"],
    weight: 8,
  },
];

// ──────────────────────────────────────────────────────────────
// NIS2 Art. 23 Notification deadlines
// ──────────────────────────────────────────────────────────────

export const NIS2_NOTIFICATION_DEADLINES = {
  early_warning: 24, // hours after detection
  full_notification: 72, // hours after detection
  intermediate_report: 720, // 30 days (hours)
  final_report: 720, // 1 month after detection
} as const;

// ──────────────────────────────────────────────────────────────
// NIS2 Chapter labels
// ──────────────────────────────────────────────────────────────

/**
 * English chapter labels. The UI uses the catalogue `nis2.chapters.<key>`.
 */
export const NIS2_CHAPTERS: Record<string, string> = {
  risk_management: "Risk Management",
  incident_handling: "Incident Handling",
  business_continuity: "Business Continuity",
  supply_chain: "Supply Chain Security",
  acquisition_security: "Acquisition Security",
  effectiveness: "Effectiveness Assessment",
  cyber_hygiene: "Cyber Hygiene",
  cryptography: "Cryptography",
  access_control: "Access Control",
  authentication_communications: "Authentication & Secured Communications",
};

// ──────────────────────────────────────────────────────────────
// Certification Readiness Check definitions
// ──────────────────────────────────────────────────────────────

export interface CertReadinessCheckDef {
  id: string;
  /**
   * English label. The UI and the auditor package show the catalogue text
   * `certifications.readinessChecks.<id>`; this stays English for API
   * clients, for stored snapshots and as the fallback.
   */
  labelEN: string;
  category: string;
}

export const CERT_READINESS_CHECKS: CertReadinessCheckDef[] = [
  {
    id: "soa_complete",
    labelEN: "SoA complete",
    category: "documentation",
  },
  {
    id: "mgmt_review",
    labelEN: "Management Review (< 12 months)",
    category: "governance",
  },
  {
    id: "internal_audit",
    labelEN: "Internal audits completed",
    category: "audit",
  },
  {
    id: "findings_closed",
    labelEN: "Significant findings closed",
    category: "audit",
  },
  {
    id: "prq_complete",
    labelEN: "Protection requirements for all assets",
    category: "assets",
  },
  {
    id: "risk_treatment",
    labelEN: "Risk treatment plan current",
    category: "risk",
  },
  {
    id: "awareness",
    labelEN: "Awareness training documented",
    category: "people",
  },
  {
    id: "evidence",
    labelEN: "Evidence for implemented controls",
    category: "controls",
  },
  {
    id: "policy_current",
    labelEN: "ISMS policy current (< 12 months)",
    category: "documentation",
  },
  {
    id: "scope_defined",
    labelEN: "ISMS scope defined",
    category: "governance",
  },
];
