// Entity type -> table name + columns used to enrich graph nodes.
//
// [OP-462] This map is spliced into raw SQL by `enrichment.ts`, so nothing
// checks it against the schema, and the batch query swallows errors into
// placeholder names. Several entries named columns or tables that do not
// exist: the table `incident` (it is `security_incident`), `element_id` on
// risk, control, asset, process, vendor, document and finding (the element
// id lives on `work_item.element_id`), `risk.inherent_severity`,
// `asset.status`, `kri.status` (it is `current_alert_status`), `bcp.name`
// and `ropa_entry.processing_name` (both are `title`). One wrong column made
// the whole query for that entity type fail, so every node of the type fell
// back to "<type>:<id>". `src/__tests__/entity-table-map.test.ts` now checks
// every table and column here against `packages/db/src/schema`.
//
// Omit `statusCol`, `severityCol` or `elementIdCol` when the table has no
// such column: the query then selects NULL for it.

export interface EntityTableConfig {
  table: string;
  nameCol: string;
  statusCol?: string;
  severityCol?: string;
  elementIdCol?: string;
}

export const ENTITY_TABLE_MAP: Record<string, EntityTableConfig> = {
  risk: { table: "risk", nameCol: "title", statusCol: "status" },
  control: { table: "control", nameCol: "title", statusCol: "status" },
  asset: { table: "asset", nameCol: "name" },
  process: { table: "process", nameCol: "name", statusCol: "status" },
  vendor: { table: "vendor", nameCol: "name", statusCol: "status" },
  document: { table: "document", nameCol: "title", statusCol: "status" },
  finding: {
    table: "finding",
    nameCol: "title",
    statusCol: "status",
    severityCol: "severity",
  },
  incident: {
    table: "security_incident",
    nameCol: "title",
    statusCol: "status",
    severityCol: "severity",
    elementIdCol: "element_id",
  },
  audit: { table: "audit", nameCol: "title", statusCol: "status" },
  kri: { table: "kri", nameCol: "name", statusCol: "current_alert_status" },
  bcp: { table: "bcp", nameCol: "title", statusCol: "status" },
  ropa_entry: { table: "ropa_entry", nameCol: "title", statusCol: "status" },
  dpia: { table: "dpia", nameCol: "title", statusCol: "status" },
  contract: { table: "contract", nameCol: "title", statusCol: "status" },
  process_step: { table: "process_step", nameCol: "name" },
};
