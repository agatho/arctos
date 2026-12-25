// Sprint 19: Entity Definition Registry
// Generic import/export engine — entity types registered via config, NOT hardcoded logic.
// Adding a new entity type = adding one config entry.

import type { EntityDefinition, TemplateExampleText } from "@grc/shared";

/**
 * [OP-506] A text cell of a template example row, worded in the
 * downloader's language from `import.templateExamples.<entity>.<key>`
 * (messages/{de,en}/import.json) — the example texts were German in every
 * template.
 */
function ex(key: string): TemplateExampleText {
  return { example: key };
}

// ──────────────────────────────────────────────────────────────
// Risk
// ──────────────────────────────────────────────────────────────

const riskDefinition: EntityDefinition = {
  key: "risk",
  tableName: "risk",
  requiredFields: [
    {
      name: "title",
      type: "string",
      aliases: ["Titel", "Title", "Risiko-Titel", "Risk Title", "Name"],
      required: true,
    },
    {
      name: "risk_category",
      type: "enum",
      aliases: ["Kategorie", "Category", "Risikokategorie", "Risk Category"],
      enumValues: [
        "strategic",
        "operational",
        "financial",
        "compliance",
        "cyber",
        "reputational",
        "esg",
      ],
      required: true,
    },
    {
      name: "risk_source",
      type: "enum",
      aliases: ["Quelle", "Source", "Risikoquelle", "Risk Source"],
      enumValues: ["isms", "erm", "bcm", "project", "process"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "department",
      type: "string",
      aliases: ["Abteilung", "Department"],
    },
    {
      name: "inherent_likelihood",
      type: "integer",
      aliases: [
        "Eintrittswahrscheinlichkeit",
        "Likelihood",
        "Inherent Likelihood",
      ],
      min: 1,
      max: 5,
    },
    {
      name: "inherent_impact",
      type: "integer",
      aliases: ["Auswirkung", "Impact", "Inherent Impact"],
      min: 1,
      max: 5,
    },
    {
      name: "owner_email",
      type: "fk",
      aliases: [
        "Verantwortlicher",
        "Owner",
        "Risk Owner",
        "Owner Email",
        "Verantwortlicher Email",
      ],
    },
    {
      name: "review_date",
      type: "date",
      aliases: ["Pruefdatum", "Review Date"],
    },
  ],
  fkResolutionRules: [
    {
      field: "owner_email",
      lookupTable: "user",
      lookupField: "email",
      matchType: "exact",
    },
  ],
  uniqueKey: ["title", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "title",
    "risk_category",
    "risk_source",
    "description",
    "department",
    "inherent_likelihood",
    "inherent_impact",
    "owner_email",
    "review_date",
  ],
  templateExampleRows: [
    [
      ex("row1.title"),
      "cyber",
      "isms",
      ex("row1.description"),
      ex("row1.department"),
      4,
      5,
      "max.mustermann@example.com",
      "2026-06-30",
    ],
    [
      ex("row2.title"),
      "cyber",
      "erm",
      ex("row2.description"),
      ex("row2.department"),
      3,
      4,
      "anna.schmidt@example.com",
      "2026-09-15",
    ],
    [
      ex("row3.title"),
      "operational",
      "erm",
      ex("row3.description"),
      ex("row3.department"),
      2,
      4,
      "",
      "2026-12-01",
    ],
  ],
  exportColumns: [
    { key: "title", header: "Title" },
    { key: "riskCategory", header: "Category" },
    { key: "riskSource", header: "Source" },
    { key: "status", header: "Status" },
    { key: "description", header: "Description" },
    { key: "department", header: "Department" },
    { key: "inherentLikelihood", header: "Inherent likelihood" },
    { key: "inherentImpact", header: "Inherent impact" },
    { key: "riskScoreInherent", header: "Inherent score" },
    { key: "residualLikelihood", header: "Residual likelihood" },
    { key: "residualImpact", header: "Residual impact" },
    { key: "riskScoreResidual", header: "Residual score" },
    { key: "treatmentStrategy", header: "Treatment strategy" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Control
// ──────────────────────────────────────────────────────────────

const controlDefinition: EntityDefinition = {
  key: "control",
  tableName: "control",
  requiredFields: [
    {
      name: "title",
      type: "string",
      aliases: ["Titel", "Title", "Kontrolle", "Control Name"],
      required: true,
    },
    {
      name: "control_type",
      type: "enum",
      aliases: ["Typ", "Type", "Kontrolltyp", "Control Type"],
      enumValues: ["preventive", "detective", "corrective"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "frequency",
      type: "enum",
      aliases: ["Frequenz", "Frequency", "Haeufigkeit"],
      enumValues: [
        "event_driven",
        "continuous",
        "daily",
        "weekly",
        "monthly",
        "quarterly",
        "annually",
        "ad_hoc",
      ],
    },
    {
      name: "automation_level",
      type: "enum",
      aliases: ["Automatisierungsgrad", "Automation Level", "Automation"],
      enumValues: ["manual", "semi_automated", "fully_automated"],
    },
    {
      name: "department",
      type: "string",
      aliases: ["Abteilung", "Department"],
    },
    {
      name: "owner_email",
      type: "fk",
      aliases: ["Verantwortlicher", "Owner", "Control Owner", "Owner Email"],
    },
  ],
  fkResolutionRules: [
    {
      field: "owner_email",
      lookupTable: "user",
      lookupField: "email",
      matchType: "exact",
    },
  ],
  uniqueKey: ["title", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "title",
    "control_type",
    "description",
    "frequency",
    "automation_level",
    "department",
    "owner_email",
  ],
  templateExampleRows: [
    [
      ex("row1.title"),
      "preventive",
      ex("row1.description"),
      "continuous",
      "fully_automated",
      ex("row1.department"),
      "max.mustermann@example.com",
    ],
    [
      ex("row2.title"),
      "detective",
      ex("row2.description"),
      "monthly",
      "manual",
      ex("row2.department"),
      "anna.schmidt@example.com",
    ],
    [
      ex("row3.title"),
      "corrective",
      ex("row3.description"),
      "quarterly",
      "semi_automated",
      ex("row3.department"),
      "",
    ],
  ],
  exportColumns: [
    { key: "title", header: "Title" },
    { key: "controlType", header: "Type" },
    { key: "status", header: "Status" },
    { key: "description", header: "Description" },
    { key: "frequency", header: "Frequency" },
    { key: "automationLevel", header: "Automation level" },
    { key: "department", header: "Department" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Asset
// ──────────────────────────────────────────────────────────────

const assetDefinition: EntityDefinition = {
  key: "asset",
  tableName: "asset",
  requiredFields: [
    {
      name: "name",
      type: "string",
      aliases: ["Name", "Asset Name", "Bezeichnung"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "asset_tier",
      type: "enum",
      aliases: ["Ebene", "Tier", "Asset Tier"],
      enumValues: ["business_structure", "primary_asset", "supporting_asset"],
    },
    {
      name: "code_group",
      type: "string",
      aliases: ["Codegruppe", "Code Group"],
    },
    {
      name: "contact_person",
      type: "string",
      aliases: ["Ansprechpartner", "Contact Person", "Contact"],
    },
  ],
  fkResolutionRules: [],
  uniqueKey: ["name", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "name",
    "description",
    "asset_tier",
    "code_group",
    "contact_person",
  ],
  templateExampleRows: [
    [
      ex("row1.name"),
      ex("row1.description"),
      "primary_asset",
      "IT-APP",
      "max.mustermann@example.com",
    ],
    [
      ex("row2.name"),
      ex("row2.description"),
      "supporting_asset",
      "IT-INFRA",
      "anna.schmidt@example.com",
    ],
    [ex("row3.name"), ex("row3.description"), "primary_asset", "IT-APP", ""],
  ],
  exportColumns: [
    { key: "name", header: "Name" },
    { key: "description", header: "Description" },
    { key: "assetTier", header: "Tier" },
    { key: "codeGroup", header: "Code group" },
    { key: "contactPerson", header: "Contact person" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Vendor
// ──────────────────────────────────────────────────────────────

const vendorDefinition: EntityDefinition = {
  key: "vendor",
  tableName: "vendor",
  requiredFields: [
    {
      name: "name",
      type: "string",
      aliases: ["Name", "Vendor Name", "Lieferant", "Lieferantenname"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "legal_name",
      type: "string",
      aliases: ["Firmenname", "Legal Name"],
    },
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "category",
      type: "enum",
      aliases: ["Kategorie", "Category", "Lieferantenkategorie"],
      enumValues: [
        "it_services",
        "cloud_provider",
        "consulting",
        "facility",
        "logistics",
        "raw_materials",
        "financial",
        "hr_services",
        "other",
      ],
    },
    {
      name: "tier",
      type: "enum",
      aliases: ["Stufe", "Tier", "Kritikalitaet"],
      enumValues: ["critical", "important", "standard", "low_risk"],
    },
    {
      name: "country",
      type: "string",
      aliases: ["Land", "Country"],
    },
    {
      name: "website",
      type: "string",
      aliases: ["Website", "Webseite", "URL"],
    },
    {
      name: "tax_id",
      type: "string",
      aliases: ["Steuernummer", "Tax ID", "USt-ID"],
    },
  ],
  fkResolutionRules: [],
  uniqueKey: ["name", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "name",
    "legal_name",
    "description",
    "category",
    "tier",
    "country",
    "website",
    "tax_id",
  ],
  templateExampleRows: [
    [
      "Nordlicht IT Services GmbH",
      "Nordlicht IT Services GmbH",
      ex("row1.description"),
      "it_services",
      "critical",
      ex("row1.country"),
      "https://www.example-nordlicht.de",
      "DE123456789",
    ],
    [
      "Alpenvision Consulting AG",
      "Alpenvision Consulting AG",
      ex("row2.description"),
      "consulting",
      "important",
      ex("row2.country"),
      "https://www.example-alpenvision.ch",
      "CHE-123.456.789",
    ],
    [
      "Ostsee Logistik KG",
      "Ostsee Logistik KG",
      ex("row3.description"),
      "logistics",
      "standard",
      ex("row3.country"),
      "",
      "",
    ],
  ],
  exportColumns: [
    { key: "name", header: "Name" },
    { key: "legalName", header: "Legal name" },
    { key: "category", header: "Category" },
    { key: "tier", header: "Tier" },
    { key: "status", header: "Status" },
    { key: "country", header: "Country" },
    { key: "website", header: "Website" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Contract
// ──────────────────────────────────────────────────────────────

const contractDefinition: EntityDefinition = {
  key: "contract",
  tableName: "contract",
  requiredFields: [
    {
      name: "title",
      type: "string",
      aliases: ["Titel", "Title", "Vertrag", "Contract Name"],
      required: true,
    },
    {
      name: "contract_type",
      type: "enum",
      aliases: ["Vertragstyp", "Contract Type", "Typ"],
      enumValues: [
        "master_agreement",
        "service_agreement",
        "nda",
        "dpa",
        "sla",
        "license",
        "maintenance",
        "consulting",
        "other",
      ],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "vendor_name",
      type: "fk",
      aliases: ["Lieferant", "Vendor", "Vendor Name"],
    },
    {
      name: "start_date",
      type: "date",
      aliases: ["Startdatum", "Start Date", "Beginn"],
    },
    {
      name: "end_date",
      type: "date",
      aliases: ["Enddatum", "End Date", "Ende"],
    },
    {
      name: "value",
      type: "number",
      aliases: ["Wert", "Value", "Vertragswert", "Contract Value"],
    },
  ],
  fkResolutionRules: [
    {
      field: "vendor_name",
      lookupTable: "vendor",
      lookupField: "name",
      matchType: "ilike",
    },
  ],
  uniqueKey: ["title", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "title",
    "contract_type",
    "description",
    "vendor_name",
    "start_date",
    "end_date",
    "value",
  ],
  templateExampleRows: [
    [
      ex("row1.title"),
      "master_agreement",
      ex("row1.description"),
      "Nordlicht IT Services GmbH",
      "2026-01-01",
      "2028-12-31",
      250000,
    ],
    [
      ex("row2.title"),
      "dpa",
      ex("row2.description"),
      "Alpenvision Consulting AG",
      "2026-03-01",
      "2027-02-28",
      0,
    ],
    [
      ex("row3.title"),
      "maintenance",
      ex("row3.description"),
      "",
      "2026-01-01",
      "2026-12-31",
      85000,
    ],
  ],
  exportColumns: [
    { key: "title", header: "Title" },
    { key: "contractType", header: "Contract type" },
    { key: "status", header: "Status" },
    { key: "description", header: "Description" },
    { key: "startDate", header: "Start date" },
    { key: "endDate", header: "End date" },
    { key: "totalValue", header: "Contract value" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Incident
// ──────────────────────────────────────────────────────────────

const incidentDefinition: EntityDefinition = {
  key: "incident",
  // #WAVE11-EXPORT: actual table is `security_incident`. Wave-9 QA
  // reported the export crashing with 500 — root cause was this
  // mismatch: SELECT * FROM "incident" → relation does not exist.
  tableName: "security_incident",
  requiredFields: [
    {
      name: "title",
      type: "string",
      aliases: ["Titel", "Title", "Vorfall", "Incident Name"],
      required: true,
    },
    {
      name: "severity",
      type: "enum",
      aliases: ["Schweregrad", "Severity", "Kritikalitaet"],
      enumValues: ["low", "medium", "high", "critical"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "detected_at",
      type: "date",
      aliases: ["Erkannt am", "Detected At", "Detection Date"],
    },
    {
      name: "reporter_email",
      type: "fk",
      aliases: ["Melder", "Reporter", "Reporter Email"],
    },
  ],
  fkResolutionRules: [
    {
      field: "reporter_email",
      lookupTable: "user",
      lookupField: "email",
      matchType: "exact",
    },
  ],
  uniqueKey: ["title", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "title",
    "severity",
    "description",
    "detected_at",
    "reporter_email",
  ],
  templateExampleRows: [
    [
      ex("row1.title"),
      "high",
      ex("row1.description"),
      "2026-03-15",
      "max.mustermann@example.com",
    ],
    [
      ex("row2.title"),
      "medium",
      ex("row2.description"),
      "2026-03-20",
      "anna.schmidt@example.com",
    ],
    [ex("row3.title"), "critical", ex("row3.description"), "2026-03-22", ""],
  ],
  exportColumns: [
    { key: "title", header: "Title" },
    { key: "severity", header: "Severity" },
    { key: "status", header: "Status" },
    { key: "description", header: "Description" },
    { key: "detectedAt", header: "Detected at" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Process
// ──────────────────────────────────────────────────────────────

const processDefinition: EntityDefinition = {
  key: "process",
  tableName: "process",
  requiredFields: [
    {
      name: "name",
      type: "string",
      aliases: ["Name", "Process Name", "Prozessname"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "department",
      type: "string",
      aliases: ["Abteilung", "Department"],
    },
    {
      name: "level",
      type: "integer",
      aliases: ["Ebene", "Level", "Prozessebene"],
      min: 1,
      max: 10,
    },
    {
      name: "owner_email",
      type: "fk",
      aliases: ["Prozessverantwortlicher", "Process Owner", "Owner Email"],
    },
    {
      name: "is_essential",
      type: "boolean",
      aliases: ["Wesentlich", "Essential", "Is Essential"],
    },
  ],
  fkResolutionRules: [
    {
      field: "owner_email",
      lookupTable: "user",
      lookupField: "email",
      matchType: "exact",
    },
  ],
  uniqueKey: ["name", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "name",
    "description",
    "department",
    "level",
    "owner_email",
    "is_essential",
  ],
  templateExampleRows: [
    [
      ex("row1.name"),
      ex("row1.description"),
      ex("row1.department"),
      1,
      "max.mustermann@example.com",
      true,
    ],
    [
      ex("row2.name"),
      ex("row2.description"),
      ex("row2.department"),
      2,
      "anna.schmidt@example.com",
      false,
    ],
    [
      ex("row3.name"),
      ex("row3.description"),
      ex("row3.department"),
      1,
      "",
      false,
    ],
  ],
  exportColumns: [
    { key: "name", header: "Name" },
    { key: "description", header: "Description" },
    { key: "department", header: "Department" },
    { key: "level", header: "Level" },
    { key: "status", header: "Status" },
    { key: "isEssential", header: "Essential" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// RoPA Entry
// ──────────────────────────────────────────────────────────────

const ropaEntryDefinition: EntityDefinition = {
  key: "ropa_entry",
  tableName: "ropa_entry",
  requiredFields: [
    {
      name: "title",
      type: "string",
      aliases: [
        "Titel",
        "Title",
        "Verarbeitungstaetigkeit",
        "Processing Activity",
      ],
      required: true,
    },
    {
      name: "purpose",
      type: "string",
      aliases: ["Zweck", "Purpose", "Verarbeitungszweck"],
      required: true,
    },
    {
      name: "legal_basis",
      type: "enum",
      aliases: ["Rechtsgrundlage", "Legal Basis"],
      enumValues: [
        "consent",
        "contract",
        "legal_obligation",
        "vital_interest",
        "public_interest",
        "legitimate_interest",
      ],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "processing_description",
      type: "string",
      aliases: ["Verarbeitungsbeschreibung", "Processing Description"],
    },
    {
      name: "retention_period",
      type: "string",
      aliases: ["Aufbewahrungsfrist", "Retention Period"],
    },
    {
      name: "international_transfer",
      type: "boolean",
      aliases: [
        "Internationaler Transfer",
        "International Transfer",
        "Drittlandtransfer",
      ],
    },
    {
      name: "transfer_country",
      type: "string",
      aliases: ["Transferland", "Transfer Country"],
    },
    {
      name: "responsible_email",
      type: "fk",
      aliases: ["Verantwortlicher Email", "Responsible", "Responsible Email"],
    },
  ],
  fkResolutionRules: [
    {
      field: "responsible_email",
      lookupTable: "user",
      lookupField: "email",
      matchType: "exact",
    },
  ],
  uniqueKey: ["title", "org_id"],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: [
    "title",
    "purpose",
    "legal_basis",
    "processing_description",
    "retention_period",
    "international_transfer",
    "transfer_country",
    "responsible_email",
  ],
  templateExampleRows: [
    [
      ex("row1.title"),
      ex("row1.purpose"),
      "contract",
      ex("row1.processing_description"),
      ex("row1.retention_period"),
      false,
      "",
      "max.mustermann@example.com",
    ],
    [
      ex("row2.title"),
      ex("row2.purpose"),
      "consent",
      ex("row2.processing_description"),
      ex("row2.retention_period"),
      true,
      "USA",
      "anna.schmidt@example.com",
    ],
    [
      ex("row3.title"),
      ex("row3.purpose"),
      "legitimate_interest",
      ex("row3.processing_description"),
      ex("row3.retention_period"),
      false,
      "",
      "",
    ],
  ],
  exportColumns: [
    { key: "title", header: "Title" },
    { key: "purpose", header: "Purpose" },
    { key: "legalBasis", header: "Legal basis" },
    { key: "status", header: "Status" },
    { key: "retentionPeriod", header: "Retention period" },
    { key: "internationalTransfer", header: "Third-country transfer" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// BIA (Business Impact Analysis)
// ──────────────────────────────────────────────────────────────
//
// #WAVE11-EXPORT: was missing from the registry, so /export/bia
// returned 400 "Unknown entity type". Minimal field set keyed off
// the bia_assessment columns the BCMS module exposes today; richer
// shaping (process impacts, MTPD/RTO/RPO numbers) can be added later
// without breaking the contract.

const biaDefinition: EntityDefinition = {
  key: "bia",
  tableName: "bia_assessment",
  requiredFields: [
    {
      name: "name",
      type: "string",
      aliases: ["Name", "Bezeichnung", "BIA Name"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
  ],
  fkResolutionRules: [],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: ["name", "description"],
  templateExampleRows: [[ex("row1.name"), ex("row1.description")]],
  uniqueKey: ["name"],
  exportColumns: [
    { key: "name", header: "Name" },
    { key: "description", header: "Description" },
    { key: "status", header: "Status" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Finding (ICS / Audit)
// ──────────────────────────────────────────────────────────────

const findingDefinition: EntityDefinition = {
  key: "finding",
  tableName: "finding",
  requiredFields: [
    {
      name: "title",
      type: "string",
      aliases: ["Titel", "Title", "Finding Title"],
      required: true,
    },
  ],
  optionalFields: [
    {
      name: "description",
      type: "string",
      aliases: ["Beschreibung", "Description"],
    },
    {
      name: "severity",
      type: "enum",
      aliases: ["Schweregrad", "Severity"],
      enumValues: ["minor", "moderate", "major", "critical"],
    },
  ],
  fkResolutionRules: [],
  // [OP-497] Field names; the header row is written in the downloader's
  // language from the import catalogue (lib/import-export/import-labels.ts).
  templateFields: ["title", "description", "severity"],
  templateExampleRows: [[ex("row1.title"), ex("row1.description"), "major"]],
  uniqueKey: ["title"],
  exportColumns: [
    { key: "title", header: "Title" },
    { key: "severity", header: "Severity" },
    { key: "status", header: "Status" },
    { key: "description", header: "Description" },
    { key: "createdAt", header: "Created at" },
  ],
};

// ──────────────────────────────────────────────────────────────
// Registry
// ──────────────────────────────────────────────────────────────

export const ENTITY_REGISTRY: Record<string, EntityDefinition> = {
  risk: riskDefinition,
  control: controlDefinition,
  asset: assetDefinition,
  vendor: vendorDefinition,
  contract: contractDefinition,
  incident: incidentDefinition,
  process: processDefinition,
  ropa_entry: ropaEntryDefinition,
  bia: biaDefinition,
  finding: findingDefinition,
};

export function getEntityDefinition(
  entityType: string,
): EntityDefinition | undefined {
  return ENTITY_REGISTRY[entityType];
}

export function getSupportedEntityTypes(): string[] {
  return Object.keys(ENTITY_REGISTRY);
}
