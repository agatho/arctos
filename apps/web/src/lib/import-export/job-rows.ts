// [OP-367] The rows an import job validates and imports.
//
// Validation and execution read `raw_preview_rows`, the five rows kept for
// the column-mapping preview, so an upload of 1,000 rows imported five and
// reported success. Uploads now keep every parsed row in `raw_rows`
// (migration 0546). A job uploaded before that has only the preview; it is
// usable when the preview is the whole file, otherwise the caller asks for a
// new upload instead of importing a fraction silently.

type Row = Record<string, string>;

export function importJobRows(job: {
  rawRows: unknown;
  rawPreviewRows: unknown;
  totalRows: number | null;
}): Row[] | null {
  if (Array.isArray(job.rawRows)) return job.rawRows as Row[];
  const preview = Array.isArray(job.rawPreviewRows)
    ? (job.rawPreviewRows as Row[])
    : [];
  return job.totalRows !== null && preview.length === job.totalRows
    ? preview
    : null;
}

export const REUPLOAD_REQUIRED =
  "This import job was uploaded before all rows were kept. Upload the file again.";
