// Sprint 19: Bulk Import/Export types

export type ImportJobStatus =
  | "uploaded"
  | "mapping"
  | "validating"
  | "validated"
  | "executing"
  | "completed"
  | "failed";

export type ImportEntityType =
  | "risk"
  | "control"
  | "asset"
  | "vendor"
  | "contract"
  | "incident"
  | "process"
  | "ropa_entry"
  // #WAVE11-EXPORT: added so the generic /export/:entityType route
  // accepts these without returning 400 "Unknown entity type". Import
  // support for bia/finding is a follow-up — the registry currently
  // maps them for export only.
  | "bia"
  | "finding";

export type ExportFormat = "csv" | "xlsx" | "pdf";

export interface ImportJob {
  id: string;
  orgId: string;
  entityType: ImportEntityType;
  fileName: string;
  fileSize: number;
  mimeType: string;
  status: ImportJobStatus;
  totalRows: number | null;
  validRows: number | null;
  errorRows: number | null;
  importedRows: number | null;
  columnMapping: Record<string, string | null> | null;
  validationErrors: ValidationError[];
  logJson: ImportLogEntry[];
  rawHeaders: string[];
  rawPreviewRows: Record<string, string>[];
  createdBy: string | null;
  createdAt: string;
  completedAt: string | null;
}

/**
 * [OP-497] Stable codes of import validation and execution errors. A page
 * renders the message from `code` + `params` (import.json `errors.*`);
 * `error` stays as the message in the language of the request that
 * produced it, for API compatibility and stored logs.
 */
export type ImportErrorCode =
  | "required"
  | "invalidEnum"
  | "invalidInteger"
  | "belowMin"
  | "aboveMax"
  | "invalidNumber"
  | "invalidBoolean"
  | "invalidDate"
  | "fkNoMatch"
  | "fkAmbiguous"
  | "fkError"
  | "duplicateInFile"
  | "duplicateInDb"
  | "rowFailed";

export type ImportErrorParams = Record<string, string | number>;

export interface ValidationError {
  row: number;
  field?: string;
  error: string;
  code?: ImportErrorCode;
  params?: ImportErrorParams;
}

export interface ImportLogEntry {
  rowNumber: number;
  status: "success" | "error";
  entityId?: string;
  error?: string;
  code?: ImportErrorCode;
  params?: ImportErrorParams;
}

export interface ColumnMappingTemplate {
  id: string;
  orgId: string;
  entityType: ImportEntityType;
  name: string;
  mappingJson: Record<string, string>;
  createdBy: string | null;
  createdAt: string;
}

export interface ExportSchedule {
  id: string;
  orgId: string;
  name: string;
  entityTypes: ImportEntityType[];
  format: ExportFormat;
  cronExpression: string;
  recipientEmails: string[];
  filters: Record<string, unknown>;
  isActive: string;
  lastRunAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FieldDef {
  name: string;
  type: "string" | "integer" | "number" | "enum" | "boolean" | "date" | "fk";
  aliases: string[];
  enumValues?: readonly string[];
  min?: number;
  max?: number;
  required?: boolean;
}

export interface FKRule {
  field: string;
  lookupTable: string;
  lookupField: string;
  matchType: "exact" | "ilike";
}

export interface EntityDefinition {
  key: ImportEntityType;
  tableName: string;
  requiredFields: FieldDef[];
  optionalFields: FieldDef[];
  fkResolutionRules: FKRule[];
  /** [OP-497] Field names of the template columns, in order. */
  templateFields: string[];
  /**
   * [OP-506] Example rows of the template, aligned with `templateFields`.
   * Codes, numbers, e-mail addresses and ISO dates are written as they are;
   * a text cell is a `TemplateExampleText` worded in the downloader's
   * language from `import.templateExamples.<entity key>.<example>`.
   */
  templateExampleRows: (string | number | boolean | TemplateExampleText)[][];
  uniqueKey: string[];
  exportColumns: { key: string; header: string }[];
}

/** [OP-506] A template cell worded per language (see `templateExampleRows`). */
export interface TemplateExampleText {
  example: string;
}

export interface ValidationResult {
  totalRows: number;
  validRows: number;
  errorRows: number;
  errors: ValidationError[];
  previewRows?: Record<string, unknown>[];
}

export interface ImportResult {
  imported: number;
  failed: number;
  log: ImportLogEntry[];
}
